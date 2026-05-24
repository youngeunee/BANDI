/**
 * 알림(chrome.notifications) 미사용 — OS별 필수 필드 오류 방지.
 * 배지·툴팁만 사용합니다.
 * job 상태 폴링은 이 서비스 워커만 수행하고 chrome.storage.local 에 기록합니다.
 */
importScripts("bandi-job-coordinator.js");

const C = BandiJobCoordinator;
const DEFAULT_API_BASE_URL = "https://bandi.io.kr";
const SYNC_API_BASE_KEY = "apiBaseUrl";
const POLL_INTERVAL_MS = 10000;
const JOB_PDF_DOWNLOADED_ID_KEY = "bandiJobPdfDownloadedId";
const JOB_DOWNLOAD_CLAIM_KEY = "bandiJobDownloadClaim";
/** 동일 job 완료 처리(library+다운로드) 중복 방지 */
const jobCompletionInFlight = new Set();
const BANDI_ACCESS_TOKEN_KEY = "bandiAccessToken";
const LEGACY_GOOGLE_TOKEN_KEY = "googleAccessToken";
const BACKEND_USER_META_KEY = "bandiBackendUserMeta";
const OAUTH_BRIDGE_FILE = "oauth-bridge.html";

const YOUTUBE_DOCUMENT_PATTERNS = [
  "*://*.youtube.com/*",
  "*://youtube.com/*",
  "*://m.youtube.com/*",
  "*://music.youtube.com/*",
  "*://youtu.be/*",
];


let jobPollTimer = null;
let pollFailureCount = 0;
let pollFailureJobId = null;
const MAX_POLL_FAILURES = 5;
/** chrome.downloads id → jobId */
const pendingPdfDownloadJobs = new Map();
/** jobId → { total, completed } — outputs 전체 다운로드 배치 */
const pendingDownloadBatches = new Map();

function mergeJobTitle(existingTitle, incomingTitle) {
  const next = String(incomingTitle ?? "").trim();
  if (next) return next;
  const prev = String(existingTitle ?? "").trim();
  return prev || null;
}

async function getStoredJobLabel(jobId) {
  const K = C.STORAGE_KEYS;
  const local = await chrome.storage.local.get({
    [K.activeJobId]: null,
    [K.activeJobTitle]: null,
  });
  if (local[K.activeJobId] != null && String(local[K.activeJobId]) !== String(jobId)) {
    return C.formatJobDisplayLabel(jobId, null);
  }
  return C.formatJobDisplayLabel(jobId, local[K.activeJobTitle]);
}

async function clearActiveJobAfterPdfDownload(jobId) {
  const label = await getStoredJobLabel(jobId);
  notify("Bandi", `결과 다운로드 완료 (${label})`);
}

function onDownloadFinished(jobId, downloadId) {
  pendingPdfDownloadJobs.delete(downloadId);
  const batch = pendingDownloadBatches.get(jobId);
  if (!batch) {
    void clearActiveJobAfterPdfDownload(jobId);
    return;
  }
  batch.completed += 1;
  if (batch.completed >= batch.total) {
    pendingDownloadBatches.delete(jobId);
    void clearActiveJobAfterPdfDownload(jobId);
  }
}

if (chrome.downloads?.onChanged) {
  chrome.downloads.onChanged.addListener((delta) => {
    const downloadId = delta.id;
    if (downloadId == null) return;

    const terminal = delta.state?.current;
    if (terminal === "complete") {
      const jobId = pendingPdfDownloadJobs.get(downloadId);
      if (jobId != null) {
        onDownloadFinished(jobId, downloadId);
      }
      return;
    }
    if (terminal === "interrupted" || delta.error) {
      pendingPdfDownloadJobs.delete(downloadId);
    }
  });
}

function stopJobPolling() {
  if (jobPollTimer != null) {
    clearInterval(jobPollTimer);
    jobPollTimer = null;
  }
}

function startJobPolling() {
  stopJobPolling();
  pollFailureCount = 0;
  pollFailureJobId = null;
  jobPollTimer = setInterval(() => {
    void pollAndPersistActiveJob();
  }, POLL_INTERVAL_MS);
  void pollAndPersistActiveJob();
}

async function resumeJobPollingIfNeeded() {
  const K = C.STORAGE_KEYS;
  const local = await chrome.storage.local.get({
    [K.activeJobId]: null,
    [K.activeJobStatus]: null,
    [K.activeJobCancelled]: null,
  });
  const jobId = local[K.activeJobId];
  if (
    jobId &&
    !C.isJobCancelledForId(local[K.activeJobCancelled], jobId) &&
    !C.TERMINAL_STATUSES.includes(C.normalizeStatus(local[K.activeJobStatus]))
  ) {
    startJobPolling();
  }
}

async function isJobCancellationActive(jobId) {
  const K = C.STORAGE_KEYS;
  const local = await chrome.storage.local.get({ [K.activeJobCancelled]: null });
  return C.isJobCancelledForId(local[K.activeJobCancelled], jobId);
}

async function cancelActiveJob() {
  const K = C.STORAGE_KEYS;
  const local = await chrome.storage.local.get({
    [K.activeJobId]: null,
    [K.activeJobStatus]: null,
    [K.activeJobCancelled]: null,
  });
  const jobId = local[K.activeJobId];
  if (jobId == null) {
    return { ok: false, error: "진행 중인 작업이 없습니다." };
  }
  if (C.isJobCancelledForId(local[K.activeJobCancelled], jobId)) {
    stopJobPolling();
    return { ok: true, jobId, alreadyCancelled: true };
  }
  const status = C.normalizeStatus(local[K.activeJobStatus]);
  if (C.TERMINAL_STATUSES.includes(status)) {
    return { ok: false, error: "이미 완료되었거나 종료된 작업입니다." };
  }

  stopJobPolling();
  pollFailureCount = 0;
  pollFailureJobId = null;

  for (const [downloadId, pendingJobId] of pendingPdfDownloadJobs.entries()) {
    if (String(pendingJobId) !== String(jobId)) continue;
    pendingPdfDownloadJobs.delete(downloadId);
    if (chrome.downloads?.cancel) {
      try {
        await chrome.downloads.cancel(downloadId);
      } catch {
        // ignore
      }
    }
  }

  await chrome.storage.local.set({
    [K.activeJobStatus]: "FAILED",
    [K.activeJobMessage]: C.JOB_CANCELLED_MESSAGE,
    [K.activeJobTracks]: C.tracksFromJobPayload({
      status: "FAILED",
      errorMessage: C.JOB_CANCELLED_MESSAGE,
    }),
    [K.activeJobResultPdfUrl]: null,
    [K.activeJobCancelled]: jobId,
    [K.activeJobPollTick]: Date.now(),
  });
  const label = await getStoredJobLabel(jobId);
  notify("Bandi", `${label} 작업을 중단했습니다.`);
  return { ok: true, jobId };
}

