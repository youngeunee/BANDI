const DEFAULT_API_BASE_URL = "http://localhost:8080";

const apiBaseUrlInput = document.getElementById("apiBaseUrl");
const saveButton = document.getElementById("save");
const message = document.getElementById("message");

function normalizeBaseUrl(value) {
  return (value || DEFAULT_API_BASE_URL).trim().replace(/\/+$/, "");
}

async function init() {
  const stored = await chrome.storage.sync.get({
    apiBaseUrl: DEFAULT_API_BASE_URL,
  });
  apiBaseUrlInput.value = normalizeBaseUrl(stored.apiBaseUrl);
}

saveButton.addEventListener("click", async () => {
  const apiBaseUrl = normalizeBaseUrl(apiBaseUrlInput.value);
  await chrome.storage.sync.set({ apiBaseUrl });
  apiBaseUrlInput.value = apiBaseUrl;
  message.textContent = "저장되었습니다.";
});

void init();
