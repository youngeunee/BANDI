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
  PENDING: { label: "Queued", progress: 18, text: "Job was created." },
  DOWNLOADING: { label: "Downloading", progress: 42, text: "Extracting audio from the source URL." },
  PROCESSING: { label: "Processing", progress: 72, text: "Preparing the result PDF." },
  DONE: { label: "Done", progress: 100, text: "PDF is ready. Download starts automatically." },
  FAILED: { label: "Failed", progress: 100, text: "The job failed." },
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
    label: status || "Waiting",
    progress: 8,
    text: "Waiting for status.",
  };

  jobPanel.hidden = false;
  jobPanel.classList.toggle("isError", status === "FAILED");
  jobLabel.textContent = view.label;
  jobMeta.textContent = currentJobId == null ? "Job -" : `Job ${currentJobId}`;
  progressBar.style.width = `${view.progress}%`;
  statusText.textContent = details.message || view.text;
  downloadPdfButton.hidden = !currentResultPdfUrl;
}

async function parseResponse(response) {
  const text = await response.text();
  const payload = text ? JSON.parse(text) : null;

  if (!response.ok) {
    throw new Error(payload?.message || payload?.error || response.statusText);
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
      filename: `bandi-analysis-result-${currentJobId}.pdf`,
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
    renderJob("FAILED", { message: "Music URL is required." });
    return;
  }

  setControlsDisabled(true);
  currentJobId = null;
  currentResultPdfUrl = null;
  renderJob("PENDING", { message: "Creating job." });

  try {
    const payload = await createJob(sourceUrl);
    currentJobId = payload?.jobId ?? null;
    if (currentJobId == null) {
      throw new Error("Job creation response did not contain jobId.");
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
  renderJob("PENDING", { message: "Ready to send the current URL." });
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