async function pollAndPersistActiveJob() {
  const K = C.STORAGE_KEYS;
  const local = await chrome.storage.local.get({
    [K.activeJobId]: null,
    [K.activeJobCancelled]: null,
  });
  const jobId = local[K.activeJobId];
  if (jobId == null) {
    stopJobPolling();
    pollFailureCount = 0;
    pollFailureJobId = null;
    return null;
  }
  if (C.isJobCancelledForId(local[K.activeJobCancelled], jobId)) {
    stopJobPolling();
    return null;
  }
  if (pollFailureJobId !== jobId) {
    pollFailureJobId = jobId;
    pollFailureCount = 0;
  }
  try {
    const payload = await fetchJobStatusFromApi(jobId);
    if (await isJobCancellationActive(jobId)) {
      stopJobPolling();
      return null;
    }
    pollFailureCount = 0;
    const status = C.normalizeStatus(payload?.status);
    const pipelineStage = C.normalizePipelineStage(payload?.stage);
    const prevSnapshot = await chrome.storage.local.get({
      [K.activeJobStatus]: null,
      [K.activeJobTitle]: null,
      [K.activeJobStage]: null,
      [K.activeJobTracks]: null,
      [K.activeJobStartedAt]: null,
      [K.activeJobProgressMax]: 0,
    });
    const coalescedStatus = C.coalesceJobStatus(
      prevSnapshot[K.activeJobStatus],
      status,
      payload,
    );
    const coalescedStage = C.advancePipelineStage(
      prevSnapshot[K.activeJobStage],
      pipelineStage,
      coalescedStatus,
    );
    const tracks = C.mergeTrackStates(
      prevSnapshot[K.activeJobTracks],
      C.tracksFromJobPayload({
        ...payload,
        status: coalescedStatus,
        stage: coalescedStage || pipelineStage || payload?.stage,
      }),
    );
    const prevStatus = C.normalizeStatus(prevSnapshot[K.activeJobStatus]);
    const nextTitle = mergeJobTitle(prevSnapshot[K.activeJobTitle], payload?.title);
    const outputs =
      payload?.outputs && typeof payload.outputs === "object" ? payload.outputs : null;
    const startedAt = prevSnapshot[K.activeJobStartedAt];
    const elapsedSec =
      typeof startedAt === "number" && startedAt > 0
        ? Math.max(0, Math.floor((Date.now() - startedAt) / 1000))
        : undefined;
    const prevProgressMax = Number(prevSnapshot[K.activeJobProgressMax]) || 0;
    const downloadedMark = await chrome.storage.local.get({
      [JOB_PDF_DOWNLOADED_ID_KEY]: null,
    });
    const alreadyDownloaded =
      String(downloadedMark[JOB_PDF_DOWNLOADED_ID_KEY] ?? "") === String(jobId);
    const willRunCompletion =
      coalescedStatus === "DONE" && (prevStatus !== "DONE" || !alreadyDownloaded);
    const wrappingUp = willRunCompletion;
    const jobView = C.getJobView(coalescedStatus, {
      pipelineStage: coalescedStage || null,
      pollTick: Date.now(),
      progressMax: prevProgressMax,
      elapsedSec,
      wrappingUp,
    });
    let nextProgressMax;
    if (coalescedStatus === "DONE") {
      nextProgressMax = wrappingUp
        ? C.applyProgressRamp(90, prevProgressMax, 2)
        : jobView.progress;
    } else if (C.TERMINAL_STATUSES.includes(coalescedStatus)) {
      nextProgressMax = jobView.progress;
    } else {
      nextProgressMax = C.clampInProgressProgress(jobView.progress, prevProgressMax);
    }
    await chrome.storage.local.set({
      [K.activeJobTracks]: tracks,
      [K.activeJobStatus]: coalescedStatus,
      [K.activeJobStage]: coalescedStage || null,
      [K.activeJobMessage]: payload?.errorMessage || null,
      [K.activeJobTitle]: nextTitle,
      [K.activeJobOutputs]: outputs,
      [K.activeJobProgressMax]: nextProgressMax,
      [K.activeJobWrappingUp]: wrappingUp ? true : null,
      [K.activeJobResultPdfUrl]:
        coalescedStatus === "DONE"
          ? payload?.s3Url ||
            payload?.resultPdfUrl ||
            `/api/v1/jobs/${jobId}/result.pdf`
          : null,
      [K.activeJobPollTick]: Date.now(),
    });
    if (C.TERMINAL_STATUSES.includes(coalescedStatus)) {
      stopJobPolling();
      if (coalescedStatus === "DONE" && willRunCompletion) {
        void handleJobCompleted(jobId, payload);
      }
    }
    return payload;
  } catch (error) {
    if (await isJobCancellationActive(jobId)) {
      stopJobPolling();
      return null;
    }
    const msg = error instanceof Error ? error.message : String(error);
    pollFailureCount += 1;
    if (pollFailureCount >= MAX_POLL_FAILURES) {
      await chrome.storage.local.set({
        [K.activeJobStatus]: "FAILED",
        [K.activeJobMessage]: `상태 조회에 반복 실패했습니다: ${msg}`,
        [K.activeJobTracks]: C.tracksFromJobPayload({
          status: "FAILED",
          errorMessage: msg,
        }),
        [K.activeJobPollTick]: Date.now(),
      });
      stopJobPolling();
    } else {
      const prev = await chrome.storage.local.get({
        [K.activeJobStatus]: "PENDING",
        [K.activeJobMessage]: null,
      });
      await chrome.storage.local.set({
        [K.activeJobStatus]: prev[K.activeJobStatus] || "PENDING",
        [K.activeJobMessage]: `상태 확인 재시도 중 (${pollFailureCount}/${MAX_POLL_FAILURES}): ${msg}`,
        [K.activeJobPollTick]: Date.now(),
      });
    }
    throw error;
  }
}

function isYoutubeUrl(url) {
  if (!url) return false;
  try {
    const host = new URL(url).hostname.replace(/^www\./, "");
    return host === "youtube.com" || host === "m.youtube.com" || host === "music.youtube.com" || host === "youtu.be";
  } catch {
    return false;
  }
}

async function reloadYoutubeTabs() {
  try {
    const tabs = await chrome.tabs.query({});
    for (const tab of tabs) {
      if (tab.id != null && isYoutubeUrl(tab.url)) {
        await chrome.tabs.reload(tab.id);
      }
    }
  } catch (_) {
    // ignore
  }
}

function notifyYoutubePageUrlChanged(tabId, url) {
  if (tabId == null || !url || !isYoutubeUrl(url)) {
    return;
  }
  chrome.tabs.sendMessage(tabId, { type: "BANDI_PAGE_URL_CHANGED", url }).catch(() => {});
}

chrome.tabs.onUpdated.addListener((tabId, info) => {
  if (info.url && isYoutubeUrl(info.url)) {
    notifyYoutubePageUrlChanged(tabId, info.url);
  }
});

if (chrome.webNavigation?.onHistoryStateUpdated) {
  chrome.webNavigation.onHistoryStateUpdated.addListener((details) => {
    if (details.frameId !== 0) {
      return;
    }
    notifyYoutubePageUrlChanged(details.tabId, details.url);
  });
}

chrome.runtime.onInstalled.addListener(async () => {
  await registerYoutubeContextMenu();
  await reloadYoutubeTabs();
  void resumeJobPollingIfNeeded();
});

chrome.runtime.onStartup.addListener(() => {
  void registerYoutubeContextMenu();
  void resumeJobPollingIfNeeded();
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  const K = C.STORAGE_KEYS;
  if (changes[K.activeJobCancelled]?.newValue != null) {
    stopJobPolling();
    return;
  }
  if (changes[K.activeJobId]?.newValue != null) {
    const cancelled = changes[K.activeJobCancelled]?.newValue;
    if (!C.isJobCancelledForId(cancelled, changes[K.activeJobId].newValue)) {
      startJobPolling();
    }
    return;
  }
  if (changes[K.activeJobId] && changes[K.activeJobId].newValue == null) {
    stopJobPolling();
  }
});

async function registerYoutubeContextMenu() {
  if (!chrome.contextMenus?.create) return;
  try {
    await chrome.contextMenus.removeAll();
  } catch (_) {
    // ignore
  }
  chrome.contextMenus.create({
    id: "bandi-youtube-sheet",
    title: "Bandi로 악보만들기",
    contexts: ["page", "link"],
    documentUrlPatterns: YOUTUBE_DOCUMENT_PATTERNS,
  });
}

function buildApiUrl(base, path) {
  return `${base}${path.startsWith("/") ? "" : "/"}${path}`;
}

async function getResolvedApiBaseUrl() {
  try {
    const stored = await chrome.storage.sync.get({ [SYNC_API_BASE_KEY]: "" });
    const raw = String(stored[SYNC_API_BASE_KEY] ?? "").trim();
    if (raw.length > 0 && /^https?:\/\//i.test(raw)) {
      return raw.replace(/\/$/, "");
    }
  } catch (_) {
    // ignore
  }
  return DEFAULT_API_BASE_URL;
}

/** API 베이스 → Bandi 웹(Next) 오리진 — 로컬은 8080→3000 */
function getResolvedWebBaseUrl(apiBase) {
  const fallback = DEFAULT_API_BASE_URL.replace(/\/$/, "");
  const raw = String(apiBase ?? fallback).trim().replace(/\/$/, "");
  try {
    const url = new URL(raw);
    if (
      (url.hostname === "localhost" || url.hostname === "127.0.0.1") &&
      url.port === "8080"
    ) {
      url.port = "3000";
    }
    return url.origin;
  } catch {
    return fallback;
  }
}

function buildSheetViewerUrl(webBase, scoreId) {
  const id = String(scoreId ?? "").trim();
  if (!/^\d+$/.test(id)) {
    return null;
  }
  return `${String(webBase).replace(/\/$/, "")}/sheet/${encodeURIComponent(id)}`;
}

