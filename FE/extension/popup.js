const DEFAULT_API_BASE_URL = "https://bandi.io.kr";
const S = BandiExtensionSettings;
const SYNC_API_BASE_KEY = S.SYNC_KEYS.apiBaseUrl;

const statusMessage = document.getElementById("statusMessage");
const autoDownloadPdfToggle = document.getElementById("autoDownloadPdf");
const autoUploadSheetToggle = document.getElementById("autoUploadSheet");
const hubModeInputs = document.querySelectorAll('input[name="flagHubMode"]');
const accountStatus = document.getElementById("accountStatus");
const googleLoginButton = document.getElementById("googleLogin");
const googleLogoutButton = document.getElementById("googleLogout");

let apiBaseUrl = DEFAULT_API_BASE_URL;
let autoDownloadPdf = true;
let autoUploadSheet = false;
let flagHubMode = S.HUB_MODES.DUCK;
let bandiAccessToken = null;
let oauthPollTimer = null;

const BANDI_ACCESS_TOKEN_KEY = "bandiAccessToken";
const LEGACY_GOOGLE_TOKEN_KEY = "googleAccessToken";
const BACKEND_USER_META_KEY = "bandiBackendUserMeta";

function showStatus(text, isError = false) {
  if (!statusMessage) return;
  if (!text) {
    statusMessage.hidden = true;
    statusMessage.textContent = "";
    return;
  }
  statusMessage.hidden = false;
  statusMessage.textContent = text;
  statusMessage.style.color = isError ? "var(--danger)" : "var(--muted)";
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

async function getResolvedApiBaseUrl() {
  try {
    const stored = await chrome.storage.sync.get({ [SYNC_API_BASE_KEY]: "" });
    const raw = String(stored[SYNC_API_BASE_KEY] ?? "").trim();
    if (raw.length > 0 && /^https?:\/\//i.test(raw)) {
      return raw.replace(/\/$/, "");
    }
  } catch {
    // ignore
  }
  return DEFAULT_API_BASE_URL;
}

function buildApiUrl(path) {
  return `${apiBaseUrl}${path.startsWith("/") ? "" : "/"}${path}`;
}

function startBandiOAuthTab() {
  showStatus("Google 로그인 창을 여는 중입니다.");
  chrome.runtime.sendMessage({ type: "BANDI_OPEN_OAUTH" }, (res) => {
    const err = chrome.runtime.lastError;
    if (err || !res?.ok) {
      stopOAuthPoll();
      showStatus(err?.message || res?.error || "로그인에 실패했습니다.", true);
      return;
    }
    if (res.openedTab) {
      showStatus("로그인 탭에서 Google 계정을 선택해 주세요.");
      startOAuthPoll();
      return;
    }
    void applyAuthUiAfterLogin();
  });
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

async function clearBandiAccessToken() {
  bandiAccessToken = null;
  await chrome.storage.local.remove([
    BANDI_ACCESS_TOKEN_KEY,
    LEGACY_GOOGLE_TOKEN_KEY,
    BACKEND_USER_META_KEY,
  ]);
}

async function readStoredUserEmail() {
  try {
    const stored = await chrome.storage.local.get({ [BACKEND_USER_META_KEY]: null });
    const meta = stored[BACKEND_USER_META_KEY];
    if (meta && typeof meta === "object" && typeof meta.email === "string" && meta.email.length > 0) {
      return meta.email;
    }
  } catch {
    // ignore
  }
  return null;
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

async function refreshAuthState() {
  await loadBandiAccessToken();
  let email = null;
  if (bandiAccessToken) {
    email = await readStoredUserEmail();
    if (!email) {
      try {
        email = await fetchBandiAccountEmail(bandiAccessToken);
      } catch {
        // ignore
      }
    }
  }
  renderAccountStatus(email);
}

async function applyAuthUiAfterLogin() {
  await refreshAuthState();
  if (!bandiAccessToken) return;
  stopOAuthPoll();
  showStatus("로그인되었습니다.");
  window.setTimeout(() => showStatus(""), 1600);
}

function selectedHubMode() {
  for (const input of hubModeInputs) {
    if (input.checked) return S.normalizeHubMode(input.value);
  }
  return S.HUB_MODES.DUCK;
}

function renderHubModeInputs() {
  for (const input of hubModeInputs) {
    input.checked = input.value === flagHubMode;
  }
}

async function loadSettings() {
  const stored = await chrome.storage.sync.get(S.syncDefaults());
  autoDownloadPdf = Boolean(stored[S.SYNC_KEYS.autoDownloadPdf]);
  autoUploadSheet = Boolean(stored[S.SYNC_KEYS.autoUploadSheet]);
  flagHubMode = S.normalizeHubMode(stored[S.SYNC_KEYS.flagHubMode]);

  autoDownloadPdfToggle.checked = autoDownloadPdf;
  autoUploadSheetToggle.checked = autoUploadSheet;
  renderHubModeInputs();
  await refreshAuthState();
}

async function persistSettings(patch) {
  const next = {
    [S.SYNC_KEYS.autoDownloadPdf]:
      patch.autoDownloadPdf !== undefined ? Boolean(patch.autoDownloadPdf) : autoDownloadPdf,
    [S.SYNC_KEYS.autoUploadSheet]:
      patch.autoUploadSheet !== undefined ? Boolean(patch.autoUploadSheet) : autoUploadSheet,
    [S.SYNC_KEYS.flagHubMode]:
      patch.flagHubMode !== undefined ? S.normalizeHubMode(patch.flagHubMode) : flagHubMode,
  };

  if (next[S.SYNC_KEYS.autoUploadSheet] && !bandiAccessToken) {
    startBandiOAuthTab();
    autoUploadSheet = false;
    autoUploadSheetToggle.checked = false;
    next[S.SYNC_KEYS.autoUploadSheet] = false;
    await chrome.storage.sync.set(next);
    showStatus("로그인 후 자동 업로드를 다시 켜 주세요.");
    return;
  }

  autoDownloadPdf = next[S.SYNC_KEYS.autoDownloadPdf];
  autoUploadSheet = next[S.SYNC_KEYS.autoUploadSheet];
  flagHubMode = next[S.SYNC_KEYS.flagHubMode];

  await chrome.storage.sync.set(next);
  autoDownloadPdfToggle.checked = autoDownloadPdf;
  autoUploadSheetToggle.checked = autoUploadSheet;
  renderHubModeInputs();
}

async function init() {
  void chrome.action.setBadgeText({ text: "" });
  void chrome.action.setTitle({ title: "Bandi 설정" });
  apiBaseUrl = await getResolvedApiBaseUrl();
  await loadSettings();
}

autoDownloadPdfToggle.addEventListener("change", () => {
  void persistSettings({ autoDownloadPdf: autoDownloadPdfToggle.checked });
});

autoUploadSheetToggle.addEventListener("change", () => {
  void persistSettings({ autoUploadSheet: autoUploadSheetToggle.checked });
});

for (const input of hubModeInputs) {
  input.addEventListener("change", () => {
    if (!input.checked) return;
    void persistSettings({ flagHubMode: selectedHubMode() });
  });
}

googleLoginButton.addEventListener("click", () => {
  startBandiOAuthTab();
});

googleLogoutButton.addEventListener("click", async () => {
  await clearBandiAccessToken();
  renderAccountStatus();
  if (autoUploadSheet) {
    autoUploadSheet = false;
    autoUploadSheetToggle.checked = false;
    await chrome.storage.sync.set({ [S.SYNC_KEYS.autoUploadSheet]: false });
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
  if (areaName === "sync") {
    const keys = Object.values(S.SYNC_KEYS);
    if (keys.some((key) => changes[key])) {
      void loadSettings();
    }
  }
});

void init();
