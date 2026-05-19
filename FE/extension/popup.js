/** 웹 FE의 `BASE_URL`과 별개입니다. 운영 기본값이며, 옵션에서 바꿀 수 있습니다. */
const DEFAULT_API_BASE_URL = "https://bandi.io.kr";
const SYNC_API_BASE_KEY = "apiBaseUrl";
const C = BandiJobCoordinator;
const K = C.STORAGE_KEYS;

const sourceUrlInput = document.getElementById("sourceUrl");
const useCurrentTabButton = document.getElementById("useCurrentTab");
const submitJobButton = document.getElementById("submitJob");
const autoDownloadPdfToggle = document.getElementById("autoDownloadPdf");
const autoUploadSheetToggle = document.getElementById("autoUploadSheet");
const accountStatus = document.getElementById("accountStatus");
const googleLoginButton = document.getElementById("googleLogin");
const googleLogoutButton = document.getElementById("googleLogout");
const oauthSetupWarn = document.getElementById("oauthSetupWarn");
const jobPanel = document.getElementById("jobPanel");
const jobLabel = document.getElementById("jobLabel");
const jobMeta = document.getElementById("jobMeta");
const progressBar = document.getElementById("progressBar");
const statusText = document.getElementById("statusText");
const cancelJobButton = document.getElementById("cancelJob");
const refreshStatusButton = document.getElementById("refreshStatus");
const dismissJobButton = document.getElementById("dismissJob");
const downloadPdfButton = document.getElementById("downloadPdf");

let apiBaseUrl = DEFAULT_API_BASE_URL;
let currentJobId = null;
let currentJobTitle = null;
let currentResultPdfUrl = null;
let isDownloading = false;
let jobDoneHandledForId = null;
let autoDownloadPdf = true;
let autoUploadSheet = false;
/** Bandi 백엔드 JWT — 로그인 전용 탭(`oauth-bridge`)에서 저장 (설정 페이지 경유 없음) */
let bandiAccessToken = null;
let oauthPollTimer = null;
let submittingJob = false;
/** job 상태 폴링은 서비스 워커(bandi-service-worker.js)만 수행. UI는 storage.onChanged 로 갱신. */