async function fetchMeScoresRows(token) {
  const base = await getResolvedApiBaseUrl();
  const response = await fetch(buildApiUrl(base, "/api/v1/me/scores"), {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    return null;
  }
  const rows = await readResponsePayload(response);
  return Array.isArray(rows) ? rows : null;
}

async function findScoreIdForJobPart(token, jobId, partType, outputKey) {
  const rows = await fetchMeScoresRows(token);
  if (!rows?.length) {
    return null;
  }
  const match = rows.find(
    (row) =>
      String(row?.jobId) === String(jobId) &&
      (String(row?.partType ?? "").toUpperCase() === partType ||
        String(row?.outputKey ?? "") === outputKey),
  );
  return match?.id ?? null;
}

async function readResponsePayload(response) {
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}

async function createJob(sourceUrl, title, token) {
  const base = await getResolvedApiBaseUrl();
  const body = { url: sourceUrl };
  const trimmedTitle = String(title ?? "").trim();
  if (trimmedTitle) {
    body.title = trimmedTitle;
  }
  const response = await fetch(buildApiUrl(base, "/api/v1/jobs"), {
    method: "POST",
    headers: { "content-type": "application/json", ...authHeaders(token) },
    body: JSON.stringify(body),
  });
  const payload = await readResponsePayload(response);
  if (!response.ok) {
    throw new Error(payload?.message || payload?.error || "요청에 실패했습니다.");
  }
  return payload;
}

async function fetchJobStatusFromApi(jobId) {
  const base = await getResolvedApiBaseUrl();
  const id = encodeURIComponent(String(jobId));
  const response = await fetch(buildApiUrl(base, `/api/v1/jobs/${id}`));
  const payload = await readResponsePayload(response);
  if (!response.ok) {
    throw new Error(payload?.message || payload?.error || "상태 조회에 실패했습니다.");
  }
  return payload;
}

async function claimJobDownload(jobId, force) {
  const local = await chrome.storage.local.get({
    [JOB_PDF_DOWNLOADED_ID_KEY]: null,
    [JOB_DOWNLOAD_CLAIM_KEY]: null,
  });
  if (!force) {
    if (local[JOB_PDF_DOWNLOADED_ID_KEY] === jobId) {
      return false;
    }
    if (local[JOB_DOWNLOAD_CLAIM_KEY] === jobId) {
      return false;
    }
  }
  await chrome.storage.local.set({ [JOB_DOWNLOAD_CLAIM_KEY]: jobId });
  return true;
}

async function releaseJobDownloadClaim() {
  await chrome.storage.local.remove(JOB_DOWNLOAD_CLAIM_KEY);
}

async function getBandiAccessToken() {
  const local = await chrome.storage.local.get({
    [BANDI_ACCESS_TOKEN_KEY]: null,
    [LEGACY_GOOGLE_TOKEN_KEY]: null,
  });
  const primary =
    typeof local[BANDI_ACCESS_TOKEN_KEY] === "string" ? local[BANDI_ACCESS_TOKEN_KEY].trim() : "";
  const legacy =
    typeof local[LEGACY_GOOGLE_TOKEN_KEY] === "string" ? local[LEGACY_GOOGLE_TOKEN_KEY].trim() : "";
  return primary || legacy || null;
}

function authHeaders(token) {
  const trimmed = String(token ?? "").trim();
  if (!trimmed) {
    return {};
  }
  return { Authorization: `Bearer ${trimmed}` };
}

/**
 * job outputs(musicxml 파트) 전체를 내 악보에 저장합니다.
 * @returns {Promise<{ ok: true, mode: "multi", count: number } | { ok: true, mode: "primary" }>}
 */
async function registerJobScoresForUser(jobId, token) {
  const accessToken = String(token ?? "").trim();
  if (!accessToken) {
    throw new Error("로그인이 필요합니다. 확장 설정에서 로그인해 주세요.");
  }

  const base = await getResolvedApiBaseUrl();
  const id = encodeURIComponent(String(jobId));
  const headers = authHeaders(accessToken);

  try {
    await fetchJobStatusFromApi(jobId);
  } catch {
    // library 시도는 계속 — BE가 동기화할 수 있음
  }

  const libraryResponse = await fetch(buildApiUrl(base, `/api/v1/jobs/${id}/library`), {
    method: "POST",
    headers,
  });
  const libraryBody = await readResponsePayload(libraryResponse);
  if (!libraryResponse.ok) {
    const errMsg =
      libraryBody?.message ||
      libraryBody?.error ||
      (libraryResponse.status === 401
        ? "로그인이 필요합니다. 확장 설정에서 로그인해 주세요."
        : "내 계정에 악보를 저장하지 못했습니다.");
    throw new Error(errMsg);
  }

  const savedCount =
    typeof libraryBody?.savedCount === "number"
      ? libraryBody.savedCount
      : typeof libraryBody?.saved_count === "number"
        ? libraryBody.saved_count
        : 0;
  if (savedCount < 1) {
    throw new Error(
      "저장할 악보 결과가 없습니다. 작업이 완료된 뒤 잠시 후 다시 시도해 주세요.",
    );
  }
  if (savedCount > 1) {
    return { ok: true, mode: "multi", count: savedCount };
  }
  return { ok: true, mode: "primary" };
}

function objectPathFromDownloadUrl(url) {
  const trimmed = String(url ?? "").trim();
  if (!trimmed) {
    return "";
  }
  try {
    return new URL(trimmed).pathname.toLowerCase();
  } catch {
    const noQuery = trimmed.split("?")[0];
    return noQuery.toLowerCase();
  }
}

function bufferStartsWithPdf(buffer) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (bytes.length < 4) {
    return false;
  }
  if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) {
    return true;
  }
  let index = 0;
  while (index < bytes.length && (bytes[index] === 0x20 || bytes[index] === 0x0a || bytes[index] === 0x0d || bytes[index] === 0x09)) {
    index += 1;
  }
  if (index >= bytes.length || bytes[index] !== 0x3c) {
    return false;
  }
  return false;
}

async function downloadUrlHasPdfBytes(url) {
  const trimmed = String(url ?? "").trim();
  if (!trimmed) {
    return false;
  }
  try {
    let response = await fetch(trimmed, {
      method: "GET",
      headers: { Range: "bytes=0-7" },
      credentials: "omit",
    });
    if (!response.ok) {
      response = await fetch(trimmed, { method: "GET", credentials: "omit" });
    }
    if (!response.ok) {
      return false;
    }
    const buffer = await response.arrayBuffer();
    return bufferStartsWithPdf(buffer);
  } catch {
    return false;
  }
}

async function fetchResultDownloadFiles(jobId, token) {
  const base = await getResolvedApiBaseUrl();
  const id = encodeURIComponent(String(jobId));
  const response = await fetch(buildApiUrl(base, `/api/v1/jobs/${id}/result-downloads`), {
    method: "GET",
    headers: authHeaders(token),
  });
  const body = await readResponsePayload(response);
  if (!response.ok) {
    throw new Error(body?.message || body?.error || "결과 파일 목록을 가져오지 못했습니다.");
  }
  const files = Array.isArray(body?.files) ? body.files : [];
  const candidates = files.filter(
    (file) =>
      typeof file?.downloadUrl === "string" &&
      file.downloadUrl.length > 0 &&
      isPdfResultDownloadFile(file),
  );
  const verified = [];
  for (const file of candidates) {
    if (await downloadUrlHasPdfBytes(file.downloadUrl)) {
      verified.push(file);
    }
  }
  return verified;
}

function isPdfResultDownloadFile(file) {
  const name = String(file?.name ?? "").toLowerCase();
  if (
    name.endsWith("_musicxml") ||
    name.endsWith("_midi") ||
    name === "manifest" ||
    name === "source_mp3" ||
    name.startsWith("source_") ||
    name.startsWith("stem_")
  ) {
    return false;
  }
  const path = objectPathFromDownloadUrl(file?.downloadUrl);
  if (
    path.includes(".musicxml") ||
    path.endsWith(".mxl") ||
    path.includes(".mp3") ||
    path.includes(".zip") ||
    (path.includes(".mid") && !path.includes(".pdf"))
  ) {
    return false;
  }
  if (name.endsWith("_pdf")) {
    return true;
  }
  return path.endsWith(".pdf");
}

