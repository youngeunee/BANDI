/** 웹 FE의 `BASE_URL`과 별개입니다. 운영 기본값이며, 옵션에서 바꿀 수 있습니다. */
const DEFAULT_API_BASE_URL = "https://bandi.io.kr";
const POLL_INTERVAL_MS = 3000;
const SYNC_API_BASE_KEY = "apiBaseUrl";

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
const refreshStatusButton = document.getElementById("refreshStatus");
const downloadPdfButton = document.getElementById("downloadPdf");

let apiBaseUrl = DEFAULT_API_BASE_URL;
let currentJobId = null;
let currentResultPdfUrl = null;
let pollingTimer = null;
let isDownloading = false;
let autoDownloadPdf = true;
let autoUploadSheet = false;
let googleAccessToken = null;

const GOOGLE_TOKEN_STORAGE_KEY = "googleAccessToken";

const statusView = {
  PENDING: { label: "대기 중", progress: 18, text: "작업이 생성되었습니다." },
  DOWNLOADING: { label: "다운로드 중", progress: 42, text: "URL에서 오디오를 추출하고 있습니다." },
  PROCESSING: { label: "처리 중", progress: 72, text: "결과 PDF를 준비하고 있습니다." },
  DONE: { label: "완료", progress: 100, text: "PDF가 준비되었습니다. 다운로드를 시작합니다." },
  FAILED: { label: "실패", progress: 100, text: "작업에 실패했습니다." },
};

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

function stopPolling() {
  if (pollingTimer != null) {
    clearInterval(pollingTimer);
    pollingTimer = null;
  }
}

function setControlsDisabled(disabled) {
  submitJobButton.disabled = disabled;
  useCurrentTabButton.disabled = disabled;
  refreshStatusButton.disabled = disabled || currentJobId == null;
}

function renderJob(status, details = {}) {
  const view = statusView[status] || {
    label: status || "대기 중",
    progress: 8,
    text: "상태를 기다리는 중입니다.",
  };

  jobPanel.hidden = false;
  jobPanel.classList.toggle("isError", status === "FAILED");
  jobLabel.textContent = view.label;
  jobMeta.textContent = currentJobId == null ? "작업 -" : `작업 ${currentJobId}`;
  progressBar.style.width = `${view.progress}%`;
  statusText.textContent = details.message || view.text;
  downloadPdfButton.hidden = !currentResultPdfUrl;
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

async function loadSettings() {
  const stored = await chrome.storage.sync.get({
    autoDownloadPdf: true,
    autoUploadSheet: false,
  });
  autoDownloadPdf = Boolean(stored.autoDownloadPdf);
  autoUploadSheet = Boolean(stored.autoUploadSheet);

  autoDownloadPdfToggle.checked = autoDownloadPdf;
  autoUploadSheetToggle.checked = autoUploadSheet;
  await loadGoogleToken();
  renderAccountStatus();
}

async function loadGoogleToken() {
  const local = await chrome.storage.local.get({ [GOOGLE_TOKEN_STORAGE_KEY]: null });
  googleAccessToken =
    typeof local[GOOGLE_TOKEN_STORAGE_KEY] === "string" && local[GOOGLE_TOKEN_STORAGE_KEY].length > 0
      ? local[GOOGLE_TOKEN_STORAGE_KEY]
      : null;
}

async function saveGoogleToken(token) {
  googleAccessToken = token;
  await chrome.storage.local.set({ [GOOGLE_TOKEN_STORAGE_KEY]: token });
}

async function clearGoogleToken() {
  const token = googleAccessToken;
  googleAccessToken = null;
  await chrome.storage.local.remove([GOOGLE_TOKEN_STORAGE_KEY]);
  if (token) {
    try {
      await chrome.identity.removeCachedAuthToken({ token });
    } catch (_) {
      // ignore
    }
    try {
      await fetch(`https://accounts.google.com/o/oauth2/revoke?token=${encodeURIComponent(token)}`);
    } catch (_) {
      // ignore
    }
  }
}

async function fetchGoogleEmail(token) {
  const res = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) return null;
  const data = await res.json();
  return typeof data?.email === "string" ? data.email : null;
}

