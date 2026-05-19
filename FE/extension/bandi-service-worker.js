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
    const tracks = C.tracksFromJobPayload(payload);
    const prevSnapshot = await chrome.storage.local.get({
      [K.activeJobStatus]: null,
      [K.activeJobTitle]: null,
    });
    const prevStatus = C.normalizeStatus(prevSnapshot[K.activeJobStatus]);
    const nextTitle = mergeJobTitle(prevSnapshot[K.activeJobTitle], payload?.title);
    const outputs =
      payload?.outputs && typeof payload.outputs === "object" ? payload.outputs : null;
    await chrome.storage.local.set({
      [K.activeJobTracks]: tracks,
      [K.activeJobStatus]: status,
      [K.activeJobMessage]: payload?.errorMessage || null,
      [K.activeJobTitle]: nextTitle,
      [K.activeJobOutputs]: outputs,
      [K.activeJobResultPdfUrl]:
        status === "DONE"
          ? payload?.s3Url ||
            payload?.resultPdfUrl ||
            `/api/v1/jobs/${jobId}/result.pdf`
          : null,
      [K.activeJobPollTick]: Date.now(),
    });
    if (C.TERMINAL_STATUSES.includes(status)) {
      stopJobPolling();
      if (status === "DONE") {
        const downloadedMark = await chrome.storage.local.get({
          [JOB_PDF_DOWNLOADED_ID_KEY]: null,
        });
        const alreadyDownloaded =
          String(downloadedMark[JOB_PDF_DOWNLOADED_ID_KEY] ?? "") === String(jobId);
        if (prevStatus !== "DONE" || !alreadyDownloaded) {
          void handleJobCompleted(jobId, payload);
        }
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

chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
  if (info.url && isYoutubeUrl(info.url)) {
    chrome.tabs.sendMessage(tabId, { type: "BANDI_PAGE_URL_CHANGED", url: info.url }).catch(() => {});
  }
});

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

async function readResponsePayload(response) {
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}

