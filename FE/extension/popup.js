const DEFAULT_API_BASE_URL = "http://localhost:8080";
const POLL_INTERVAL_MS = 3000;

const sourceUrlInput = document.getElementById("sourceUrl");
const useCurrentTabButton = document.getElementById("useCurrentTab");
const submitJobButton = document.getElementById("submitJob");
const openOptionsButton = document.getElementById("openOptions");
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

const statusView = {
  PENDING: { label: "대기 중", progress: 18, text: "작업이 생성되었습니다." },
  DOWNLOADING: { label: "다운로드 중", progress: 42, text: "URL에서 오디오를 추출하고 있습니다." },
  PROCESSING: { label: "처리 중", progress: 72, text: "결과 PDF를 준비하고 있습니다." },
  DONE: { label: "완료", progress: 100, text: "PDF가 준비되었습니다. 다운로드를 시작합니다." },
  FAILED: { label: "실패", progress: 100, text: "작업에 실패했습니다." },
};

function normalizeBaseUrl(value) {
  return (value || DEFAULT_API_BASE_URL).trim().replace(/\/+$/, "");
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
    apiBaseUrl: DEFAULT_API_BASE_URL,
  });
  apiBaseUrl = normalizeBaseUrl(stored.apiBaseUrl);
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
    await downloadResultPdf();
    return;
  }

  if (status === "FAILED") {
    stopPolling();
    renderJob(status, { message });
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

async function init() {
  await loadSettings();
  sourceUrlInput.value = await getActiveTabUrl();
  renderJob("PENDING", { message: "현재 URL을 전송할 준비가 되었습니다." });
  jobPanel.hidden = true;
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

openOptionsButton.addEventListener("click", () => {
  chrome.runtime.openOptionsPage();
});

window.addEventListener("beforeunload", stopPolling);

void init();
