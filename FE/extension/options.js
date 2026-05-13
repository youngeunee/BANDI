const autoDownloadPdfInput = document.getElementById("autoDownloadPdf");
const autoUploadSheetInput = document.getElementById("autoUploadSheet");
const saveButton = document.getElementById("save");
const message = document.getElementById("message");

async function init() {
  const stored = await chrome.storage.sync.get({
    autoDownloadPdf: true,
    autoUploadSheet: false,
  });
  autoDownloadPdfInput.checked = Boolean(stored.autoDownloadPdf);
  autoUploadSheetInput.checked = Boolean(stored.autoUploadSheet);
}

saveButton.addEventListener("click", async () => {
  const autoDownloadPdf = Boolean(autoDownloadPdfInput.checked);
  const autoUploadSheet = Boolean(autoUploadSheetInput.checked);

  await chrome.storage.sync.set({ autoDownloadPdf, autoUploadSheet });
  message.textContent = "저장되었습니다.";
});

void init();