function resolveDownloadFilename(jobId, file) {
  const outputKey = String(file?.name ?? "");
  let name =
    typeof file?.fileName === "string" && file.fileName.length > 0 ? file.fileName : "";
  if (name) {
    if (!name.toLowerCase().endsWith(".pdf")) {
      const dot = name.lastIndexOf(".");
      name = `${dot > 0 ? name.slice(0, dot) : name}.pdf`;
    }
    return name;
  }
  const safeName = outputKey.replace(/[^a-zA-Z0-9._-]+/g, "_") || "result";
  return `bandi-${jobId}-${safeName.replace(/_pdf$/i, "")}.pdf`;
}

async function startChromeDownload(url, filename) {
  return new Promise((resolve, reject) => {
    chrome.downloads.download(
      { url, filename, saveAs: false },
      (id) => {
        const err = chrome.runtime.lastError;
        if (err) {
          reject(new Error(err.message));
          return;
        }
        if (id == null) {
          reject(new Error("다운로드 ID를 받지 못했습니다."));
          return;
        }
        resolve(id);
      },
    );
  });
}

async function fetchPrimaryResultDownloadUrl(jobId, token) {
  const base = await getResolvedApiBaseUrl();
  const id = encodeURIComponent(String(jobId));
  const response = await fetch(buildApiUrl(base, `/api/v1/jobs/${id}/result-url`), {
    method: "GET",
    headers: authHeaders(token),
  });
  const body = await readResponsePayload(response);
  if (!response.ok) {
    throw new Error(body?.message || body?.error || "대표 결과 URL을 가져오지 못했습니다.");
  }
  const downloadUrl = body?.downloadUrl;
  if (typeof downloadUrl !== "string" || downloadUrl.length === 0) {
    throw new Error("대표 결과 URL이 비어 있습니다.");
  }
  if (!(await downloadUrlHasPdfBytes(downloadUrl))) {
    throw new Error("대표 결과 파일이 PDF가 아닙니다.");
  }
  return downloadUrl;
}

async function downloadJobResults(jobId, payload, options = {}) {
  const force = Boolean(options.force);
  const token = options.token != null ? options.token : await getBandiAccessToken();
  const settings = await chrome.storage.sync.get({ autoDownloadPdf: true });
  if (!settings.autoDownloadPdf && !force) {
    return { ok: false, skipped: true, reason: "auto_download_off" };
  }

  if (!(await claimJobDownload(jobId, force))) {
    return { ok: true, skipped: true, reason: "already_downloaded" };
  }

  try {
    try {
      await fetchJobStatusFromApi(jobId);
    } catch {
      // result-downloads 시도는 계속
    }

    let files = await fetchResultDownloadFiles(jobId, token);
    if (files.length === 0) {
      files = await fetchResultDownloadFiles(jobId, token);
    }
    if (files.length === 0 && token) {
      try {
        const downloadUrl = await fetchPrimaryResultDownloadUrl(jobId, token);
        files = [
          {
            name: "result",
            downloadUrl,
            fileName: `bandi-${jobId}-result.pdf`,
          },
        ];
      } catch {
        // 아래 공통 오류로 처리
      }
    }
    if (
      files.length === 0 &&
      typeof payload?.s3Url === "string" &&
      /^https?:\/\//i.test(payload.s3Url) &&
      isPdfResultDownloadFile({
        name: "result",
        downloadUrl: payload.s3Url,
        fileName: `bandi-${jobId}-result.pdf`,
      }) &&
      (await downloadUrlHasPdfBytes(payload.s3Url))
    ) {
      files = [
        {
          name: "result",
          downloadUrl: payload.s3Url,
          fileName: `bandi-${jobId}-result.pdf`,
        },
      ];
    }
    if (files.length === 0) {
      throw new Error(
        "다운로드할 결과 파일이 없습니다. 작업이 완료된 뒤 잠시 후 다시 시도해 주세요.",
      );
    }

    const downloadIds = [];
    for (const file of files) {
      if (!(await downloadUrlHasPdfBytes(file.downloadUrl))) {
        console.warn("[Bandi] skip non-PDF download", file?.name, file?.downloadUrl);
        continue;
      }
      const filename = resolveDownloadFilename(jobId, file);
      const downloadId = await startChromeDownload(file.downloadUrl, filename);
      downloadIds.push(downloadId);
      pendingPdfDownloadJobs.set(downloadId, jobId);
    }
    if (downloadIds.length === 0) {
      throw new Error(
        "다운로드할 PDF 결과가 없습니다. MusicXML만 생성된 경우 서버를 재배포한 뒤 작업을 다시 시도해 주세요.",
      );
    }

    pendingDownloadBatches.set(jobId, { total: downloadIds.length, completed: 0 });
    await chrome.storage.local.set({ [JOB_PDF_DOWNLOADED_ID_KEY]: jobId });

    let host = await getResolvedApiBaseUrl();
    try {
      host = new URL(host).host;
    } catch (_) {
      // keep string
    }
    const label = await getStoredJobLabel(jobId);
    notify("Bandi", `결과 ${files.length}개 다운로드 시작 (${label} · ${host})`);
    return { ok: true, count: files.length, downloadIds };
  } catch (error) {
    await releaseJobDownloadClaim();
    throw error;
  } finally {
    await releaseJobDownloadClaim();
  }
}

async function maybeAutoDownloadJobResult(jobId, payload, token) {
  try {
    return await downloadJobResults(jobId, payload, { force: false, token });
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    console.warn("[Bandi] auto download failed", msg);
    notify("Bandi", `자동 다운로드 실패: ${msg}`);
    return { ok: false, error: msg };
  }
}

async function handleJobCompleted(jobId, payload, options = {}) {
  const completionKey = String(jobId);
  if (jobCompletionInFlight.has(completionKey)) {
    return { ok: true, skipped: true, reason: "completion_in_flight" };
  }
  jobCompletionInFlight.add(completionKey);
  try {
    return await handleJobCompletedInner(jobId, payload, options);
  } finally {
    jobCompletionInFlight.delete(completionKey);
    await clearJobWrappingUp(jobId);
  }
}

async function clearJobWrappingUp(jobId) {
  const K = C.STORAGE_KEYS;
  await chrome.storage.local.set({
    [K.activeJobWrappingUp]: null,
    [K.activeJobProgressMax]: 100,
    [K.activeJobPollTick]: Date.now(),
  });
}

async function handleJobCompletedInner(jobId, payload, options = {}) {
  const token = await getBandiAccessToken();
  const skipLibrary = Boolean(options.skipLibrary);

  if (token && !skipLibrary) {
    try {
      const registered = await registerJobScoresForUser(jobId, token);
      const label = await getStoredJobLabel(jobId);
      const hint = registered.mode === "multi" ? `${registered.count}개 파트` : "대표 악보";
      notify("Bandi", `내 계정에 저장됨 (${hint} · ${label})`);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      console.warn("[Bandi] account save failed", msg);
      notify("Bandi", `내 계정 저장 실패: ${msg}`);
    }
  } else if (token && skipLibrary) {
    const label = await getStoredJobLabel(jobId);
    notify("Bandi", `이미 저장된 악보 — 다운로드만 진행 (${label})`);
  }

  return maybeAutoDownloadJobResult(jobId, payload, token);
}

function notify(title, message) {
  const safeTitle = String(title ?? "Bandi").trim() || "Bandi";
  const safeMessage = String(message ?? "").trim() || "알림";
  const line = `${safeTitle}: ${safeMessage}`;
  console.info("[Bandi]", line);
  const tip = line.length > 110 ? `${line.slice(0, 107)}…` : line;
  const p1 = chrome.action.setBadgeText({ text: "!" });
  const p2 = chrome.action.setBadgeBackgroundColor({ color: "#0a84ff" });
  const p3 = chrome.action.setTitle({ title: tip });
  void Promise.all([p1, p2, p3]).catch(() => {});
}

function readTitleFromPageDom() {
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
      const el = document.querySelector(sel);
      if (el?.textContent?.trim()) {
        return el.textContent.trim();
      }
    }
    const fromDoc = String(document.title || "")
      .replace(/\s*-\s*YouTube\s*$/i, "")
      .trim();
    return fromDoc;
  } catch {
    return "";
  }
}

function normalizeFetchedYoutubeTitle(title) {
  const trimmed = String(title ?? "").trim();
  if (!trimmed || C.isGenericYoutubeTitle(trimmed)) {
    return null;
  }
  return trimmed;
}

