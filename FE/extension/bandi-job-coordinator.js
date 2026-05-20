/**
 * 팝업·유튜브 패널·서비스 워커가 공유하는 job/악기 탭 상태 규약
 */
(function (global) {
  const INSTRUMENT_TRACK_IDS = ["guitar1", "guitar2", "drums", "bass", "piano"];

  /** UI 악기 id → job outputs 키 (result-downloads `name`, PDF 우선) */
  const INSTRUMENT_OUTPUT_KEYS = {
    guitar1: "guitar_melody_pdf",
    guitar2: "guitar_chords_pdf",
    drums: "drums_pdf",
    bass: "bass_pdf",
    piano: "piano_pdf",
  };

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
    /** RunPod AI pipeline stage (예: TRANSCRIBING_PARTS) */
    activeJobStage: "activeJobStage",
    activeJobMessage: "activeJobMessage",
    activeJobResultPdfUrl: "activeJobResultPdfUrl",
    /** 매 폴링마다 갱신 — UI storage.onChanged 강제 트리거용 */
    activeJobPollTick: "activeJobPollTick",
    activeJobStartedAt: "activeJobStartedAt",
    /** YouTube 영상 제목 — UI에 작업 번호 대신 표시 */
    activeJobTitle: "activeJobTitle",
    activeJobOutputs: "activeJobOutputs",
    /** UI 진행률 하한 — 단계·애니메이션 전환 시 막대가 뒤로 가지 않도록 */
    activeJobProgressMax: "activeJobProgressMax",
    /** AI 완료 후 library·다운로드 마무리 중 (이때 100%로 올리지 않음) */
    activeJobWrappingUp: "activeJobWrappingUp",
    /** 사용자 중단 시 해당 jobId — 폴링이 서버 상태로 덮어쓰지 않도록 함 */
    activeJobCancelled: "activeJobCancelled",
  };

  /** 폴링·애니메이션 1회당 진행률 최대 증가량 */
  const PROGRESS_RAMP_MAX_DELTA = 2;

  function normalizeStatus(status) {
    if (status == null || status === "") return "PENDING";
    if (typeof status === "string") return status.trim().toUpperCase();
    if (typeof status === "object" && status.name) return String(status.name).trim().toUpperCase();
    return String(status).trim().toUpperCase();
  }

  const JOB_LOCAL_KEYS = Object.values(STORAGE_KEYS);

  const STATUS_VIEW = {
    IDLE: { label: "대기", progress: 0, text: "아직 작업이 없습니다." },
    PENDING: { label: "대기 중", progress: 10, text: "작업이 생성되었습니다." },
    DOWNLOADING: { label: "다운로드 중", progress: 24, text: "URL에서 오디오를 추출하고 있습니다." },
    PROCESSING: { label: "처리 중", progress: 48, text: "악보를 생성하고 있습니다." },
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
    PENDING: { min: 4, max: 14, durationSec: 50 },
    DOWNLOADING: { min: 14, max: 34, durationSec: 200 },
    PROCESSING: { min: 34, max: 64, durationSec: 480 },
  };

  const PROGRESS_STAGES = ["PENDING", "DOWNLOADING", "PROCESSING"];

  /** bandi_api/pipeline.py · worker stage 이름 */
  const PIPELINE_STAGE_ORDER = [
    "QUEUED",
    "STARTED",
    "FETCHING_SOURCE_MP3",
    "SEPARATING_STEMS",
    "ANALYZING_RHYTHM",
    "TRANSCRIBING_PARTS",
    "QUANTIZING_PARTS_TO_GRID",
    "BUILDING_ARRANGEMENT_INPUT",
    "GENERATING_PIANO",
    "EXPORTING_SCORES",
    "FINALIZING",
    "UPLOADING_RESULT",
    "DONE",
  ];

  const PIPELINE_STAGE_META = {
    QUEUED: { label: "대기열", progress: 5, text: "작업이 대기 중입니다." },
    STARTED: { label: "시작", progress: 8, text: "악보 생성을 준비하고 있습니다." },
    FETCHING_SOURCE_MP3: {
      label: "음원 받는 중",
      progress: 14,
      text: "YouTube에서 오디오를 받고 있습니다.",
    },
    SEPARATING_STEMS: {
      label: "스템 분리",
      progress: 22,
      text: "보컬·반주 스템을 분리하고 있습니다.",
    },
    ANALYZING_RHYTHM: {
      label: "리듬 분석",
      progress: 28,
      text: "템포와 박자를 분석하고 있습니다.",
    },
    TRANSCRIBING_PARTS: {
      label: "악기별 전사",
      progress: 38,
      text: "드럼·기타·베이스 악보를 만들고 있습니다.",
    },
    QUANTIZING_PARTS_TO_GRID: {
      label: "박자 맞춤",
      progress: 46,
      text: "파트를 그리드에 맞추고 있습니다.",
    },
    BUILDING_ARRANGEMENT_INPUT: {
      label: "편곡 준비",
      progress: 50,
      text: "편곡 입력을 준비하고 있습니다.",
    },
    GENERATING_PIANO: {
      label: "피아노 생성",
      progress: 56,
      text: "피아노 파트를 생성하고 있습니다.",
    },
    EXPORTING_SCORES: {
      label: "악보보내기",
      progress: 60,
      text: "PDF 악보를 만드는 중입니다.",
    },
    FINALIZING: {
      label: "마무리",
      progress: 64,
      text: "결과를 정리하고 있습니다.",
    },
    UPLOADING_RESULT: {
      label: "업로드",
      progress: 68,
      text: "결과를 저장하고 있습니다.",
    },
    DONE: { label: "완료", progress: 100, text: "악보가 준비되었습니다." },
    FAILED: { label: "실패", progress: 100, text: "작업에 실패했습니다." },
  };

  const TRANSCRIBING_BAND_IDS = ["drums", "guitar1", "guitar2", "bass"];

  const INSTRUMENT_STAGE_HINTS = {
    drums: {
      TRANSCRIBING_PARTS: "드럼 악보 전사 중",
      EXPORTING_SCORES: "드럼 PDF 생성 중",
    },
    guitar1: {
      TRANSCRIBING_PARTS: "멜로디(기타1) 전사 중",
      EXPORTING_SCORES: "기타1 PDF 생성 중",
    },
    guitar2: {
      TRANSCRIBING_PARTS: "코드(기타2) 전사 중",
      EXPORTING_SCORES: "기타2 PDF 생성 중",
    },
    bass: {
      TRANSCRIBING_PARTS: "베이스 악보 전사 중",
      EXPORTING_SCORES: "베이스 PDF 생성 중",
    },
    piano: {
      GENERATING_PIANO: "피아노 악보 생성 중",
      EXPORTING_SCORES: "피아노 PDF 생성 중",
    },
  };

  function normalizePipelineStage(stage) {
    const raw = String(stage ?? "").trim().toUpperCase();
    return raw || "";
  }

  function pipelineStageIndex(stage) {
    const normalized = normalizePipelineStage(stage);
    if (!normalized) return -1;
    const idx = PIPELINE_STAGE_ORDER.indexOf(normalized);
    return idx >= 0 ? idx : -1;
  }

  /** API·AI/worker 응답이 잠깐 이전 단계를 주어도 UI가 뒤로 가지 않도록 */
  function advancePipelineStage(prevStage, nextStage, jobStatus) {
    const job = normalizeStatus(jobStatus);
    let prev = normalizePipelineStage(prevStage);
    let next = normalizePipelineStage(nextStage);
    if (prev === "DONE" && job !== "DONE") prev = "";
    if (prev === "FAILED" && job !== "FAILED") prev = "";
    if (next === "DONE" && job !== "DONE") next = "";
    if (next === "FAILED" && job !== "FAILED") next = "";
    if (!next) return prev || "";
    if (!prev) return next;
    if (next === "FAILED" || next === "DONE") return next;
    if (prev === "FAILED" || prev === "DONE") return prev;
    const prevIdx = pipelineStageIndex(prev);
    const nextIdx = pipelineStageIndex(next);
    if (prevIdx < 0) return next;
    if (nextIdx < 0) return prev;
    return nextIdx >= prevIdx ? next : prev;
  }

  function sanitizePipelineStageForJobStatus(stage, jobStatus) {
    const normalized = normalizePipelineStage(stage);
    const status = normalizeStatus(jobStatus);
    if (!normalized) return "";
    if (normalized === "DONE" && status !== "DONE") return "";
    if (normalized === "FAILED" && status !== "FAILED") return "";
    return normalized;
  }

  const JOB_STATUS_RANK = {
    PENDING: 0,
    DOWNLOADING: 1,
    PROCESSING: 2,
    DONE: 3,
    FAILED: 3,
  };

  function jobHasCompletionPayload(payload) {
    if (!payload || typeof payload !== "object") return false;
    const outputs = payload.outputs;
    if (outputs && typeof outputs === "object" && Object.keys(outputs).length > 0) {
      return true;
    }
    const url =
      payload.s3Url ||
      payload.resultPdfUrl ||
      payload.resultUrl ||
      payload.result_pdf_url;
    return typeof url === "string" && url.trim().length > 0;
  }

  /** worker/AI가 status=DONE 을 일찍 주어도 결과 없으면 진행 중으로 유지 */
  function coalesceJobStatus(prevStatus, nextStatus, payload) {
    const prev = normalizeStatus(prevStatus);
    let next = normalizeStatus(nextStatus);
    if (next === "DONE" && !jobHasCompletionPayload(payload)) {
      next = IN_PROGRESS_STATUSES.includes(prev) ? prev : "PROCESSING";
    }
    if (prev === "FAILED" || prev === "DONE") {
      return prev;
    }
    if (next === "FAILED") {
      return "FAILED";
    }
    const prevRank = JOB_STATUS_RANK[prev] ?? 0;
    const nextRank = JOB_STATUS_RANK[next] ?? 0;
    if (
      IN_PROGRESS_STATUSES.includes(prev) &&
      IN_PROGRESS_STATUSES.includes(next) &&
      nextRank < prevRank
    ) {
      return prev;
    }
    return next;
  }

  function applyProgressRamp(desired, progressMax, maxDelta = PROGRESS_RAMP_MAX_DELTA) {
    const floor = Math.min(99, Math.max(0, Math.round(Number(progressMax) || 0)));
    const target = Math.min(99, Math.round(Number(desired) || 0));
    const step = Math.max(1, Math.round(Number(maxDelta) || PROGRESS_RAMP_MAX_DELTA));
    return Math.min(99, Math.max(floor, Math.min(floor + step, target)));
  }

  function clampInProgressProgress(progress, progressMax) {
    return applyProgressRamp(progress, progressMax, PROGRESS_RAMP_MAX_DELTA);
  }

  function isJobWrappingUp(details) {
    return Boolean(details?.wrappingUp);
  }

  function wrappingUpProgress(details) {
    const tick = Number(details?.pollTick) || Date.now();
    const wave = ((tick % 7000) / 7000) * 2;
    const floor =
      typeof details?.progressMax === "number" && Number.isFinite(details.progressMax)
        ? Math.min(94, details.progressMax)
        : 88;
    return Math.min(96, Math.max(88, Math.round(floor + wave)));
  }

  function pipelineStageIndexCap(stage) {
    const key = normalizePipelineStage(stage);
    const idx = PIPELINE_STAGE_ORDER.indexOf(key);
    if (idx < 0) return null;
    const t = idx / Math.max(1, PIPELINE_STAGE_ORDER.length - 1);
    return Math.round(5 + t * 68);
  }

  function mergeTrackStates(prevTracks, nextTracks) {
    const merged =
      nextTracks && typeof nextTracks === "object" ? { ...nextTracks } : {};
    if (!prevTracks || typeof prevTracks !== "object") return merged;
    for (const id of INSTRUMENT_TRACK_IDS) {
      const prevStatus = normalizeStatus(prevTracks[id]?.status);
      const nextEntry = merged[id];
      const nextStatus = normalizeStatus(nextEntry?.status);
      if (prevStatus === "DONE" && nextStatus === "PENDING") {
        merged[id] = { ...nextEntry, status: "DONE" };
      }
    }
    return merged;
  }

  function pipelineStageMeta(stage) {
    return PIPELINE_STAGE_META[normalizePipelineStage(stage)] || null;
  }

  function deriveTrackStatus(instId, overallStatus, pipelineStage) {
    const overall = normalizeStatus(overallStatus);
    const stage = normalizePipelineStage(pipelineStage);

    if (TERMINAL_STATUSES.includes(overall)) {
      return overall;
    }
    if (stage === "FAILED") {
      return "FAILED";
    }

    if (stage === "GENERATING_PIANO") {
      return instId === "piano" ? "PROCESSING" : "DONE";
    }
    if (stage === "TRANSCRIBING_PARTS") {
      return instId === "piano" ? "PENDING" : "PROCESSING";
    }
    if (
      stage === "QUANTIZING_PARTS_TO_GRID" ||
      stage === "BUILDING_ARRANGEMENT_INPUT"
    ) {
      return instId === "piano" ? "PENDING" : "DONE";
    }
    if (
      stage === "EXPORTING_SCORES" ||
      stage === "FINALIZING" ||
      stage === "UPLOADING_RESULT"
    ) {
      return "PROCESSING";
    }
    if (
      stage === "FETCHING_SOURCE_MP3" ||
      stage === "SEPARATING_STEMS" ||
      stage === "ANALYZING_RHYTHM" ||
      stage === "QUEUED" ||
      stage === "STARTED"
    ) {
      return "PENDING";
    }
    return overall;
  }

  function computePipelineProgress(pipelineStage, instId, options = {}) {
    const meta = pipelineStageMeta(pipelineStage);
    if (!meta) return null;
    let progress = meta.progress;
    const stage = normalizePipelineStage(pipelineStage);
    const tick = Number(options.pollTick) || 0;
    const jitter = tick ? ((tick % 4000) / 4000) * 2 : 0;

    if (stage === "TRANSCRIBING_PARTS" && instId) {
      const idx = TRANSCRIBING_BAND_IDS.indexOf(instId);
      if (idx >= 0) {
        progress = Math.min(48, meta.progress + idx * 2 + jitter);
      } else if (instId === "piano") {
        progress = 12;
      }
    } else if (stage === "GENERATING_PIANO" && instId === "piano") {
      progress = Math.min(62, meta.progress + jitter);
    } else if (
      (stage === "EXPORTING_SCORES" ||
        stage === "FINALIZING" ||
        stage === "UPLOADING_RESULT") &&
      instId
    ) {
      const idx = INSTRUMENT_TRACK_IDS.indexOf(instId);
      progress = Math.min(72, meta.progress + (idx >= 0 ? idx * 0.25 : 0) + jitter);
    }

    const indexCap = pipelineStageIndexCap(stage);
    if (indexCap != null) {
      progress = Math.min(progress, indexCap);
    }

    return Math.min(76, Math.round(progress));
  }

  function instrumentStageHint(instId, pipelineStage) {
    const stage = normalizePipelineStage(pipelineStage);
    return INSTRUMENT_STAGE_HINTS[instId]?.[stage] || null;
  }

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
      t = Math.min(1, t + ((Number(options.pollTick) % 8000) / 8000) * 0.02);
    }

    let progress = range.min + (range.max - range.min) * easeInOutQuad(t);
    if (normalized === "PROCESSING" && options.instId && TRACK_PROGRESS_OFFSET[options.instId] != null) {
      progress += TRACK_PROGRESS_OFFSET[options.instId] * 0.2;
    }
    return Math.min(86, Math.round(progress));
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
    const pipelineStage = normalizePipelineStage(payload?.stage);
    const message = payload?.errorMessage || undefined;
    const apiTracks =
      payload?.tracks || payload?.instrumentTracks || payload?.stemStatuses || null;
    const tracks = {};
    for (const id of INSTRUMENT_TRACK_IDS) {
      const fromApi = apiTracks?.[id];
      const derived = deriveTrackStatus(id, overall, pipelineStage);
      const useStageDerived =
        pipelineStage && IN_PROGRESS_STATUSES.includes(overall);
      const rawStatus = useStageDerived
        ? derived
        : typeof fromApi === "string"
          ? fromApi
          : fromApi?.status || derived || overall;
      tracks[id] = {
        status: normalizeStatus(rawStatus),
        pipelineStage: pipelineStage || null,
        errorMessage:
          typeof fromApi === "object" && fromApi?.errorMessage
            ? fromApi.errorMessage
            : message,
      };
    }
    return tracks;
  }

  function isJobInProgress(status, tracks, options = {}) {
    if (isJobWrappingUp(options)) {
      return true;
    }
    const normalized = normalizeStatus(status);
    if (IN_PROGRESS_STATUSES.includes(normalized)) return true;
    return Object.values(tracks || {}).some((t) =>
      IN_PROGRESS_STATUSES.includes(normalizeStatus(t?.status)),
    );
  }

  /** 경과 시간 기반 진행 + 파이프라인 단계는 서서히만 반영 (Math.max 점프 방지) */
  function resolveInProgressProgress(normalized, instId, details, pipelineStage, stageMeta) {
    const floor =
      typeof details.progressMax === "number" && Number.isFinite(details.progressMax)
        ? details.progressMax
        : 0;

    let desired = computeAnimatedProgress(normalized, {
      instId,
      elapsedSec: details.elapsedSec,
      pollTick: details.pollTick,
    });

    if (pipelineStage && stageMeta) {
      const stageTarget =
        computePipelineProgress(pipelineStage, instId, {
          pollTick: details.pollTick,
        }) ?? stageMeta.progress;
      const indexCap = pipelineStageIndexCap(pipelineStage);
      const cap =
        indexCap != null ? Math.min(stageTarget, indexCap) : stageTarget;
      desired = Math.round(desired + (cap - desired) * 0.28);
    }

    desired = Math.min(84, Math.max(0, desired));
    return applyProgressRamp(desired, floor, PROGRESS_RAMP_MAX_DELTA);
  }

  function clampInProgressProgressForView(progress, details) {
    if (typeof details.progressMax !== "number" || !Number.isFinite(details.progressMax)) {
      return Math.min(84, Math.round(Number(progress) || 0));
    }
    return clampInProgressProgress(progress, details.progressMax);
  }

  function getTrackView(instId, status, details = {}) {
    const normalized = normalizeStatus(status);
    const pipelineStage = sanitizePipelineStageForJobStatus(
      details.pipelineStage || details.trackStage,
      normalized,
    );
    const stageMeta = pipelineStageMeta(pipelineStage);
    const hint = instrumentStageHint(instId, pipelineStage);

    if (normalized === "DONE") {
      if (isJobWrappingUp(details)) {
        return {
          label: "마무리",
          progress: wrappingUpProgress(details),
          text: "내 악보 저장 및 다운로드 중…",
        };
      }
      if (details.overallJobInProgress) {
        const progress = clampInProgressProgressForView(
          resolveInProgressProgress(
            "PROCESSING",
            instId,
            details,
            pipelineStage,
            stageMeta,
          ),
          details,
        );
        return {
          label: "완료",
          progress,
          text: hint || "이 악기 파트 생성이 끝났습니다.",
        };
      }
      const view = STATUS_VIEW.DONE;
      return { ...view, progress: view.progress, text: hint || view.text };
    }
    if (normalized === "FAILED") {
      const view = STATUS_VIEW.FAILED;
      return { ...view, progress: view.progress, text: hint || view.text };
    }

    const view = STATUS_VIEW[normalized] || STATUS_VIEW.PENDING;
    let label = view.label;
    let text = hint || view.text;

    if (pipelineStage && stageMeta) {
      label = stageMeta.label;
      text = hint || stageMeta.text;
    }

    const progress = IN_PROGRESS_STATUSES.includes(normalized)
      ? clampInProgressProgressForView(
          resolveInProgressProgress(normalized, instId, details, pipelineStage, stageMeta),
          details,
        )
      : view.progress;

    return { label, progress, text };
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
        const videoId = u.searchParams.get("v")?.trim();
        if (videoId) return true;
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

  /** watch?v= / shorts / youtu.be 경로에서 영상 ID 추출 */
  function extractYoutubeVideoId(url) {
    const trimmed = String(url ?? "").trim();
    if (!trimmed) return null;
    try {
      const u = new URL(trimmed);
      const host = u.hostname.replace(/^www\./, "").toLowerCase();
      if (host === "youtu.be") {
        const id = u.pathname.replace(/^\//, "").split("/")[0];
        return id || null;
      }
      if (
        host === "youtube.com" ||
        host === "m.youtube.com" ||
        host === "music.youtube.com"
      ) {
        const fromQuery = u.searchParams.get("v");
        if (fromQuery) return fromQuery;
        if (u.pathname.startsWith("/shorts/")) {
          const id = u.pathname.slice("/shorts/".length).split("/")[0];
          return id || null;
        }
      }
    } catch {
      return null;
    }
    return null;
  }

  /** SPA 이동 직후 DOM 제목이 이전 영상일 수 있어 videoId별로 캐시 */
  const titleByVideoId = Object.create(null);

  function rememberYouTubePageTitle() {
    const pageUrl = getYouTubePageUrl();
    const videoId = extractYoutubeVideoId(pageUrl);
    if (!videoId) return;
    const title = readYoutubeVideoTitleForUrl(pageUrl);
    if (title) titleByVideoId[videoId] = title;
  }

  function cacheTitleForVideoId(videoId, title) {
    const id = String(videoId ?? "").trim();
    const trimmed = String(title ?? "").trim();
    if (!id || isGenericYoutubeTitle(trimmed)) return;
    titleByVideoId[id] = trimmed;
  }

  /**
   * Job 생성 URL.
   * 패널 입력(사용자가 보는 URL)을 우선하고, SPA로 영상만 바뀐 경우에만 live(videoId 불일치)를 씁니다.
   */
  function resolveYoutubeJobUrl(inputUrl, livePageUrl) {
    const normalizedInput = normalizeJobUrl(inputUrl);
    const normalizedLive = normalizeJobUrl(livePageUrl);
    const inputOk = isAcceptableJobUrl(normalizedInput);
    const liveOk = isAcceptableJobUrl(normalizedLive);
    if (inputOk && liveOk) {
      const inputId = extractYoutubeVideoId(normalizedInput);
      const liveId = extractYoutubeVideoId(normalizedLive);
      if (inputId && liveId && inputId !== liveId) {
        return normalizedLive;
      }
      return normalizedInput;
    }
    if (inputOk) {
      return normalizedInput;
    }
    if (liveOk) {
      return normalizedLive;
    }
    return normalizedInput || normalizedLive;
  }

  /** API 전송용 — videoId 기준 watch URL (start_radio 등 부가 쿼리 제거) */
  function toCanonicalYoutubeWatchUrl(url) {
    const id = extractYoutubeVideoId(normalizeJobUrl(url));
    if (id) {
      return buildYoutubeWatchUrl(id);
    }
    return normalizeJobUrl(url);
  }

  function readYoutubeVideoTitleForUrl(expectedUrl) {
    const normalized = normalizeJobUrl(expectedUrl);
    const expectedId = extractYoutubeVideoId(normalized);
    if (expectedId && titleByVideoId[expectedId]) {
      return titleByVideoId[expectedId];
    }
    if (!expectedId) {
      return readYoutubeVideoTitle();
    }
    try {
      const ogUrl = document.querySelector('meta[property="og:url"]')?.content;
      const ogTitle = document.querySelector('meta[property="og:title"]')?.content;
      if (ogUrl && ogTitle) {
        const ogId = extractYoutubeVideoId(normalizeJobUrl(ogUrl));
        if (ogId === expectedId) {
          const fromOg = String(ogTitle)
            .replace(/\s*-\s*YouTube\s*$/i, "")
            .trim();
          if (!isGenericYoutubeTitle(fromOg)) {
            return fromOg;
          }
        }
      }
    } catch {
      /* ignore */
    }
    const pageId = extractYoutubeVideoId(getYouTubePageUrl());
    if (pageId && pageId !== expectedId) {
      return "";
    }
    try {
      const canonical = document.querySelector('link[rel="canonical"]')?.href;
      if (canonical) {
        const metaId = extractYoutubeVideoId(normalizeJobUrl(canonical));
        if (metaId && metaId !== expectedId) {
          return "";
        }
      }
    } catch {
      /* ignore */
    }
    const title = readYoutubeVideoTitle();
    return isGenericYoutubeTitle(title) ? "" : title;
  }

  function resolveYoutubeTitleForJobUrl(jobUrl) {
    const videoId = extractYoutubeVideoId(normalizeJobUrl(jobUrl));
    if (videoId && titleByVideoId[videoId]) {
      return titleByVideoId[videoId];
    }
    return readYoutubeVideoTitleForUrl(jobUrl);
  }

  /** SPA·메타 태그 갱신 전에 빈 제목이 나올 수 있어 짧게 재시도합니다 */
  async function resolveYoutubeTitleForJobUrlAsync(jobUrl, opts = {}) {
    const attempts = typeof opts.attempts === "number" ? opts.attempts : 24;
    const intervalMs = typeof opts.intervalMs === "number" ? opts.intervalMs : 200;
    for (let i = 0; i < attempts; i++) {
      rememberYouTubePageTitle();
      const title = resolveYoutubeTitleForJobUrl(jobUrl);
      if (title) {
        return title;
      }
      if (i < attempts - 1) {
        await new Promise((resolve) => setTimeout(resolve, intervalMs));
      }
    }
    return "";
  }

  function buildYoutubeWatchUrl(videoId) {
    const id = String(videoId ?? "").trim();
    if (!id) return "";
    return normalizeJobUrl(`https://www.youtube.com/watch?v=${id}`);
  }

  /** 패널 입력·submit 과 동일한 Job URL (normalizeJobUrl + 현재 시청 페이지) */
  function getPanelJobUrl() {
    return normalizeJobUrl(getYouTubePageUrl());
  }

  function isGenericYoutubeTitle(title) {
    const t = String(title ?? "").trim();
    return (
      t === "" ||
      /^YouTube(\s+Music)?$/i.test(t) ||
      /^youtube\.com$/i.test(t)
    );
  }

  /** SPA 이동 직후 location·canonical 보다 먼저 바뀌는 DOM·플레이어 소스 */
  function readDomYoutubeVideoId() {
    try {
      const flexy = document.querySelector("ytd-watch-flexy");
      const flexyId = flexy?.getAttribute?.("video-id");
      if (flexyId) return flexyId;
      const shorts = document.querySelector("ytd-shorts[video-id], ytd-shorts");
      const shortsId = shorts?.getAttribute?.("video-id");
      if (shortsId) return shortsId;
    } catch {
      /* ignore */
    }
    return null;
  }

  /**
   * 현재 재생 영상 URL.
   * SPA 이동 직후 주소창·tab.url 이 이전 영상인 경우 DOM video-id 를 우선합니다.
   */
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
    const normalizedHref = normalizeJobUrl(href);
    const domId = readDomYoutubeVideoId();
    const locId = extractYoutubeVideoId(normalizedHref);
    if (domId && (!locId || domId !== locId)) {
      return buildYoutubeWatchUrl(domId);
    }
    return normalizedHref;
  }

  /** 유튜브 SPA·history 변경 감지 */
  function watchYouTubePageNavigation(onNavigate) {
    if (typeof onNavigate !== "function") return () => {};
    const win = typeof window !== "undefined" ? window : null;
    if (!win) return () => {};

    const notify = () => {
      try {
        const pageUrl = getYouTubePageUrl();
        rememberYouTubePageTitle();
        onNavigate(pageUrl);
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
    const pipelineStage = sanitizePipelineStageForJobStatus(
      details.pipelineStage,
      normalized,
    );
    const stageMeta = pipelineStageMeta(pipelineStage);
    const view = STATUS_VIEW[normalized] || {
      label: status || "대기 중",
      progress: 8,
      text: "상태를 기다리는 중입니다.",
    };

    let label = view.label;
    let text = details.message ? formatJobMessage(details.message) : view.text;
    let progress = view.progress;

    if (pipelineStage && stageMeta && IN_PROGRESS_STATUSES.includes(normalized)) {
      label = stageMeta.label;
      if (!details.message) {
        text = stageMeta.text;
      }
    }

    if (normalized === "DONE" && isJobWrappingUp(details)) {
      return {
        label: "마무리",
        progress: wrappingUpProgress(details),
        text: "내 악보 저장 및 다운로드 중…",
      };
    }

    if (IN_PROGRESS_STATUSES.includes(normalized)) {
      progress = clampInProgressProgressForView(
        resolveInProgressProgress(normalized, null, details, pipelineStage, stageMeta),
        details,
      );
    }

    if (
      IN_PROGRESS_STATUSES.includes(normalized) &&
      typeof details.elapsedSec === "number" &&
      details.elapsedSec >= 45
    ) {
      text = `${text} (${details.elapsedSec}초 경과)`;
    }

    return { label, progress, text };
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

  /** 패널 상단 메타 — jobId 없이 생성 중일 때도 제목 표시 */
  function formatJobMetaLabel(jobId, title) {
    const trimmed = String(title ?? "").trim();
    if (trimmed) {
      return trimmed.length > 56 ? `${trimmed.slice(0, 55)}…` : trimmed;
    }
    return formatJobDisplayLabel(jobId, null);
  }

  function readYoutubeVideoTitle() {
    try {
      const og = document.querySelector('meta[property="og:title"]');
      if (og?.content) {
        return String(og.content).replace(/\s*-\s*YouTube\s*$/i, "").trim();
      }
      const selectors = [
        "h1.ytd-watch-metadata yt-formatted-string",
        "h1 yt-formatted-string.ytd-watch-metadata",
        "ytd-watch-metadata #title yt-formatted-string",
        "#title yt-formatted-string",
        "yt-formatted-string#video-title",
      ];
      for (const sel of selectors) {
        const heading = document.querySelector(sel);
        if (heading?.textContent?.trim()) {
          return heading.textContent.trim();
        }
      }
      const fromDoc = String(document.title || "")
        .replace(/\s*-\s*YouTube\s*$/i, "")
        .trim();
      return isGenericYoutubeTitle(fromDoc) ? "" : fromDoc;
    } catch {
      return "";
    }
  }

  const api = {
    INSTRUMENT_TRACK_IDS,
    INSTRUMENT_OUTPUT_KEYS,
    IN_PROGRESS_STATUSES,
    TERMINAL_STATUSES,
    JOB_CANCELLED_MESSAGE,
    MAX_JOB_DURATION_SECONDS,
    isJobCancelledForId,
    formatJobDisplayLabel,
    formatJobMetaLabel,
    readYoutubeVideoTitle,
    STORAGE_KEYS,
    JOB_LOCAL_KEYS,
    STATUS_VIEW,
    TRACK_PROGRESS_OFFSET,
    STAGE_PROGRESS,
    PIPELINE_STAGE_ORDER,
    PIPELINE_STAGE_META,
    normalizePipelineStage,
    pipelineStageIndex,
    advancePipelineStage,
    sanitizePipelineStageForJobStatus,
    coalesceJobStatus,
    clampInProgressProgress,
    applyProgressRamp,
    PROGRESS_RAMP_MAX_DELTA,
    isJobWrappingUp,
    wrappingUpProgress,
    mergeTrackStates,
    pipelineStageMeta,
    deriveTrackStatus,
    computePipelineProgress,
    instrumentStageHint,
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
    extractYoutubeVideoId,
    rememberYouTubePageTitle,
    cacheTitleForVideoId,
    resolveYoutubeJobUrl,
    toCanonicalYoutubeWatchUrl,
    buildYoutubeWatchUrl,
    isGenericYoutubeTitle,
    readYoutubeVideoTitleForUrl,
    resolveYoutubeTitleForJobUrl,
    resolveYoutubeTitleForJobUrlAsync,
    readDomYoutubeVideoId,
    getYouTubePageUrl,
    getPanelJobUrl,
    watchYouTubePageNavigation,
  };

  function readCurrentPageUrlForRuntime() {
    try {
      const panel = getPanelJobUrl();
      if (panel) {
        return panel;
      }
    } catch {
      // ignore
    }
    const domId = readDomYoutubeVideoId();
    if (domId) {
      return buildYoutubeWatchUrl(domId);
    }
    try {
      return window.location.href.split("#")[0] || "";
    } catch {
      return "";
    }
  }

  if (typeof chrome !== "undefined" && chrome.runtime?.onMessage) {
    chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (message?.type === "BANDI_GET_PAGE_URL") {
        sendResponse({ url: readCurrentPageUrlForRuntime() });
        return;
      }
      if (message?.type === "BANDI_GET_PAGE_TITLE") {
        const targetUrl = message.url || readCurrentPageUrlForRuntime();
        rememberYouTubePageTitle();
        const title = resolveYoutubeTitleForJobUrl(targetUrl) || null;
        sendResponse({ title });
        return;
      }
      if (message?.type === "BANDI_RESOLVE_PAGE_TITLE") {
        void (async () => {
          const targetUrl = message.url || readCurrentPageUrlForRuntime();
          const title = (await resolveYoutubeTitleForJobUrlAsync(targetUrl)) || null;
          sendResponse({ title });
        })();
        return true;
      }
    });
  }

  global.BandiJobCoordinator = api;
})(typeof globalThis !== "undefined" ? globalThis : window);