function renderAccountStatus(email) {
  if (googleAccessToken) {
    accountStatus.textContent = email ? `로그인됨: ${email}` : "로그인됨";
    googleLogoutButton.hidden = false;
    googleLoginButton.hidden = true;
  } else {
    accountStatus.textContent = "로그인 필요";
    googleLogoutButton.hidden = true;
    googleLoginButton.hidden = false;
  }
}

async function saveSettings(next) {
  const nextAutoDownloadPdf = Boolean(next.autoDownloadPdf);
  const nextAutoUploadSheet = Boolean(next.autoUploadSheet);

  // 업로드 토글을 켜려면 먼저 Google 로그인이 필요합니다.
  if (nextAutoUploadSheet && !googleAccessToken) {
    try {
      await ensureGoogleLogin(true);
    } catch (e) {
      autoUploadSheet = false;
      autoUploadSheetToggle.checked = false;
      await chrome.storage.sync.set({ autoUploadSheet: false });
      renderJob("FAILED", {
        message:
          e instanceof Error
            ? e.message
            : "Google 로그인에 실패했습니다. 다시 시도해 주세요.",
      });
      return;
    }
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

/**
 * `getAuthToken`은 실패 시 `chrome.runtime.lastError`에 사유가 들어갑니다.
 * Promise만 await 하면 빈 토큰 + 일반 메시지로 끝나는 경우가 있어 콜백으로 처리합니다.
 */
function getAuthTokenAsync(interactive) {
  return new Promise((resolve, reject) => {
    try {
      chrome.identity.getAuthToken({ interactive: Boolean(interactive) }, (token) => {
        const last = chrome.runtime.lastError;
        if (last?.message) {
          reject(new Error(last.message));
          return;
        }
        if (typeof token !== "string" || token.length === 0) {
          reject(
            new Error(
              "Google 토큰을 가져오지 못했습니다. (응답 없음 — manifest의 oauth2 client_id·확장 ID·동의 화면을 확인하세요.)",
            ),
          );
          return;
        }
        resolve(token);
      });
    } catch (e) {
      reject(e instanceof Error ? e : new Error(String(e)));
    }
  });
}

async function ensureGoogleLogin(interactive) {
  if (!chrome.identity?.getAuthToken) {
    throw new Error("chrome.identity를 사용할 수 없습니다. manifest에 identity 권한과 oauth2 설정이 필요합니다.");
  }
  const token = await getAuthTokenAsync(interactive);
  await saveGoogleToken(token);
  const email = await fetchGoogleEmail(token);
  renderAccountStatus(email);
  return token;
}

async function createJob(sourceUrl) {
  const response = await fetch(buildApiUrl("/api/v1/jobs"), {
    method: "POST",
    headers: {
      "content-type": "application/json",
    },
    body: JSON.stringify({ url: sourceUrl }),
  });

  return parseResponse(response);
}

async function fetchJobStatus(jobId) {
  const response = await fetch(buildApiUrl(`/api/v1/jobs/${jobId}`));
  return parseResponse(response);
}

function resolveResultPdfUrl(payload) {
  const path =
    payload?.resultPdfUrl || `/api/v1/jobs/${payload?.id ?? currentJobId}/result.pdf`;
  if (/^https?:\/\//.test(path)) return path;
  return buildApiUrl(path);
}

async function downloadResultPdf() {
  if (!currentResultPdfUrl || isDownloading) return;

  isDownloading = true;
  try {
    await chrome.downloads.download({
      url: currentResultPdfUrl,
      filename: `bandi-분석-결과-${currentJobId}.pdf`,
      saveAs: false,
    });
  } finally {
    isDownloading = false;
  }
}

async function handleStatusPayload(payload) {
  const status = payload?.status || "PENDING";
  const message = payload?.errorMessage || undefined;

  if (status === "DONE") {
    stopPolling();
    currentResultPdfUrl = resolveResultPdfUrl(payload);
    renderJob(status);
    await chrome.storage.local.remove(["activeJobId", "activeJobUrl"]);
    if (autoUploadSheet) {
      renderJob(status, { message: "자동 업로드는 로그인 후 사용 가능하며, 서버 API 연동이 필요합니다." });
    }
    if (autoDownloadPdf) {
      await downloadResultPdf();
    }
    return;
  }

  if (status === "FAILED") {
    stopPolling();
    renderJob(status, { message });
    await chrome.storage.local.remove(["activeJobId", "activeJobUrl"]);
    return;
  }

  renderJob(status);
}

async function pollOnce() {
  if (currentJobId == null) return;

  try {
    const payload = await fetchJobStatus(currentJobId);
    await handleStatusPayload(payload);
  } catch (error) {
    stopPolling();
    renderJob("FAILED", {
      message: error instanceof Error ? error.message : String(error),
    });
    await chrome.storage.local.remove(["activeJobId", "activeJobUrl"]);
  }
}

function startPolling() {
  stopPolling();
  pollingTimer = setInterval(() => {
    void pollOnce();
  }, POLL_INTERVAL_MS);
  void pollOnce();
}

async function submitJob() {
  const sourceUrl = sourceUrlInput.value.trim();
  if (!sourceUrl) {
    renderJob("FAILED", { message: "음악 URL을 입력해 주세요." });
    return;
  }

  setControlsDisabled(true);
  currentJobId = null;
  currentResultPdfUrl = null;
  renderJob("PENDING", { message: "작업을 생성하고 있습니다." });

  try {
    const payload = await createJob(sourceUrl);
    currentJobId = payload?.jobId ?? null;
    if (currentJobId == null) {
      throw new Error("작업 생성 응답에 jobId가 없습니다.");
    }
    await chrome.storage.local.set({
      activeJobId: currentJobId,
      activeJobUrl: sourceUrl,
    });
    renderJob("PENDING");
    startPolling();
  } catch (error) {
    stopPolling();
    renderJob("FAILED", {
      message: error instanceof Error ? error.message : String(error),
    });
  } finally {
    setControlsDisabled(false);
  }
}

function renderOAuthClientHint() {
  if (!oauthSetupWarn) {
    return;
  }
  try {
    const cid = chrome.runtime.getManifest()?.oauth2?.client_id ?? "";
    if (typeof cid === "string" && cid.includes("REPLACE_WITH")) {
      oauthSetupWarn.hidden = false;
      oauthSetupWarn.textContent =
        "Google 로그인: manifest.json의 oauth2 client_id를 GCP에서 발급한 Chrome 확장용 클라이언트 ID로 바꿔 주세요. (웹 로그인용 ID와는 다릅니다.)";
    } else {
      oauthSetupWarn.hidden = true;
    }
  } catch (_) {
    oauthSetupWarn.hidden = true;
  }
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

  const local = await chrome.storage.local.get({ activeJobId: null, activeJobUrl: null });
  if (local.activeJobId) {
    currentJobId = local.activeJobId;
    if (typeof local.activeJobUrl === "string" && local.activeJobUrl.length > 0) {
      sourceUrlInput.value = local.activeJobUrl;
    }
    jobPanel.hidden = false;
    renderJob("PENDING", { message: "작업 진행 중입니다." });
    startPolling();
  }
}

useCurrentTabButton.addEventListener("click", async () => {
  sourceUrlInput.value = await getActiveTabUrl();
});

submitJobButton.addEventListener("click", () => {
  void submitJob();
});

refreshStatusButton.addEventListener("click", () => {
  void pollOnce();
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
  void (async () => {
    try {
      await ensureGoogleLogin(true);
    } catch (e) {
      jobPanel.hidden = false;
      renderJob("FAILED", {
        message: e instanceof Error ? e.message : String(e),
      });
    }
  })();
});

googleLogoutButton.addEventListener("click", async () => {
  await clearGoogleToken();
  renderAccountStatus();
  if (autoUploadSheet) {
    autoUploadSheet = false;
    autoUploadSheetToggle.checked = false;
    await chrome.storage.sync.set({ autoUploadSheet: false });
  }
});

window.addEventListener("beforeunload", stopPolling);

void init();
