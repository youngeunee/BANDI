/** 웹 FE의 `BASE_URL`과 별개입니다. 운영 기본값이며, 옵션에서 바꿀 수 있습니다. */
const DEFAULT_API_BASE_URL = "http://127.0.0.1:8080";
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
/** Bandi 백엔드 JWT — 로그인 전용 탭(`oauth-bridge`)에서 저장 (설정 페이지 경유 없음) */
let bandiAccessToken = null;

const BANDI_ACCESS_TOKEN_KEY = "bandiAccessToken";
const LEGACY_GOOGLE_TOKEN_KEY = "googleAccessToken";
const OAUTH_BRIDGE_FILE = "oauth-bridge.html";

function startBandiOAuthTab() {
  void chrome.tabs.create({ url: chrome.runtime.getURL(OAUTH_BRIDGE_FILE) });
}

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
  await loadBandiAccessToken();
  let email = null;
  if (bandiAccessToken) {
    email = await fetchBandiAccountEmail(bandiAccessToken);
  }
  renderAccountStatus(email);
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
  await chrome.storage.local.remove([BANDI_ACCESS_TOKEN_KEY, LEGACY_GOOGLE_TOKEN_KEY]);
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

async function saveSettings(next) {
  const nextAutoDownloadPdf = Boolean(next.autoDownloadPdf);
  const nextAutoUploadSheet = Boolean(next.autoUploadSheet);

  // 업로드 토글을 켜려면 먼저 Google 로그인이 필요합니다.
  if (nextAutoUploadSheet && !bandiAccessToken) {
    startBandiOAuthTab();
    autoUploadSheet = false;
    autoUploadSheetToggle.checked = false;
    await chrome.storage.sync.set({ autoUploadSheet: false });
    jobPanel.hidden = false;
    renderJob("FAILED", {
      message:
        "로그인 탭에서 마친 뒤, 이 팝업을 다시 연 다음 자동 업로드를 켜 주세요.",
    });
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

async function createResultDownloadUrl(jobId, token) {
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  const response = await fetch(buildApiUrl(`/api/v1/jobs/${jobId}/result-url`), {
    headers,
  });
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

    if (autoUploadSheet && !bandiAccessToken) {
      startBandiOAuthTab();
      autoUploadSheet = false;
      autoUploadSheetToggle.checked = false;
      await chrome.storage.sync.set({ autoUploadSheet: false });
      renderJob(status, { message: "Login is required before auto upload. Please log in and run the job again." });
      return;
    }

    if (autoUploadSheet || autoDownloadPdf) {
      const result = await createResultDownloadUrl(
        currentJobId,
        autoUploadSheet ? bandiAccessToken : null
      );
      currentResultPdfUrl = result?.downloadUrl || currentResultPdfUrl;
      renderJob(status);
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
  startBandiOAuthTab();
  jobPanel.hidden = false;
  renderJob("PENDING", {
    message: "로그인 탭에서 마친 뒤, 이 팝업을 닫았다가 다시 열면 반영됩니다.",
  });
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

window.addEventListener("beforeunload", stopPolling);

void init();
