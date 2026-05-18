/**
 * 팝업·유튜브 패널·서비스 워커가 공유하는 job/악기 탭 상태 규약
 */
(function (global) {
  const INSTRUMENT_TRACK_IDS = ["guitar1", "guitar2", "drums", "bass", "piano"];

  const IN_PROGRESS_STATUSES = ["PENDING", "DOWNLOADING", "PROCESSING"];
  const TERMINAL_STATUSES = ["DONE", "FAILED"];
  const JOB_CANCELLED_MESSAGE = "사용자가 작업을 중단했습니다.";
  /** Worker/worker.py MAX_DURATION 과 동일 */
  const MAX_JOB_DURATION_SECONDS = 600;

  const STORAGE_KEYS = {
    activeJobId: "activeJobId",
    activeJobUrl: "activeJobUrl",
    activeJobTracks: "activeJobTracks",
    activeJobStatus: "activeJobStatus",
    activeJobMessage: "activeJobMessage",
    activeJobResultPdfUrl: "activeJobResultPdfUrl",
    /** 매 폴링마다 갱신 — UI storage.onChanged 강제 트리거용 */
    activeJobPollTick: "activeJobPollTick",
    activeJobStartedAt: "activeJobStartedAt",
    /** YouTube 영상 제목 — UI에 작업 번호 대신 표시 */
    activeJobTitle: "activeJobTitle",
    activeJobOutputs: "activeJobOutputs",
    /** 사용자 중단 시 해당 jobId — 폴링이 서버 상태로 덮어쓰지 않도록 함 */
    activeJobCancelled: "activeJobCancelled",
  };

  function normalizeStatus(status) {
    if (status == null || status === "") return "PENDING";
    if (typeof status === "string") return status.trim().toUpperCase();
    if (typeof status === "object" && status.name) return String(status.name).trim().toUpperCase();
    return String(status).trim().toUpperCase();
  }

  const JOB_LOCAL_KEYS = Object.values(STORAGE_KEYS);

  const STATUS_VIEW = {
    IDLE: { label: "대기", progress: 0, text: "아직 작업이 없습니다." },
    PENDING: { label: "대기 중", progress: 18, text: "작업이 생성되었습니다." },
    DOWNLOADING: { label: "다운로드 중", progress: 42, text: "URL에서 오디오를 추출하고 있습니다." },
    PROCESSING: { label: "처리 중", progress: 72, text: "악보를 생성하고 있습니다." },
    DONE: { label: "완료", progress: 100, text: "악보가 준비되었습니다." },
    FAILED: { label: "실패", progress: 100, text: "작업에 실패했습니다." },
  };

  const TRACK_PROGRESS_OFFSET = {
    guitar1: 0,
    guitar2: 6,
    drums: 12,
    bass: 18,
    piano: 24,
  };

  /** 단계별 진행 구간 — elapsedSec 기준으로 구간 안에서 서서히 증가 */
  const STAGE_PROGRESS = {
    PENDING: { min: 6, max: 24, durationSec: 25 },
    DOWNLOADING: { min: 24, max: 58, durationSec: 90 },
    PROCESSING: { min: 58, max: 94, durationSec: 150 },
  };

  const PROGRESS_STAGES = ["PENDING", "DOWNLOADING", "PROCESSING"];

  function easeInOutQuad(t) {
    return t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
  }

  function computeAnimatedProgress(status, options = {}) {
    const normalized = normalizeStatus(status);
    if (normalized === "DONE" || normalized === "FAILED") {
      return STATUS_VIEW[normalized].progress;
    }
    if (normalized === "IDLE") return 0;

    const stageIdx = PROGRESS_STAGES.indexOf(normalized);
    if (stageIdx < 0) return STATUS_VIEW[normalized]?.progress ?? 8;

    const elapsedSec = Math.max(0, Number(options.elapsedSec) || 0);
    let stageElapsed = elapsedSec;
    for (let i = 0; i < stageIdx; i += 1) {
      stageElapsed -= STAGE_PROGRESS[PROGRESS_STAGES[i]].durationSec;
    }
    stageElapsed = Math.max(0, stageElapsed);

    const range = STAGE_PROGRESS[normalized];
    let t = Math.min(1, stageElapsed / range.durationSec);
    if (options.pollTick) {
      t = Math.min(1, t + ((Number(options.pollTick) % 5000) / 5000) * 0.06);
    }

    let progress = range.min + (range.max - range.min) * easeInOutQuad(t);
    if (normalized === "PROCESSING" && options.instId && TRACK_PROGRESS_OFFSET[options.instId] != null) {
      progress += TRACK_PROGRESS_OFFSET[options.instId] * 0.4;
    }
    return Math.min(99, Math.round(progress));
  }

  function buildInitialJobTracks() {
    const tracks = {};
    for (const id of INSTRUMENT_TRACK_IDS) {
      tracks[id] = { status: "PENDING" };
    }
    return tracks;
  }

  function tracksFromJobPayload(payload) {
    const overall = normalizeStatus(payload?.status);
    const message = payload?.errorMessage || undefined;
    const apiTracks =
      payload?.tracks || payload?.instrumentTracks || payload?.stemStatuses || null;
    const tracks = {};
    for (const id of INSTRUMENT_TRACK_IDS) {
      const fromApi = apiTracks?.[id];
      const rawStatus =
        typeof fromApi === "string" ? fromApi : fromApi?.status || overall;
      tracks[id] = {
        status: normalizeStatus(rawStatus),
        errorMessage:
          typeof fromApi === "object" && fromApi?.errorMessage
            ? fromApi.errorMessage
            : message,
      };
    }
    return tracks;
  }

  function isJobInProgress(status, tracks) {
    const normalized = normalizeStatus(status);
    if (IN_PROGRESS_STATUSES.includes(normalized)) return true;
    return Object.values(tracks || {}).some((t) =>
      IN_PROGRESS_STATUSES.includes(normalizeStatus(t?.status)),
    );
  }

  function getTrackView(instId, status, details = {}) {
    const normalized = normalizeStatus(status);
    const view = STATUS_VIEW[normalized] || STATUS_VIEW.PENDING;
    let progress = view.progress;
    if (IN_PROGRESS_STATUSES.includes(normalized)) {
      progress = computeAnimatedProgress(normalized, {
        instId,
        elapsedSec: details.elapsedSec,
        pollTick: details.pollTick,
      });
    }
    return { ...view, progress };
  }

  function truncateMessage(message, maxLen = 320) {
    const text = String(message ?? "").trim();
    if (text.length <= maxLen) return text;
    return `${text.slice(0, maxLen - 1)}…`;
  }

  function formatJobMessage(message) {
    if (message == null || message === "") return message;
    const text = String(message);
    const tooLong = text.match(/Video is too long:\s*(\d+)\s*seconds/i);
    if (tooLong) {
      const sec = Number(tooLong[1]);
      const min = Math.max(1, Math.round(sec / 60));
      return `영상이 너무 깁니다 (약 ${min}분). 최대 ${Math.round(MAX_JOB_DURATION_SECONDS / 60)}분까지 처리할 수 있습니다.`;
    }
    if (/rate-?limited|rate limited/i.test(text)) {
      return "YouTube 요청 제한으로 잠시 실패했습니다. 잠시 후 다시 시도해 주세요.";
    }
    if (/yt-dlp failed/i.test(text)) {
      return truncateMessage(text.replace(/^yt-dlp failed:\s*/i, "다운로드 실패: "));
    }
    return truncateMessage(text);
  }

  /** 재생목록 `list` 쿼리만 제거합니다. 경로(/watch 등)·다른 파라미터는 유지합니다. */
  function normalizeJobUrl(url) {
    const trimmed = String(url ?? "").trim();
    if (!trimmed) return trimmed;
    try {
      const u = new URL(trimmed);
      if (u.searchParams.has("list")) {
        u.searchParams.delete("list");
      }
      let out = u.href.split("#")[0];
      if (out.endsWith("?")) out = out.slice(0, -1);
      return out;
    } catch {
      return trimmed;
    }
  }

  function isAcceptableJobUrl(url) {
    const trimmed = normalizeJobUrl(url);
    if (!/^https?:\/\//i.test(trimmed)) return false;
    try {
      const u = new URL(trimmed);
      const host = u.hostname.replace(/^www\./, "").toLowerCase();
      if (host === "youtu.be") {
        return u.pathname.length > 1;
      }
      if (host === "youtube.com" || host === "m.youtube.com" || host === "music.youtube.com") {
        if (u.searchParams.has("v")) return true;
        if (u.pathname.startsWith("/shorts/") && u.pathname.length > "/shorts/".length) {
          return true;
        }
        return false;
      }
      return true;
    } catch {
      return false;
    }
  }

  /** SPA 이동 시에도 location.href 우선 (canonical은 갱신이 늦을 수 있음) */
  function getYouTubePageUrl() {
    let href = "";
    try {
      href = window.location.href.split("#")[0];
    } catch {
      return "";
    }
    try {
      const topHref = window.top?.location?.href?.split("#")[0];
      if (
        topHref &&
        (topHref.includes("youtube.com") || topHref.includes("youtu.be"))
      ) {
        href = topHref;
      }
    } catch {
      /* cross-origin top */
    }
    return normalizeJobUrl(href);
  }

  /** 유튜브 SPA·history 변경 감지 */
  function watchYouTubePageNavigation(onNavigate) {
    if (typeof onNavigate !== "function") return () => {};
    const win = typeof window !== "undefined" ? window : null;
    if (!win) return () => {};

    const notify = () => {
      try {
        onNavigate(getYouTubePageUrl());
      } catch {
        /* ignore */
      }
    };

    win.addEventListener("yt-navigate-finish", notify, true);
    win.addEventListener("yt-navigate-start", notify, true);
    win.addEventListener("yt-page-data-updated", notify, true);
    win.addEventListener("popstate", notify);
    win.addEventListener("hashchange", notify);

    const patchHistory = (method) => {
      const original = history[method];
      if (typeof original !== "function") return;
      history[method] = function patched(...args) {
        const result = original.apply(this, args);
        win.setTimeout(notify, 0);
        return result;
      };
    };
    patchHistory("pushState");
    patchHistory("replaceState");

    let canonicalObserver = null;
    const attachCanonicalObserver = () => {
      const canonical = document.querySelector('link[rel="canonical"]');
      if (!canonical || typeof MutationObserver === "undefined") return;
      if (canonical.dataset.bandiCanonicalWatch === "1") return;
      canonical.dataset.bandiCanonicalWatch = "1";
      canonicalObserver?.disconnect();
      canonicalObserver = new MutationObserver(notify);
      canonicalObserver.observe(canonical, { attributes: true, attributeFilter: ["href"] });
    };
    attachCanonicalObserver();

    let headObserver = null;
    if (typeof MutationObserver !== "undefined" && document.head) {
      headObserver = new MutationObserver(() => {
        attachCanonicalObserver();
      });
      headObserver.observe(document.head, { childList: true, subtree: true });
    }

    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") notify();
    });

    const intervalId = win.setInterval(notify, 500);
    notify();

    return () => {
      win.removeEventListener("yt-navigate-finish", notify, true);
      win.removeEventListener("yt-navigate-start", notify, true);
      win.removeEventListener("yt-page-data-updated", notify, true);
      win.removeEventListener("popstate", notify);
      win.removeEventListener("hashchange", notify);
      win.clearInterval(intervalId);
      canonicalObserver?.disconnect();
      headObserver?.disconnect();
    };
  }

  function getJobView(status, details = {}) {
    const normalized = normalizeStatus(status);
    const view = STATUS_VIEW[normalized] || {
      label: status || "대기 중",
      progress: 8,
      text: "상태를 기다리는 중입니다.",
    };
    let text = details.message ? formatJobMessage(details.message) : view.text;
    if (
      IN_PROGRESS_STATUSES.includes(normalized) &&
      typeof details.elapsedSec === "number" &&
      details.elapsedSec >= 45
    ) {
      text = `${text} (${details.elapsedSec}초 경과)`;
    }
    let progress = view.progress;
    if (IN_PROGRESS_STATUSES.includes(normalized)) {
      progress = computeAnimatedProgress(normalized, {
        elapsedSec: details.elapsedSec,
        pollTick: details.pollTick,
      });
    }
    return {
      label: view.label,
      progress,
      text,
    };
  }

  function isJobCancelledForId(cancelledId, jobId) {
    if (cancelledId == null || jobId == null) return false;
    return String(cancelledId) === String(jobId);
  }

  function formatJobDisplayLabel(jobId, title) {
    const trimmed = String(title ?? "").trim();
    if (trimmed) {
      return trimmed.length > 56 ? `${trimmed.slice(0, 55)}…` : trimmed;
    }
    if (jobId != null && String(jobId).length > 0) {
      return `작업 ${jobId}`;
    }
    return "작업";
  }

  function readYoutubeVideoTitle() {
    try {
      const og = document.querySelector('meta[property="og:title"]');
      if (og?.content) {
        return String(og.content).replace(/\s*-\s*YouTube\s*$/i, "").trim();
      }
      const heading = document.querySelector(
        "h1.ytd-watch-metadata yt-formatted-string, h1 yt-formatted-string.ytd-watch-metadata",
      );
      if (heading?.textContent) {
        return heading.textContent.trim();
      }
      return String(document.title || "")
        .replace(/\s*-\s*YouTube\s*$/i, "")
        .trim();
    } catch {
      return "";
    }
  }

  const api = {
    INSTRUMENT_TRACK_IDS,
    IN_PROGRESS_STATUSES,
    TERMINAL_STATUSES,
    JOB_CANCELLED_MESSAGE,
    MAX_JOB_DURATION_SECONDS,
    isJobCancelledForId,
    formatJobDisplayLabel,
    readYoutubeVideoTitle,
    STORAGE_KEYS,
    JOB_LOCAL_KEYS,
    STATUS_VIEW,
    TRACK_PROGRESS_OFFSET,
    STAGE_PROGRESS,
    computeAnimatedProgress,
    buildInitialJobTracks,
    normalizeStatus,
    tracksFromJobPayload,
    isJobInProgress,
    getTrackView,
    getJobView,
    formatJobMessage,
    normalizeJobUrl,
    isAcceptableJobUrl,
    getYouTubePageUrl,
    watchYouTubePageNavigation,
  };

  global.BandiJobCoordinator = api;
})(typeof globalThis !== "undefined" ? globalThis : window);