const BANDI_ACCESS_TOKEN_KEY = "bandiAccessToken";
const LEGACY_GOOGLE_TOKEN_KEY = "googleAccessToken";
const BACKEND_USER_META_KEY = "bandiBackendUserMeta";
const JOB_PDF_DOWNLOADED_ID_KEY = "bandiJobPdfDownloadedId";
function startBandiOAuthTab() {
  showOAuthWaiting("Google 로그인 창을 여는 중입니다.");
  chrome.runtime.sendMessage({ type: "BANDI_OPEN_OAUTH" }, (res) => {
    const err = chrome.runtime.lastError;
    if (err || !res?.ok) {
      stopOAuthPoll();
      renderJob("FAILED", {
        message: err?.message || res?.error || "로그인에 실패했습니다.",
      });
      return;
    }
    if (res.openedTab) {
      showOAuthWaiting("로그인 탭에서 Google 계정을 선택해 주세요.");
      return;
    }
    void applyAuthUiAfterLogin().then(() => {
      if (currentJobId == null) {
        renderJob("DONE", { message: "로그인되었습니다." });
        window.setTimeout(() => {
          if (currentJobId == null) jobPanel.hidden = true;
        }, 1200);
      }
    });
  });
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

function buildApiUrl(path) {
  return `${apiBaseUrl}${path.startsWith("/") ? "" : "/"}${path}`;
}

function setControlsDisabled(disabled) {
  submitJobButton.disabled = disabled;
  useCurrentTabButton.disabled = disabled;
  refreshStatusButton.disabled = disabled || currentJobId == null;
  if (cancelJobButton) {
    cancelJobButton.disabled = disabled && submittingJob;
  }
}

function updateDismissJobButton(status) {
  if (!dismissJobButton) return;
  const normalized = C.normalizeStatus(status);
  dismissJobButton.hidden = !C.TERMINAL_STATUSES.includes(normalized);
}

function updateCancelJobButton(status, tracks) {
  if (!cancelJobButton) return;
  const normalized = C.normalizeStatus(status);
  cancelJobButton.hidden =
    currentJobId == null ||
    C.TERMINAL_STATUSES.includes(normalized) ||
    !C.isJobInProgress(normalized, tracks);
}

function renderJob(status, details = {}) {
  const view = C.getJobView(status, details);

  jobPanel.hidden = false;
  jobPanel.classList.toggle("isError", status === "FAILED");
  jobLabel.textContent = view.label;
  jobMeta.textContent =
    currentJobId == null ? "작업 -" : C.formatJobDisplayLabel(currentJobId, currentJobTitle);
  progressBar.style.width = `${view.progress}%`;
  statusText.textContent = view.text;
  downloadPdfButton.hidden = !currentResultPdfUrl;
  updateDismissJobButton(status);
  updateCancelJobButton(status, details.tracks);
}

async function clearActiveJobLocally() {
  await chrome.storage.local.remove(C.JOB_LOCAL_KEYS);
  currentJobId = null;
  currentJobTitle = null;
  currentResultPdfUrl = null;
  jobDoneHandledForId = null;
  jobPanel.hidden = true;
  setControlsDisabled(false);
  updateDismissJobButton("IDLE");
  updateCancelJobButton("IDLE");
}

async function cancelActiveJob() {
  if (cancelJobButton?.disabled && submittingJob) return;
  const stored = await chrome.storage.local.get({ [K.activeJobId]: null });
  const jobId = currentJobId ?? stored[K.activeJobId];
  if (jobId == null) return;

  cancelJobButton.disabled = true;
  const prevLabel = cancelJobButton.textContent;
  cancelJobButton.textContent = "중단 중…";
  try {
    const res = await new Promise((resolve) => {
      chrome.runtime.sendMessage({ type: "BANDI_CANCEL_JOB" }, (response) => {
        const err = chrome.runtime.lastError;
        if (err) {
          resolve({ ok: false, error: err.message });
          return;
        }
        resolve(response);
      });
    });
    if (!res?.ok) {
      renderJob("FAILED", {
        message: res?.error || "작업 중단에 실패했습니다.",
      });
      return;
    }
    currentJobId = jobId;
    await syncJobStateFromStorage();
  } finally {
    cancelJobButton.textContent = prevLabel;
    cancelJobButton.disabled = submittingJob;
  }
}

async function dismissActiveJob() {
  await new Promise((resolve) => {
    chrome.runtime.sendMessage({ type: "BANDI_CLEAR_ACTIVE_JOB" }, (res) => {
      const err = chrome.runtime.lastError;
      if (err || !res?.ok) {
        void clearActiveJobLocally().then(resolve);
        return;
      }
      resolve();
    });
  });
  await syncJobStateFromStorage();
}

function resolveStoredPdfUrl(storedPath) {
  if (!storedPath) return null;
  if (/^https?:\/\//.test(storedPath)) return storedPath;
  return buildApiUrl(storedPath);
}

async function syncJobStateFromStorage() {
  const local = await chrome.storage.local.get({
    [K.activeJobId]: null,
    [K.activeJobUrl]: null,
    [K.activeJobStatus]: null,
    [K.activeJobMessage]: null,
    [K.activeJobResultPdfUrl]: null,
    [K.activeJobStartedAt]: null,
    [K.activeJobTitle]: null,
    [K.activeJobTracks]: null,
    [K.activeJobPollTick]: null,
  });

  if (!local[K.activeJobId]) {
    if (submittingJob) {
      return;
    }
    currentJobId = null;
    currentJobTitle = null;
    currentResultPdfUrl = null;
    jobDoneHandledForId = null;
    jobPanel.hidden = true;
    setControlsDisabled(false);
    return;
  }

  currentJobId = local[K.activeJobId];
  currentJobTitle = local[K.activeJobTitle] || null;
  if (typeof local[K.activeJobUrl] === "string" && local[K.activeJobUrl].length > 0) {
    sourceUrlInput.value = local[K.activeJobUrl];
  }

  const status = local[K.activeJobStatus] || "PENDING";
  const tracks =
    local[K.activeJobTracks] && typeof local[K.activeJobTracks] === "object"
      ? local[K.activeJobTracks]
      : null;
  const message = local[K.activeJobMessage] || undefined;
  const elapsedSec =
    typeof local[K.activeJobStartedAt] === "number" && local[K.activeJobStartedAt] > 0
      ? Math.max(0, Math.floor((Date.now() - local[K.activeJobStartedAt]) / 1000))
      : undefined;
  const pollTick =
    typeof local[K.activeJobPollTick] === "number" ? local[K.activeJobPollTick] : undefined;
  jobPanel.hidden = false;
  renderJob(status, { message, elapsedSec, pollTick, tracks });

  if (status === "DONE") {
    const storedPath = local[K.activeJobResultPdfUrl];
    currentResultPdfUrl = resolveStoredPdfUrl(storedPath);
    downloadPdfButton.hidden = false;
    if (jobDoneHandledForId !== currentJobId) {
      jobDoneHandledForId = currentJobId;
      void handleJobDoneFromStorage(local);
    }
  } else {
    currentResultPdfUrl = null;
    downloadPdfButton.hidden = true;
  }

  setControlsDisabled(false);
}

async function handleJobDoneFromStorage(local) {
  const status = local[K.activeJobStatus];
  if (status !== "DONE" || currentJobId == null) return;

  renderJob("DONE");
  currentResultPdfUrl = resolveStoredPdfUrl(local[K.activeJobResultPdfUrl]);

  if (autoUploadSheet && !bandiAccessToken) {
    startBandiOAuthTab();
    autoUploadSheet = false;
    autoUploadSheetToggle.checked = false;
    await chrome.storage.sync.set({ autoUploadSheet: false });
    renderJob("DONE", {
      message: "자동 업로드는 로그인 후 다시 시도해 주세요.",
    });
    await chrome.storage.local.remove(C.JOB_LOCAL_KEYS);
    jobDoneHandledForId = null;
    currentJobId = null;
    return;
  }

  if (autoDownloadPdf) {
    try {
      await new Promise((resolve) => {
        chrome.runtime.sendMessage(
          {
            type: "BANDI_DOWNLOAD_JOB_PDF",
            jobId: currentJobId,
            force: false,
          },
          (res) => {
            const err = chrome.runtime.lastError;
            if (!err && res?.ok && !res?.skipped) {
              const count = typeof res.count === "number" ? res.count : 1;
              renderJob("DONE", {
                message: `결과 ${count}개 파일을 PC로 받는 중입니다.`,
              });
            } else if (!err && res?.error) {
              renderJob("DONE", { message: `자동 다운로드 실패: ${res.error}` });
            }
            resolve();
          },
        );
      });
    } catch {
      // ignore
    }
  }

  if (autoUploadSheet && bandiAccessToken) {
    try {
      await new Promise((resolve) => {
        chrome.runtime.sendMessage(
          {
            type: "BANDI_REGISTER_JOB_SCORES",
            jobId: currentJobId,
            token: bandiAccessToken,
          },
          (res) => {
            const err = chrome.runtime.lastError;
            if (err) {
              resolve();
              return;
            }
            if (res?.ok) {
              renderJob("DONE", { message: "내 계정에 악보가 저장되었습니다." });
            }
            resolve();
          },
        );
      });
    } catch {
      // ignore — 서비스 워커에서 이미 저장했을 수 있음
    }
  }

  jobDoneHandledForId = currentJobId;
}

async function parseResponse(response) {
  const text = await response.text();
  const payload = text ? JSON.parse(text) : null;

  if (!response.ok) {
    throw new Error(payload?.message || payload?.error || "요청에 실패했습니다.");
  }

  return payload;
}

async function getActiveTabUrl() {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  return tabs[0]?.url || "";
}

async function readTitleFromActiveYoutubeTab() {
  try {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    const tab = tabs[0];
    if (!tab?.id || !tab.url || !C.isAcceptableJobUrl(tab.url)) {
      return "";
    }
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => {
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
      },
    });
    return typeof result === "string" ? result : "";
  } catch {
    return "";
  }
}