/** 패널에 표시된 watch URL 기준 제목 (현재 탭 DOM과 무관) */
async function fetchYoutubeTitleViaOEmbed(panelUrl) {
  const normalized = C.normalizeJobUrl(String(panelUrl ?? "").trim());
  if (!C.extractYoutubeVideoId(normalized)) {
    return null;
  }
  const endpoint = `https://www.youtube.com/oembed?url=${encodeURIComponent(normalized)}&format=json`;
  try {
    const response = await fetch(endpoint);
    if (!response.ok) {
      return null;
    }
    const data = await response.json();
    return normalizeFetchedYoutubeTitle(data?.title);
  } catch {
    return null;
  }
}

/** 패널 URL → oEmbed 우선, 실패 시 해당 URL로 탭 DOM 조회 */
async function resolveTitleForPanelUrl(panelUrl, tabId) {
  const normalized = C.normalizeJobUrl(String(panelUrl ?? "").trim());
  if (!C.extractYoutubeVideoId(normalized)) {
    return null;
  }
  const fromOEmbed = await fetchYoutubeTitleViaOEmbed(normalized);
  if (fromOEmbed) {
    return fromOEmbed;
  }
  if (tabId == null) {
    return null;
  }
  let title = await fetchYoutubeTitleFromTab(tabId, normalized, true);
  if (!title) {
    title = await fetchYoutubeTitleFromTab(tabId, normalized, false);
  }
  return title;
}

async function resolvePanelJobTitle(panelUrl, options = {}) {
  const fromMessage = normalizeFetchedYoutubeTitle(options.title);
  if (fromMessage) {
    return fromMessage;
  }
  return resolveTitleForPanelUrl(panelUrl, options.tabId ?? null);
}

const INSTRUMENT_PART_TYPES = {
  guitar1: "GUITAR1",
  guitar2: "GUITAR2",
  drums: "DRUMS",
  bass: "BASS",
  piano: "PIANO",
};

function outputKeyHasPdf(outputs, outputKey) {
  if (!outputs || typeof outputs !== "object" || !outputKey) {
    return false;
  }
  const entry = outputs[outputKey];
  if (entry == null) {
    return false;
  }
  if (typeof entry === "string") {
    return entry.toLowerCase().includes(".pdf") || entry.length > 0;
  }
  if (typeof entry === "object") {
    const url = String(entry.url ?? entry.s3Url ?? entry.path ?? "").toLowerCase();
    const name = String(entry.fileName ?? entry.name ?? "").toLowerCase();
    return url.includes(".pdf") || name.includes(".pdf") || Boolean(url || name);
  }
  return true;
}

async function fetchLatestLibraryJobScores(token) {
  const base = await getResolvedApiBaseUrl();
  const response = await fetch(buildApiUrl(base, "/api/v1/me/scores"), {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    return null;
  }
  const rows = await readResponsePayload(response);
  if (!Array.isArray(rows) || rows.length === 0) {
    return null;
  }

  let latestJobId = null;
  let latestMs = -1;
  let jobTitle = null;
  for (const row of rows) {
    const jobId = row?.jobId;
    if (jobId == null) continue;
    const ms = Date.parse(String(row.downloadedAt ?? ""));
    const scoreMs = Number.isNaN(ms) ? 0 : ms;
    if (scoreMs >= latestMs) {
      latestMs = scoreMs;
      latestJobId = jobId;
      jobTitle = row?.jobTitle ?? jobTitle;
    }
  }
  if (latestJobId == null) {
    return null;
  }
  const parts = rows.filter((row) => String(row?.jobId) === String(latestJobId));
  return { jobId: latestJobId, jobTitle, parts };
}

async function resolveInstrumentPreviewPayload(instrumentId) {
  const inst = String(instrumentId ?? "").trim();
  const outputKey = C.INSTRUMENT_OUTPUT_KEYS[inst];
  const partType = INSTRUMENT_PART_TYPES[inst];
  if (!outputKey || !partType) {
    return { ok: false, error: "알 수 없는 악기입니다." };
  }

  const K = C.STORAGE_KEYS;
  const local = await chrome.storage.local.get({
    [K.activeJobId]: null,
    [K.activeJobStatus]: null,
    [K.activeJobTitle]: null,
    [K.activeJobOutputs]: null,
  });
  const token = await getBandiAccessToken();
  const base = await getResolvedApiBaseUrl();
  const headers = token ? { Authorization: `Bearer ${token}` } : {};

  const activeStatus = C.normalizeStatus(local[K.activeJobStatus]);
  const activeJobId = local[K.activeJobId];
  const webBase = getResolvedWebBaseUrl(base);
  if (activeJobId != null && activeStatus === "DONE") {
    const outputs = local[K.activeJobOutputs];
    if (!outputs || outputKeyHasPdf(outputs, outputKey)) {
      let scoreId = null;
      if (token) {
        scoreId = await findScoreIdForJobPart(token, activeJobId, partType, outputKey);
      }
      return {
        ok: true,
        pdfUrl: buildApiUrl(base, `/api/v1/jobs/${activeJobId}/outputs/${outputKey}/pdf`),
        headers,
        jobId: activeJobId,
        jobTitle: local[K.activeJobTitle] ?? null,
        source: "active_job",
        scoreId,
        viewerUrl: scoreId ? buildSheetViewerUrl(webBase, scoreId) : null,
        outputKey,
        partType,
      };
    }
  }

  if (!token) {
    return {
      ok: false,
      error: "완료된 악보 미리보기는 로그인 후 이용할 수 있습니다.",
    };
  }

  const library = await fetchLatestLibraryJobScores(token);
  if (!library?.parts?.length) {
    return { ok: false, error: "미리볼 완료 악보가 없습니다." };
  }

  const match =
    library.parts.find(
      (row) =>
        String(row?.partType ?? "").toUpperCase() === partType ||
        String(row?.outputKey ?? "") === outputKey,
    ) ?? null;

  if (!match?.id) {
    return {
      ok: false,
      error: "이 악기 파트 악보가 아직 없습니다.",
    };
  }

  const pdfPath = String(match.pdfViewUrl ?? `/api/v1/me/scores/${match.id}/pdf`);
  const scoreId = match.id;
  return {
    ok: true,
    pdfUrl: buildApiUrl(base, pdfPath),
    headers,
    jobId: library.jobId,
    jobTitle: match.jobTitle ?? library.jobTitle ?? null,
    source: "library",
    scoreId,
    viewerUrl: buildSheetViewerUrl(webBase, scoreId),
    outputKey,
    partType,
  };
}

/** YouTube content script는 페이지 출처라 CORS 차단 — SW에서 PDF 바이트 조회 */
async function fetchPdfBytesForPreview(pdfUrl, headers = {}) {
  const url = String(pdfUrl ?? "").trim();
  if (!url) {
    throw new Error("PDF URL이 없습니다.");
  }
  const reqHeaders = { Accept: "application/pdf,*/*" };
  if (headers && typeof headers === "object") {
    for (const [key, value] of Object.entries(headers)) {
      if (value != null && String(value).trim()) {
        reqHeaders[key] = String(value);
      }
    }
  }
  const response = await fetch(url, {
    method: "GET",
    headers: reqHeaders,
    credentials: "omit",
    cache: "no-store",
  });
  if (!response.ok) {
    let detail = "";
    try {
      const payload = await readResponsePayload(response);
      detail = payload?.message || payload?.error || "";
    } catch {
      // ignore
    }
    throw new Error(
      detail ? `PDF ${response.status}: ${detail}` : `PDF 요청 실패 (${response.status})`,
    );
  }
  const buffer = await response.arrayBuffer();
  if (!buffer || buffer.byteLength < 4) {
    throw new Error("PDF 데이터가 비어 있습니다.");
  }
  return new Uint8Array(buffer);
}

async function fetchYoutubeTitleFromTab(tabId, jobUrl, withRetry = false) {
  if (tabId == null) {
    return null;
  }
  const type = withRetry ? "BANDI_RESOLVE_PAGE_TITLE" : "BANDI_GET_PAGE_TITLE";
  try {
    const response = await chrome.tabs.sendMessage(tabId, { type, url: jobUrl });
    const title = normalizeFetchedYoutubeTitle(response?.title);
    if (title) {
      return title;
    }
  } catch {
    // content script 미준비·탭 전환 직후 — executeScript 폴백
  }
  if (!chrome.scripting?.executeScript) {
    return null;
  }
  try {
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId },
      func: readTitleFromPageDom,
    });
    return normalizeFetchedYoutubeTitle(result);
  } catch {
    return null;
  }
}

