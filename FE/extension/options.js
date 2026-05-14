const autoDownloadPdfInput = document.getElementById("autoDownloadPdf");
const autoUploadSheetInput = document.getElementById("autoUploadSheet");
const apiBaseUrlInput = document.getElementById("apiBaseUrl");
const saveButton = document.getElementById("save");
const message = document.getElementById("message");

const SYNC_API_BASE_KEY = "apiBaseUrl";

async function init() {
  const stored = await chrome.storage.sync.get({
    autoDownloadPdf: true,
    autoUploadSheet: false,
    [SYNC_API_BASE_KEY]: "",
  });
  autoDownloadPdfInput.checked = Boolean(stored.autoDownloadPdf);
  autoUploadSheetInput.checked = Boolean(stored.autoUploadSheet);
  apiBaseUrlInput.value =
    typeof stored[SYNC_API_BASE_KEY] === "string" ? stored[SYNC_API_BASE_KEY] : "";
}

saveButton.addEventListener("click", async () => {
  const autoDownloadPdf = Boolean(autoDownloadPdfInput.checked);
  const autoUploadSheet = Boolean(autoUploadSheetInput.checked);
  const apiRaw = apiBaseUrlInput.value.trim();

  if (apiRaw.length > 0 && !/^https?:\/\//i.test(apiRaw)) {
    message.style.color = "#b91c1c";
    message.textContent = "API 주소는 http:// 또는 https:// 로 시작해야 합니다.";
    return;
  }

  const normalized = apiRaw.replace(/\/$/, "");
  const payload = { autoDownloadPdf, autoUploadSheet };
  if (normalized.length > 0) {
    payload[SYNC_API_BASE_KEY] = normalized;
  } else {
    await chrome.storage.sync.remove(SYNC_API_BASE_KEY);
  }
  await chrome.storage.sync.set(payload);

  message.style.color = "#166534";
  message.textContent = "저장되었습니다. 팝업을 다시 열면 API 주소가 반영됩니다.";
});

void init();