async function readStoredUserEmail() {
  try {
    const stored = await chrome.storage.local.get({ [BACKEND_USER_META_KEY]: null });
    const meta = stored[BACKEND_USER_META_KEY];
    if (meta && typeof meta === "object" && typeof meta.email === "string" && meta.email.length > 0) {
      return meta.email;
    }
  } catch (_) {
    // ignore
  }
  return null;
}

async function refreshAuthState() {
  await loadBandiAccessToken();
  let email = null;
  if (bandiAccessToken) {
    email = await readStoredUserEmail();
    if (!email) {
      try {
        email = await fetchBandiAccountEmail(bandiAccessToken);
      } catch (_) {
        // ignore
      }
    }
  }
  renderAccountStatus(email);
}

async function loadSettings() {
  const stored = await chrome.storage.sync.get({
    autoDownloadPdf: true,
    autoUploadSheet: false,
  });
  autoDownloadPdf = Boolean(stored.autoDownloadPdf);
  autoUploadSheet = Boolean(stored.autoUploadSheet);

  autoDownloadPdfToggle.checked = autoDownloadPdf;
  autoUploadSheetToggle.checked = autoUploadSheet;
  await refreshAuthState();
}

async function loadBandiAccessToken() {
  const local = await chrome.storage.local.get({
    [BANDI_ACCESS_TOKEN_KEY]: null,
    [LEGACY_GOOGLE_TOKEN_KEY]: null,
  });
  const primary =
    typeof local[BANDI_ACCESS_TOKEN_KEY] === "string" && local[BANDI_ACCESS_TOKEN_KEY].length > 0
      ? local[BANDI_ACCESS_TOKEN_KEY]
      : null;
  const legacy =
    typeof local[LEGACY_GOOGLE_TOKEN_KEY] === "string" && local[LEGACY_GOOGLE_TOKEN_KEY].length > 0
      ? local[LEGACY_GOOGLE_TOKEN_KEY]
      : null;
  bandiAccessToken = primary || legacy;
}