async function refreshActiveJobTitleFromTab(jobId, tabId, jobUrl) {
  if (tabId == null || jobId == null) {
    return;
  }
  const lateTitle = await fetchYoutubeTitleFromTab(tabId, jobUrl, true);
  if (!lateTitle) {
    return;
  }
  const K = C.STORAGE_KEYS;
  const snap = await chrome.storage.local.get({
    [K.activeJobId]: null,
    [K.activeJobTitle]: null,
  });
  if (String(snap[K.activeJobId] ?? "") !== String(jobId)) {
    return;
  }
  const merged = mergeJobTitle(snap[K.activeJobTitle], lateTitle);
  if (!merged) {
    return;
  }
  await chrome.storage.local.set({
    [K.activeJobTitle]: merged,
    [K.activeJobPollTick]: Date.now(),
  });
}

async function resolveJobTitleForCreate(sourceUrl, options = {}, tabId) {
  const fromMessage = String(options.title ?? "").trim();
  if (fromMessage && !C.isGenericYoutubeTitle(fromMessage)) {
    return fromMessage;
  }
  if (tabId == null) {
    return null;
  }
  let title = await fetchYoutubeTitleFromTab(tabId, sourceUrl, true);
  if (!title) {
    title = await fetchYoutubeTitleFromTab(tabId, sourceUrl, false);
  }
  return title;
}

