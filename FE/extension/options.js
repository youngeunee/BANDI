const S = BandiExtensionSettings;
const autoDownloadPdfInput = document.getElementById("autoDownloadPdf");
const autoUploadSheetInput = document.getElementById("autoUploadSheet");
const hubModeInputs = document.querySelectorAll('input[name="flagHubMode"]');
const apiBaseUrlInput = document.getElementById("apiBaseUrl");
const saveButton = document.getElementById("save");
const message = document.getElementById("message");

const SYNC_API_BASE_KEY = S.SYNC_KEYS.apiBaseUrl;

function isAllowedApiBaseUrl(raw) {
  try {
    const host = new URL(raw.trim()).hostname.toLowerCase();
    if (host === "bandi.io.kr" || host.endsWith(".bandi.io.kr")) {
      return true;
    }
    return host === "localhost" || host === "127.0.0.1";
  } catch {
    return false;
  }
}

function selectedHubMode() {
  for (const input of hubModeInputs) {
    if (input.checked) return S.normalizeHubMode(input.value);
  }
  return S.HUB_MODES.DUCK;
}

function renderHubModeInputs(mode) {
  for (const input of hubModeInputs) {
    input.checked = input.value === mode;
  }
}

async function init() {
  const stored = await chrome.storage.sync.get({
    ...S.syncDefaults(),
    [SYNC_API_BASE_KEY]: "",
  });
  autoDownloadPdfInput.checked = Boolean(stored[S.SYNC_KEYS.autoDownloadPdf]);
  autoUploadSheetInput.checked = Boolean(stored[S.SYNC_KEYS.autoUploadSheet]);
  renderHubModeInputs(S.normalizeHubMode(stored[S.SYNC_KEYS.flagHubMode]));
  apiBaseUrlInput.value =
    typeof stored[SYNC_API_BASE_KEY] === "string" ? stored[SYNC_API_BASE_KEY] : "";
}

saveButton.addEventListener("click", async () => {
  const autoDownloadPdf = Boolean(autoDownloadPdfInput.checked);
  const autoUploadSheet = Boolean(autoUploadSheetInput.checked);
  const flagHubMode = selectedHubMode();
  const apiRaw = apiBaseUrlInput.value.trim();

  if (apiRaw.length > 0 && !/^https?:\/\//i.test(apiRaw)) {
    message.style.color = "#b91c1c";
    message.textContent = "API 주소는 http:// 또는 https:// 로 시작해야 합니다.";
    return;
  }

  if (apiRaw.length > 0 && !isAllowedApiBaseUrl(apiRaw)) {
    message.style.color = "#b91c1c";
    message.textContent =
      "API 주소는 bandi.io.kr(하위 도메인 포함) 또는 localhost·127.0.0.1 만 사용할 수 있습니다.";
    return;
  }

  const normalized = apiRaw.replace(/\/$/, "");
  const payload = {
    [S.SYNC_KEYS.autoDownloadPdf]: autoDownloadPdf,
    [S.SYNC_KEYS.autoUploadSheet]: autoUploadSheet,
    [S.SYNC_KEYS.flagHubMode]: flagHubMode,
  };
  if (normalized.length > 0) {
    payload[SYNC_API_BASE_KEY] = normalized;
  } else {
    await chrome.storage.sync.remove(SYNC_API_BASE_KEY);
  }
  await chrome.storage.sync.set(payload);

  message.style.color = "#166534";
  message.textContent = "저장되었습니다. YouTube 탭을 새로고침하면 UI 설정이 반영됩니다.";
});

void init();