async function createJob(sourceUrl, title) {
  const base = await getResolvedApiBaseUrl();
  const body = { url: sourceUrl };
  const trimmedTitle = String(title ?? "").trim();
  if (trimmedTitle) {
    body.title = trimmedTitle;
  }
  const response = await fetch(buildApiUrl(base, "/api/v1/jobs"), {
    method: "POST",
    headers: { "content-type": "application/json" },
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
    throw new Error("로그인이 필요합니다.");
  }

  const base = await getResolvedApiBaseUrl();
  const id = encodeURIComponent(String(jobId));
  const headers = authHeaders(accessToken);

  const libraryResponse = await fetch(buildApiUrl(base, `/api/v1/jobs/${id}/library`), {
    method: "POST",
    headers,
  });
  const libraryBody = await readResponsePayload(libraryResponse);
  if (libraryResponse.ok) {
    const savedCount =
      typeof libraryBody?.savedCount === "number"
        ? libraryBody.savedCount
        : typeof libraryBody?.saved_count === "number"
          ? libraryBody.saved_count
          : 0;
    if (savedCount > 1) {
      return { ok: true, mode: "multi", count: savedCount };
    }
    if (savedCount === 1) {
      return { ok: true, mode: "primary" };
    }
  }

  const multiResponse = await fetch(buildApiUrl(base, `/api/v1/jobs/${id}/results/result-urls`), {
    method: "GET",
    headers,
  });
  if (multiResponse.ok) {
    const multiBody = await readResponsePayload(multiResponse);
    if (Array.isArray(multiBody) && multiBody.length > 0) {
      return { ok: true, mode: "multi", count: multiBody.length };
    }
  }

  const singleResponse = await fetch(buildApiUrl(base, `/api/v1/jobs/${id}/result-url`), {
    method: "GET",
    headers,
  });
  const singleBody = await readResponsePayload(singleResponse);
  if (!singleResponse.ok) {
    const errMsg =
      libraryBody?.message ||
      libraryBody?.error ||
      singleBody?.message ||
      singleBody?.error ||
      "내 계정에 악보를 저장하지 못했습니다.";
    throw new Error(errMsg);
  }
  return { ok: true, mode: "primary" };
}

async function resolveInstrumentPreviewFile(jobId, instrumentId, token) {
  const outputKey = C.INSTRUMENT_OUTPUT_KEYS[instrumentId];
  if (!outputKey) {
    throw new Error("알 수 없는 악기입니다.");
  }
  const files = await fetchResultDownloadFiles(jobId, token);
  const xmlFallbackKey =
    typeof outputKey === "string" && outputKey.endsWith("_pdf")
      ? outputKey.replace(/_pdf$/, "_musicxml")
      : null;
  const file =
    files.find((item) => item?.name === outputKey) ||
    files.find((item) => String(item?.name ?? "").toLowerCase() === outputKey) ||
    (xmlFallbackKey
      ? files.find((item) => item?.name === xmlFallbackKey)
      : null);
  if (!file) {
    throw new Error("이 악기 결과 파일이 없습니다.");
  }
  const fileName =
    typeof file.fileName === "string" && file.fileName.length > 0
      ? file.fileName
      : outputKey;
  const isPdf = /\.pdf$/i.test(fileName);
  return {
    downloadUrl: file.downloadUrl,
    fileName,
    isPdf,
    outputKey,
  };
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
  return files.filter(
    (file) => typeof file?.downloadUrl === "string" && file.downloadUrl.length > 0,
  );
}

function resolveDownloadFilename(jobId, file) {
  if (typeof file?.fileName === "string" && file.fileName.length > 0) {
    return file.fileName;
  }
  const safeName = String(file?.name || "result").replace(/[^a-zA-Z0-9._-]+/g, "_");
  const nameLower = String(file?.name ?? "").toLowerCase();
  const urlLower = String(file?.downloadUrl ?? "").toLowerCase();
  if (nameLower.endsWith("_pdf") || urlLower.includes(".pdf")) {
    return `bandi-${jobId}-${safeName}.pdf`;
  }
  return `bandi-${jobId}-${safeName}.musicxml`;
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
    let files = await fetchResultDownloadFiles(jobId, token);
    if (files.length === 0 && typeof payload?.s3Url === "string" && /^https?:\/\//i.test(payload.s3Url)) {
      files = [
        {
          name: "result",
          downloadUrl: payload.s3Url,
          fileName: `bandi-${jobId}-result.musicxml`,
        },
      ];
    }
    if (files.length === 0) {
      throw new Error("다운로드할 결과 파일이 없습니다.");
    }

    const downloadIds = [];
    for (const file of files) {
      const filename = resolveDownloadFilename(jobId, file);
      const downloadId = await startChromeDownload(file.downloadUrl, filename);
      downloadIds.push(downloadId);
      pendingPdfDownloadJobs.set(downloadId, jobId);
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

async function handleJobCompleted(jobId, payload) {
  const token = await getBandiAccessToken();
  const settings = await chrome.storage.sync.get({
    autoDownloadPdf: true,
    autoUploadSheet: false,
  });
  const autoUploadSheet = Boolean(settings.autoUploadSheet);

  const downloadResult = await maybeAutoDownloadJobResult(jobId, payload, token);

  if (autoUploadSheet) {
    if (token) {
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
    } else {
      notify("Bandi", "내 계정 저장은 로그인 후 다시 시도해 주세요.");
    }
  }

  return downloadResult;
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

async function runCreateJobFromUrl(url, options = {}) {
  const trimmed = C.normalizeJobUrl((url || "").trim());
  if (!trimmed) {
    const err = new Error("가져올 수 있는 URL이 없습니다.");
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

  const payload = await createJob(trimmed, options.title);
  const jobId = payload?.jobId ?? null;
  if (jobId) {
    const K = C.STORAGE_KEYS;
    const initialTitle = mergeJobTitle(null, options.title);
    const base = await getResolvedApiBaseUrl();
    let apiHost = base;
    try {
      apiHost = new URL(base).host;
    } catch (_) {
      // keep base
    }
    const label = C.formatJobDisplayLabel(jobId, initialTitle);
    await chrome.storage.local.set({
      [K.activeJobId]: jobId,
      [K.activeJobUrl]: trimmed,
      [K.activeJobTitle]: initialTitle,
      [K.activeJobTracks]: C.buildInitialJobTracks(),
      [K.activeJobStatus]: "PENDING",
      [K.activeJobMessage]: null,
      [K.activeJobResultPdfUrl]: null,
      [K.activeJobStartedAt]: Date.now(),
      [K.activeJobCancelled]: null,
      [JOB_PDF_DOWNLOADED_ID_KEY]: null,
    });
    pollFailureCount = 0;
    pollFailureJobId = jobId;
    startJobPolling();
    notify("Bandi", `작업 시작 (${label}) · API ${apiHost}`);
    return { jobId };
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

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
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
            width: 380,
            height: 560,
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
  if (message?.type === "BANDI_GET_INSTRUMENT_PREVIEW") {
    void (async () => {
      try {
        const K = C.STORAGE_KEYS;
        const local = await chrome.storage.local.get({ [K.activeJobId]: null });
        const jobId = message.jobId ?? local[K.activeJobId];
        const instrumentId = String(message.instrumentId ?? "").trim();
        if (jobId == null) {
          sendResponse({ ok: false, error: "jobId가 없습니다." });
          return;
        }
        if (!instrumentId) {
          sendResponse({ ok: false, error: "instrumentId가 없습니다." });
          return;
        }
        const token = String(message.token ?? "").trim() || (await getBandiAccessToken());
        const preview = await resolveInstrumentPreviewFile(jobId, instrumentId, token);
        sendResponse({ ok: true, ...preview });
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
  if (message?.type !== "BANDI_CREATE_JOB") {
    return false;
  }
  void (async () => {
    try {
      const result = await runCreateJobFromUrl(message.url, {
        replace: Boolean(message.replace),
        title: message.title,
      });
      sendResponse({ ok: true, jobId: result.jobId });
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      sendResponse({ ok: false, error: msg });
    }
  })();
  return true;
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  const url = (info.linkUrl || tab?.url || "").trim();
  void runCreateJobFromUrl(url).catch((error) => {
    const msg = error instanceof Error ? error.message : String(error);
    notify("Bandi", msg);
  });
});