async function saveBandiAccessToken(token) {
  bandiAccessToken = token;
  await chrome.storage.local.set({ [BANDI_ACCESS_TOKEN_KEY]: token });
  try {
    await chrome.storage.local.remove([LEGACY_GOOGLE_TOKEN_KEY]);
  } catch (_) {
    // ignore
  }
}

async function clearBandiAccessToken() {
  bandiAccessToken = null;
  await chrome.storage.local.remove([
    BANDI_ACCESS_TOKEN_KEY,
    LEGACY_GOOGLE_TOKEN_KEY,
    BACKEND_USER_META_KEY,
  ]);
}

async function fetchBandiAccountEmail(token) {
  const res = await fetch(buildApiUrl("/api/v1/auth/me"), {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) return null;
  const data = await res.json();
  return typeof data?.email === "string" ? data.email : null;
}

function renderAccountStatus(email) {
  if (bandiAccessToken) {
    accountStatus.textContent = email ? `로그인됨: ${email}` : "로그인됨";
    googleLogoutButton.hidden = false;
    googleLoginButton.hidden = true;
  } else {
    accountStatus.textContent = "로그인 필요";
    googleLogoutButton.hidden = true;
    googleLoginButton.hidden = false;
  }
}

function stopOAuthPoll() {
  if (oauthPollTimer != null) {
    clearInterval(oauthPollTimer);
    oauthPollTimer = null;
  }
}

function startOAuthPoll() {
  stopOAuthPoll();
  oauthPollTimer = setInterval(() => {
    void applyAuthUiAfterLogin();
  }, 600);
}

function showOAuthWaiting(message) {
  jobPanel.hidden = false;
  renderJob("PENDING", { message });
  startOAuthPoll();
}

async function applyAuthUiAfterLogin() {
  await refreshAuthState();
  if (!bandiAccessToken) return;
  stopOAuthPoll();
  await syncJobStateFromStorage();
}

async function saveSettings(next) {
  const nextAutoDownloadPdf = Boolean(next.autoDownloadPdf);
  const nextAutoUploadSheet = Boolean(next.autoUploadSheet);

  // 업로드 토글을 켜려면 먼저 Google 로그인이 필요합니다.
  if (nextAutoUploadSheet && !bandiAccessToken) {
    startBandiOAuthTab();
    autoUploadSheet = false;
    autoUploadSheetToggle.checked = false;
    await chrome.storage.sync.set({ autoUploadSheet: false });
    showOAuthWaiting("로그인 탭에서 마친 뒤 자동 업로드를 다시 켜 주세요.");
    return;
  }

  autoDownloadPdf = nextAutoDownloadPdf;
  autoUploadSheet = nextAutoUploadSheet;
  await chrome.storage.sync.set({
    autoDownloadPdf,
    autoUploadSheet,
  });
  autoDownloadPdfToggle.checked = autoDownloadPdf;
  autoUploadSheetToggle.checked = autoUploadSheet;
}

async function createResultDownloadUrl(jobId, token) {
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  const response = await fetch(buildApiUrl(`/api/v1/jobs/${jobId}/result-url`), {
    headers,
  });
  return parseResponse(response);
}

function inferResultFilename(jobId, hintUrl) {
  const hint = String(hintUrl || "").toLowerCase();
  if (hint.includes(".zip")) return `bandi-분석-결과-${jobId}.zip`;
  if (hint.includes(".musicxml") || hint.includes(".mxl")) {
    return `bandi-분석-결과-${jobId}.musicxml`;
  }
  return `bandi-분석-결과-${jobId}.pdf`;
}

function resolveResultPdfUrl(payload) {
  if (typeof payload?.s3Url === "string" && /^https?:\/\//i.test(payload.s3Url)) {
    return payload.s3Url;
  }
  const path =
    payload?.resultPdfUrl || `/api/v1/jobs/${payload?.id ?? currentJobId}/result.pdf`;
  if (/^https?:\/\//.test(path)) return path;
  return buildApiUrl(path);
}

async function resolveResultDownloadUrl(jobId, payload) {
  if (typeof payload?.s3Url === "string" && /^https?:\/\//i.test(payload.s3Url)) {
    return payload.s3Url;
  }
  try {
    const token = bandiAccessToken || undefined;
    const result = await createResultDownloadUrl(jobId, token);
    if (typeof result?.downloadUrl === "string" && result.downloadUrl.length > 0) {
      return result.downloadUrl;
    }
  } catch {
    // fallback
  }
  return resolveResultPdfUrl(payload);
}

async function downloadResultPdf() {
  if (!currentJobId || isDownloading) return;

  isDownloading = true;
  try {
    await new Promise((resolve) => {
      chrome.runtime.sendMessage(
        { type: "BANDI_DOWNLOAD_JOB_PDF", jobId: currentJobId, force: true },
        () => resolve(),
      );
    });
  } finally {
    isDownloading = false;
  }
}

async function submitJob() {
  const sourceUrl = C.normalizeJobUrl(sourceUrlInput.value.trim());
  sourceUrlInput.value = sourceUrl;
  if (!sourceUrl) {
    renderJob("FAILED", { message: "음악 URL을 입력해 주세요." });
    return;
  }
  if (!C.isAcceptableJobUrl(sourceUrl)) {
    renderJob("FAILED", {
      message:
        "유튜브 영상 주소(watch?v=… 또는 shorts)가 필요합니다. 홈·목록 페이지 URL은 사용할 수 없습니다.",
    });
    return;
  }

  submittingJob = true;
  setControlsDisabled(true);
  currentResultPdfUrl = null;
  jobDoneHandledForId = null;
  renderJob("PENDING", { message: "작업을 생성하고 있습니다." });

  const videoTitle = await readTitleFromActiveYoutubeTab();
  chrome.runtime.sendMessage(
    { type: "BANDI_CREATE_JOB", url: sourceUrl, title: videoTitle || undefined },
    (response) => {
    submittingJob = false;
    const err = chrome.runtime.lastError;
    if (err || !response?.ok) {
      renderJob("FAILED", {
        message: err?.message || response?.error || "요청에 실패했습니다.",
      });
      setControlsDisabled(false);
      return;
    }
    void syncJobStateFromStorage();
    },
  );
}

function renderOAuthClientHint() {
  if (!oauthSetupWarn) {
    return;
  }
  oauthSetupWarn.hidden = true;
}

async function init() {
  void chrome.action.setBadgeText({ text: "" });
  void chrome.action.setTitle({ title: "Bandi" });
  apiBaseUrl = await getResolvedApiBaseUrl();
  renderOAuthClientHint();
  await loadSettings();
  sourceUrlInput.value = await getActiveTabUrl();
  renderJob("PENDING", { message: "현재 URL을 전송할 준비가 되었습니다." });
  jobPanel.hidden = true;

  await syncJobStateFromStorage();
}

useCurrentTabButton.addEventListener("click", async () => {
  sourceUrlInput.value = C.normalizeJobUrl(await getActiveTabUrl());
});

submitJobButton.addEventListener("click", () => {
  void submitJob();
});

refreshStatusButton.addEventListener("click", () => {
  void (async () => {
    await refreshAuthState();
    stopOAuthPoll();
    const prev = refreshStatusButton.textContent;
    refreshStatusButton.disabled = true;
    refreshStatusButton.textContent = "확인 중…";
    try {
      await new Promise((resolve, reject) => {
        chrome.runtime.sendMessage({ type: "BANDI_FORCE_POLL_JOB" }, (res) => {
          const err = chrome.runtime.lastError;
          if (err) {
            reject(new Error(err.message));
            return;
          }
          if (res?.ok === false) {
            reject(new Error(res.error || "상태 조회에 실패했습니다."));
            return;
          }
          resolve();
        });
      });
      await syncJobStateFromStorage();
    } catch (error) {
      renderJob(currentJobId ? "FAILED" : "PENDING", {
        message: `새로고침 실패: ${error instanceof Error ? error.message : String(error)}`,
      });
    } finally {
      refreshStatusButton.textContent = prev;
      refreshStatusButton.disabled = currentJobId == null;
    }
  })();
});

cancelJobButton?.addEventListener("click", () => {
  void cancelActiveJob();
});

dismissJobButton.addEventListener("click", () => {
  void dismissActiveJob();
});

downloadPdfButton.addEventListener("click", () => {
  void downloadResultPdf();
});

autoDownloadPdfToggle.addEventListener("change", () => {
  void saveSettings({ autoDownloadPdf: autoDownloadPdfToggle.checked, autoUploadSheet });
});

autoUploadSheetToggle.addEventListener("change", () => {
  const next = autoUploadSheetToggle.checked;
  void saveSettings({ autoDownloadPdf, autoUploadSheet: next });
});

googleLoginButton.addEventListener("click", () => {
  startBandiOAuthTab();
});

googleLogoutButton.addEventListener("click", async () => {
  await clearBandiAccessToken();
  renderAccountStatus();
  if (autoUploadSheet) {
    autoUploadSheet = false;
    autoUploadSheetToggle.checked = false;
    await chrome.storage.sync.set({ autoUploadSheet: false });
  }
});

window.addEventListener("beforeunload", () => {
  stopOAuthPoll();
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (
    areaName === "local" &&
    (changes[BANDI_ACCESS_TOKEN_KEY] || changes[BACKEND_USER_META_KEY])
  ) {
    void applyAuthUiAfterLogin();
    return;
  }
  if (areaName === "sync" && (changes[SYNC_API_BASE_KEY] || changes.autoDownloadPdf || changes.autoUploadSheet)) {
    void (async () => {
      apiBaseUrl = await getResolvedApiBaseUrl();
      await loadSettings();
    })();
    return;
  }
  if (areaName === "local") {
    const jobChanged =
      changes[K.activeJobId] ||
      changes[K.activeJobTracks] ||
      changes[K.activeJobUrl] ||
      changes[K.activeJobStatus] ||
      changes[K.activeJobMessage] ||
      changes[K.activeJobCancelled] ||
      changes[K.activeJobResultPdfUrl] ||
      changes[K.activeJobPollTick] ||
      changes[K.activeJobTitle];
    if (jobChanged) {
      void syncJobStateFromStorage();
    }
  }
});

void init();