/** executeScript — BandiJobCoordinator.getYouTubePageUrl 과 동일 규칙 */
function readYoutubeUrlFromPageInTab() {
  function extractVideoId(rawUrl) {
    try {
      const u = new URL(String(rawUrl || ""));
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

  function toWatchUrl(videoId) {
    const id = String(videoId ?? "").trim();
    if (!id) return "";
    return `https://www.youtube.com/watch?v=${id}`;
  }

  function readDomYoutubeVideoId() {
    try {
      const flexy = document.querySelector("ytd-watch-flexy");
      const flexyId = flexy?.getAttribute?.("video-id");
      if (flexyId) return flexyId;
      const shorts = document.querySelector("ytd-shorts[video-id], ytd-shorts");
      const shortsId = shorts?.getAttribute?.("video-id");
      if (shortsId) return shortsId;
    } catch {
      // ignore
    }
    return null;
  }

  let href = "";
  try {
    href = window.location.href.split("#")[0];
    const topHref = window.top?.location?.href?.split("#")[0];
    if (
      topHref &&
      (topHref.includes("youtube.com") || topHref.includes("youtu.be"))
    ) {
      href = topHref;
    }
  } catch {
    // ignore
  }

  const domId = readDomYoutubeVideoId();
  const locId = extractVideoId(href);
  if (domId && (!locId || domId !== locId)) {
    return toWatchUrl(domId);
  }
  return href || "";
}

/** 패널·BANDI_GET_PAGE_URL 과 동일 URL (normalizeJobUrl + getYouTubePageUrl 규칙) */
async function readPanelJobUrlFromTab(tabId, fallbackUrl) {
  if (tabId != null) {
    try {
      const response = await chrome.tabs.sendMessage(tabId, { type: "BANDI_GET_PAGE_URL" });
      const fromPage = C.normalizeJobUrl(String(response?.url ?? "").trim());
      if (C.extractYoutubeVideoId(fromPage) && C.isAcceptableJobUrl(fromPage)) {
        return fromPage;
      }
    } catch {
      // ignore
    }
    const fromScript = await readLiveUrlFromTab(tabId);
    if (fromScript) {
      return fromScript;
    }
  }
  const fallback = C.normalizeJobUrl(String(fallbackUrl ?? "").trim());
  if (C.extractYoutubeVideoId(fallback) && C.isAcceptableJobUrl(fallback)) {
    return fallback;
  }
  return "";
}

async function readLiveUrlFromTab(tabId) {
  if (tabId == null) {
    return "";
  }
  const scriptTargets = [{ world: "MAIN" }, {}];
  for (const extra of scriptTargets) {
    try {
      if (!chrome.scripting?.executeScript) {
        break;
      }
      const [{ result }] = await chrome.scripting.executeScript({
        target: { tabId },
        func: readYoutubeUrlFromPageInTab,
        ...extra,
      });
      const fromScript = C.normalizeJobUrl(String(result ?? "").trim());
      if (C.extractYoutubeVideoId(fromScript) && C.isAcceptableJobUrl(fromScript)) {
        return fromScript;
      }
    } catch {
      // ignore
    }
  }
  return "";
}

async function resolveTabIdForCreate(sender, message) {
  if (sender?.tab?.id != null) {
    return sender.tab.id;
  }
  const fromMessage = message?.tabId;
  if (fromMessage != null) {
    return fromMessage;
  }
  try {
    const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
    return active?.id ?? null;
  } catch {
    return null;
  }
}

/** 패널·메시지에 담긴 URL 그대로 사용. 탭 재조회는 요청 URL에 videoId가 없을 때만 */
async function resolveJobUrlForCreate(requestedUrl, tabId) {
  const requested = C.normalizeJobUrl((requestedUrl || "").trim());
  if (C.extractYoutubeVideoId(requested)) {
    return requested;
  }

  if (tabId != null) {
    const live = await readLiveUrlFromTab(tabId);
    const liveId = C.extractYoutubeVideoId(live);
    if (liveId) {
      return C.normalizeJobUrl(live);
    }
    try {
      const tab = await chrome.tabs.get(tabId);
      const fromTab = C.normalizeJobUrl(tab.url || "");
      if (C.extractYoutubeVideoId(fromTab)) {
        return fromTab;
      }
    } catch {
      // ignore
    }
  }
  return requested;
}

async function runCreateJobFromUrl(url, options = {}, tabId) {
  const trimmed = options.usePanelUrl
    ? C.normalizeJobUrl(String(url ?? "").trim())
    : await resolveJobUrlForCreate(url, tabId);
  if (!trimmed) {
    const err = new Error("가져올 수 있는 URL이 없습니다.");
    notify("Bandi", err.message);
    throw err;
  }
  if (!C.extractYoutubeVideoId(trimmed) || !C.isAcceptableJobUrl(trimmed)) {
    const err = new Error(
      "유튜브 영상 주소(watch?v=…)가 필요합니다. 홈·목록 페이지 URL은 사용할 수 없습니다.",
    );
    notify("Bandi", err.message);
    throw err;
  }

  const K = C.STORAGE_KEYS;
  const existing = await chrome.storage.local.get({
    [K.activeJobId]: null,
    [K.activeJobStatus]: null,
    [K.activeJobTracks]: null,
  });
  if (
    !options.replace &&
    existing[K.activeJobId] &&
    C.isJobInProgress(
      C.normalizeStatus(existing[K.activeJobStatus]),
      existing[K.activeJobTracks],
    )
  ) {
    const busyLabel = await getStoredJobLabel(existing[K.activeJobId]);
    const err = new Error(
      `이미 진행 중인 작업이 있습니다 (${busyLabel}). 완료·실패 후 다시 시도하세요.`,
    );
    notify("Bandi", err.message);
    throw err;
  }

  const resolvedTitle = options.usePanelUrl
    ? await resolvePanelJobTitle(trimmed, {
        title: options.title,
        tabId: options.tabId ?? tabId,
      })
    : await resolveJobTitleForCreate(trimmed, options, tabId);
  const initialTitle = mergeJobTitle(null, resolvedTitle);
  if (initialTitle) {
    await chrome.storage.local.set({
      [K.activeJobUrl]: trimmed,
      [K.activeJobTitle]: initialTitle,
    });
  }
  const token = await getBandiAccessToken();
  const payload = await createJob(trimmed, resolvedTitle, token);
  const jobId = payload?.jobId ?? null;
  if (jobId) {
    const base = await getResolvedApiBaseUrl();
    let apiHost = base;
    try {
      apiHost = new URL(base).host;
    } catch (_) {
      // keep base
    }
    const label = C.formatJobDisplayLabel(jobId, initialTitle);
    const reused = Boolean(payload?.reused);
    const immediateDone = reused && C.normalizeStatus(payload?.status) === "DONE";
    const skipLibrary = Boolean(payload?.skipLibrarySave);
    const initialTracks = immediateDone
      ? C.tracksFromJobPayload({ status: "DONE" })
      : C.buildInitialJobTracks();
    await chrome.storage.local.set({
      [K.activeJobId]: jobId,
      [K.activeJobUrl]: trimmed,
      [K.activeJobTitle]: initialTitle,
      [K.activeJobTracks]: initialTracks,
      [K.activeJobStatus]: immediateDone ? "DONE" : "PENDING",
      [K.activeJobMessage]: null,
      [K.activeJobResultPdfUrl]: immediateDone
        ? buildApiUrl(base, `/api/v1/jobs/${jobId}/result.pdf`)
        : null,
      [K.activeJobStartedAt]: Date.now(),
      [K.activeJobCancelled]: null,
      [K.activeJobProgressMax]: immediateDone ? 94 : 0,
      [K.activeJobWrappingUp]: immediateDone ? true : null,
      [JOB_PDF_DOWNLOADED_ID_KEY]: null,
    });
    if (immediateDone) {
      stopJobPolling();
      notify(
        "Bandi",
        skipLibrary
          ? `기존 악보 재사용 — 다운로드만 (${label}) · API ${apiHost}`
          : `기존 악보 재사용 — 저장·다운로드 (${label}) · API ${apiHost}`,
      );
      void handleJobCompleted(
        jobId,
        { status: "DONE", url: trimmed, title: initialTitle },
        { skipLibrary },
      );
    } else {
      pollFailureCount = 0;
      pollFailureJobId = jobId;
      startJobPolling();
      notify("Bandi", `작업 시작 (${label}) · API ${apiHost}`);
    }
    if (!initialTitle && tabId != null) {
      void refreshActiveJobTitleFromTab(jobId, tabId, trimmed);
    }
    return { jobId, title: initialTitle, reused: immediateDone };
  }
  const err = new Error("작업 응답에 jobId가 없습니다.");
  notify("Bandi", err.message);
  throw err;
}

function parseOAuthCallbackUrl(responseUrl) {
  const u = new URL(responseUrl);
  let accessToken = u.searchParams.get("accessToken");
  let email = u.searchParams.get("email");
  let userId = u.searchParams.get("userId");
  if (!accessToken && u.hash) {
    const hash = new URLSearchParams(u.hash.replace(/^#/, ""));
    accessToken = hash.get("accessToken");
    email = email || hash.get("email");
    userId = userId || hash.get("userId");
  }
  return { accessToken, email, userId };
}

async function persistOAuthResult(responseUrl) {
  const { accessToken, email, userId } = parseOAuthCallbackUrl(responseUrl);
  if (!accessToken) {
    throw new Error("응답에 accessToken이 없습니다. 서버·GCP OAuth 설정을 확인하세요.");
  }
  const payload = { [BANDI_ACCESS_TOKEN_KEY]: accessToken };
  if (email || userId) {
    payload[BACKEND_USER_META_KEY] = {
      email: email || undefined,
      userId: userId || undefined,
    };
  }
  await chrome.storage.local.set(payload);
  try {
    await chrome.storage.local.remove([LEGACY_GOOGLE_TOKEN_KEY]);
  } catch (_) {
    // ignore
  }
}

async function openOAuthBridgePage() {
  const url = chrome.runtime.getURL(OAUTH_BRIDGE_FILE);
  const existing = await chrome.tabs.query({ url: `${url}*` });
  if (existing[0]?.id != null) {
    await chrome.tabs.update(existing[0].id, { active: true });
    return;
  }
  await chrome.tabs.create({ url, active: true });
}

/** 유튜브·팝업 패널에서 호출 — 별도 탭 없이 Google 로그인 팝업만 띄움 */
async function runGoogleOAuthInBackground() {
  if (!chrome.identity?.launchWebAuthFlow || !chrome.identity?.getRedirectURL) {
    await openOAuthBridgePage();
    return { ok: true, openedTab: true };
  }

  const base = await getResolvedApiBaseUrl();
  const redirectUri = chrome.identity.getRedirectURL();
  const startUrl = `${base}/api/v1/login/google?redirect_uri=${encodeURIComponent(redirectUri)}`;

  const responseUrl = await new Promise((resolve, reject) => {
    chrome.identity.launchWebAuthFlow({ url: startUrl, interactive: true }, (url) => {
      const last = chrome.runtime.lastError;
      if (last?.message) {
        reject(new Error(last.message));
        return;
      }
      if (!url || typeof url !== "string") {
        reject(new Error("로그인이 취소되었습니다."));
        return;
      }
      resolve(url);
    });
  });

  await persistOAuthResult(responseUrl);

  void chrome.action.setBadgeText({ text: "" });
  void chrome.action.setTitle({ title: "Bandi" });
  return { ok: true };
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "BANDI_PING") {
    sendResponse({ ok: true });
    return false;
  }
  if (message?.type === "BANDI_FETCH_AUTH_ME") {
    void (async () => {
      try {
        const token = String(message.token ?? "").trim();
        if (!token) {
          sendResponse({ ok: false, error: "토큰이 없습니다." });
          return;
        }
        const base = await getResolvedApiBaseUrl();
        const res = await fetch(`${base}/api/v1/auth/me`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) {
          sendResponse({ ok: false, error: `auth/me HTTP ${res.status}` });
          return;
        }
        const data = await res.json();
        const email = typeof data?.email === "string" ? data.email : null;
        const userId = data?.userId ?? data?.id ?? null;
        if (email || userId) {
          await chrome.storage.local.set({
            [BACKEND_USER_META_KEY]: {
              email: email || undefined,
              userId: userId != null ? String(userId) : undefined,
            },
          });
        }
        sendResponse({ ok: true, email });
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        sendResponse({ ok: false, error: msg });
      }
    })();
    return true;
  }
  if (message?.type === "BANDI_REGISTER_JOB_SCORES") {
    void (async () => {
      try {
        const K = C.STORAGE_KEYS;
        const local = await chrome.storage.local.get({ [K.activeJobId]: null });
        const jobId = message.jobId ?? local[K.activeJobId];
        if (jobId == null) {
          sendResponse({ ok: false, error: "jobId가 없습니다." });
          return;
        }
        const token = String(message.token ?? "").trim() || (await getBandiAccessToken());
        if (!token) {
          sendResponse({ ok: false, error: "로그인이 필요합니다." });
          return;
        }
        const result = await registerJobScoresForUser(jobId, token);
        sendResponse({ ok: true, ...result });
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        sendResponse({ ok: false, error: msg });
      }
    })();
    return true;
  }
  if (message?.type === "BANDI_OPEN_POPUP") {
    void (async () => {
      try {
        let windowId = sender.tab?.windowId;
        if (sender.tab?.id != null) {
          try {
            const tab = await chrome.tabs.get(sender.tab.id);
            windowId = tab.windowId;
          } catch {
            // sender.tab.windowId 사용
          }
        }
        if (typeof windowId === "number") {
          await chrome.action.openPopup({ windowId });
        } else {
          await chrome.action.openPopup();
        }
        sendResponse({ ok: true });
      } catch {
        try {
          await chrome.windows.create({
            url: chrome.runtime.getURL("popup.html"),
            type: "popup",
            width: 475,
            height: 700,
            focused: true,
          });
          sendResponse({ ok: true, fallback: "window" });
        } catch (error) {
          const msg = error instanceof Error ? error.message : String(error);
          sendResponse({ ok: false, error: msg });
        }
      }
    })();
    return true;
  }
  if (message?.type === "BANDI_OPEN_OAUTH") {
    void (async () => {
      try {
        const result = await runGoogleOAuthInBackground();
        sendResponse(result);
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        sendResponse({ ok: false, error: msg });
      }
    })();
    return true;
  }
  if (message?.type === "BANDI_SYNC_WEB_TOKEN") {
    void (async () => {
      try {
        const token = String(message.token ?? "").trim();
        if (token.length > 0) {
          await chrome.storage.local.set({ [BANDI_ACCESS_TOKEN_KEY]: token });
        }
        sendResponse({ ok: true });
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        sendResponse({ ok: false, error: msg });
      }
    })();
    return true;
  }
  if (message?.type === "BANDI_GET_ACCESS_TOKEN") {
    void (async () => {
      try {
        const token = await getBandiAccessToken();
        if (!token) {
          sendResponse({ ok: false, error: "로그인이 필요합니다." });
          return;
        }
        sendResponse({ ok: true, token });
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        sendResponse({ ok: false, error: msg });
      }
    })();
    return true;
  }
  if (message?.type === "BANDI_DOWNLOAD_JOB_PDF") {
    void (async () => {
      try {
        const K = C.STORAGE_KEYS;
        const local = await chrome.storage.local.get({
          [K.activeJobId]: null,
          [K.activeJobResultPdfUrl]: null,
        });
        const jobId = message.jobId ?? local[K.activeJobId];
        if (jobId == null) {
          sendResponse({ ok: false, error: "jobId가 없습니다." });
          return;
        }
        const storedResult = local[K.activeJobResultPdfUrl];
        const payload = {
          s3Url:
            message.s3Url ||
            (typeof storedResult === "string" && /^https?:\/\//i.test(storedResult)
              ? storedResult
              : undefined),
          resultPdfUrl: storedResult || `/api/v1/jobs/${jobId}/result.pdf`,
        };
        const token = String(message.token ?? "").trim() || (await getBandiAccessToken());
        const result = await downloadJobResults(jobId, payload, {
          force: Boolean(message.force),
          token,
        });
        sendResponse(result);
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        sendResponse({ ok: false, error: msg });
      }
    })();
    return true;
  }
  if (message?.type === "BANDI_CLEAR_ACTIVE_JOB") {
    void (async () => {
      try {
        await chrome.storage.local.remove(C.JOB_LOCAL_KEYS);
        stopJobPolling();
        sendResponse({ ok: true });
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        sendResponse({ ok: false, error: msg });
      }
    })();
    return true;
  }
  if (message?.type === "BANDI_CANCEL_JOB") {
    void (async () => {
      try {
        sendResponse(await cancelActiveJob());
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        sendResponse({ ok: false, error: msg });
      }
    })();
    return true;
  }
  if (message?.type === "BANDI_FETCH_JOB_STATUS" || message?.type === "BANDI_FORCE_POLL_JOB") {
    void (async () => {
      try {
        if (message?.type === "BANDI_FETCH_JOB_STATUS") {
          const jobId = message.jobId;
          if (jobId == null || String(jobId).length === 0) {
            sendResponse({ ok: false, error: "jobId가 없습니다." });
            return;
          }
          const K = C.STORAGE_KEYS;
          await chrome.storage.local.set({ [K.activeJobId]: jobId });
          startJobPolling();
        }
        const payload = await pollAndPersistActiveJob();
        sendResponse({ ok: true, payload });
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        sendResponse({ ok: false, error: msg });
      }
    })();
    return true;
  }
  if (message?.type === "BANDI_RESOLVE_INSTRUMENT_PREVIEW") {
    void (async () => {
      try {
        const apiBase = await getResolvedApiBaseUrl();
        const payload = await resolveInstrumentPreviewPayload(message.instrumentId);
        if (!payload?.ok || !payload.pdfUrl) {
          sendResponse(payload);
          return;
        }
        const pdfBytes = await fetchPdfBytesForPreview(payload.pdfUrl, payload.headers);
        sendResponse({
          ok: true,
          pdfBytes: Array.from(pdfBytes),
          jobId: payload.jobId,
          jobTitle: payload.jobTitle,
          source: payload.source,
          scoreId: payload.scoreId ?? null,
          viewerUrl: payload.viewerUrl ?? null,
          webBase: getResolvedWebBaseUrl(apiBase),
          outputKey: payload.outputKey ?? null,
          partType: payload.partType ?? null,
        });
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        sendResponse({ ok: false, error: msg });
      }
    })();
    return true;
  }
  if (message?.type === "BANDI_RESOLVE_TITLE_FOR_URL") {
    void (async () => {
      try {
        const panelUrl = C.normalizeJobUrl(String(message.url ?? "").trim());
        if (!C.extractYoutubeVideoId(panelUrl)) {
          sendResponse({ ok: false, error: "유효한 YouTube 영상 URL이 아닙니다." });
          return;
        }
        const tabId = await resolveTabIdForCreate(sender, message);
        const title = await resolveTitleForPanelUrl(panelUrl, tabId);
        sendResponse({ ok: true, title: title ?? null });
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        sendResponse({ ok: false, error: msg });
      }
    })();
    return true;
  }
  if (message?.type !== "BANDI_CREATE_JOB") {
    return false;
  }
  void (async () => {
    try {
      const tabId = await resolveTabIdForCreate(sender, message);
      const result = await runCreateJobFromUrl(
        message.url,
        {
          replace: Boolean(message.replace),
          title: message.title,
          usePanelUrl: true,
          tabId,
        },
        null,
      );
      sendResponse({ ok: true, jobId: result.jobId, title: result.title ?? null });
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      sendResponse({ ok: false, error: msg });
    }
  })();
  return true;
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  void (async () => {
    const tabId = tab?.id ?? null;
    const url = await readPanelJobUrlFromTab(tabId, tab?.url);
    if (!url) {
      notify("Bandi", "유튜브 영상 페이지에서만 사용할 수 있습니다.");
      return;
    }
    let title = null;
    try {
      title = await resolveTitleForPanelUrl(url, tabId);
    } catch {
      // ignore
    }
    await runCreateJobFromUrl(
      url,
      {
        usePanelUrl: true,
        title: title ?? undefined,
        tabId: tabId ?? undefined,
      },
      null,
    );
  })().catch((error) => {
    const msg = error instanceof Error ? error.message : String(error);
    notify("Bandi", msg);
  });
});

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "bandi-stem-audio") return;

  let ackResolve = null;

  async function sendStemAudio(jobId, outputKey, partType) {
    const token = await getBandiAccessToken();
    const base = await getResolvedApiBaseUrl();
    const params = new URLSearchParams();
    if (outputKey) params.set("outputKey", outputKey);
    if (partType) params.set("partType", partType);
    const stemUrl = buildApiUrl(base, `/api/v1/jobs/${jobId}/stem-audio?${params.toString()}`);
    console.log("[Bandi SW] stem-audio:", stemUrl, token ? "(with auth)" : "(no auth)");
    const fetchHeaders = token ? { Authorization: `Bearer ${token}` } : {};
    const res = await fetch(stemUrl, { headers: fetchHeaders });
    console.log("[Bandi SW] stem-audio status:", res.status);
    if (res.status === 404) { port.postMessage({ type: "error", unavailable: true }); return; }
    if (res.status === 401 || res.status === 403) { port.postMessage({ type: "error", error: "스템 오디오를 불러올 수 없습니다." }); return; }
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      console.error("[Bandi SW] stem-audio error:", body);
      port.postMessage({ type: "error", error: `HTTP ${res.status}` });
      return;
    }
    const buf = await res.arrayBuffer();
    const mimeType = res.headers.get("content-type") || "audio/mpeg";
    const CHUNK = 768 * 1024; // 768KB source → ~1MB base64 string per message
    const bytes = new Uint8Array(buf);
    for (let offset = 0; offset < bytes.length; offset += CHUNK) {
      const slice = bytes.subarray(offset, offset + CHUNK);
      // Convert to base64 string — Uint8Array structured-clone loses data in extension ports
      let binary = "";
      const BATCH = 8192;
      for (let i = 0; i < slice.length; i += BATCH) {
        binary += String.fromCharCode.apply(null, slice.subarray(i, i + BATCH));
      }
      port.postMessage({ type: "chunk", base64: btoa(binary) });
      await new Promise((r) => { ackResolve = r; });
    }
    port.postMessage({ type: "done", mimeType });
  }

  port.onMessage.addListener((msg) => {
    if (msg.type === "ack") {
      if (ackResolve) { const r = ackResolve; ackResolve = null; r(); }
      return;
    }
    if (!msg.jobId) { port.postMessage({ type: "error", error: "jobId가 없습니다." }); return; }
    void sendStemAudio(msg.jobId, msg.outputKey, msg.partType).catch((err) => {
      const errMsg = err instanceof Error ? err.message : String(err);
      console.error("[Bandi SW] stem-audio exception:", errMsg);
      try { port.postMessage({ type: "error", error: errMsg }); } catch {}
    });
  });

  port.onDisconnect.addListener(() => {
    if (ackResolve) { const r = ackResolve; ackResolve = null; r(); }
  });
});
