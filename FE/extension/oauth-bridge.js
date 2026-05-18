const DEFAULT_API_BASE_URL = "https://bandi.io.kr";
const SYNC_API_BASE_KEY = "apiBaseUrl";
const BANDI_ACCESS_TOKEN_KEY = "bandiAccessToken";
const LEGACY_GOOGLE_TOKEN_KEY = "googleAccessToken";
const BACKEND_USER_META_KEY = "bandiBackendUserMeta";

function parseOAuthCallbackUrl(responseUrl) {
  const u = new URL(responseUrl);
  let accessToken = u.searchParams.get("accessToken");
  let email = u.searchParams.get("email");
  let userId = u.searchParams.get("userId");
  if (!accessToken && u.hash) {
    const hash = new URLSearchParams(u.hash.replace(/^#/, ""));
    accessToken = hash.get("accessToken");
    email = email || hash.get("email");
    userId = userId || hash.get("userId");
  }
  return { accessToken, email, userId };
}

const statusEl = document.getElementById("status");
const hintEl = document.getElementById("hint");
const retryBtn = document.getElementById("retry");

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

async function run() {
  retryBtn.hidden = true;
  hintEl.textContent = "Google 로그인 창을 엽니다.";
  statusEl.className = "";
  statusEl.textContent = "";

  if (!chrome.identity?.launchWebAuthFlow || !chrome.identity?.getRedirectURL) {
    hintEl.textContent = "";
    statusEl.className = "err";
    statusEl.textContent = "chrome.identity API를 사용할 수 없습니다.";
    retryBtn.hidden = false;
    return;
  }

  const base = await getResolvedApiBaseUrl();
  const redirectUri = chrome.identity.getRedirectURL();
  const startUrl = `${base}/api/v1/login/google?redirect_uri=${encodeURIComponent(redirectUri)}`;

  try {
    const responseUrl = await new Promise((resolve, reject) => {
      try {
        chrome.identity.launchWebAuthFlow(
          { url: startUrl, interactive: true },
          (url) => {
            const last = chrome.runtime.lastError;
            if (last?.message) {
              reject(new Error(last.message));
              return;
            }
            if (!url || typeof url !== "string") {
              reject(new Error("로그인이 취소되었습니다."));
              return;
            }
            resolve(url);
          },
        );
      } catch (e) {
        reject(e instanceof Error ? e : new Error(String(e)));
      }
    });

    const { accessToken, email, userId } = parseOAuthCallbackUrl(responseUrl);
    if (!accessToken) {
      hintEl.textContent = "";
      statusEl.className = "err";
      statusEl.textContent =
        "응답에 accessToken이 없습니다. 서버 Google redirect_uri와 GCP 설정을 확인하세요.";
      retryBtn.hidden = false;
      return;
    }

    const payload = { [BANDI_ACCESS_TOKEN_KEY]: accessToken };
    if (email || userId) {
      payload[BACKEND_USER_META_KEY] = {
        email: email || undefined,
        userId: userId || undefined,
      };
    }
    await chrome.storage.local.set(payload);
    try {
      await chrome.storage.local.remove([LEGACY_GOOGLE_TOKEN_KEY]);
    } catch (_) {
      // ignore
    }

    hintEl.textContent = "";
    statusEl.className = "ok";
    statusEl.textContent =
      "완료되었습니다. 유튜브·팝업 패널에 로그인 상태가 자동 반영됩니다. 이 탭을 닫아도 됩니다.";
    setTimeout(() => {
      try {
        window.close();
      } catch (_) {
        // ignore
      }
    }, 1000);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    hintEl.textContent = "";
    statusEl.className = "err";
    statusEl.textContent = msg;
    retryBtn.hidden = false;
  }
}

retryBtn.addEventListener("click", () => void run());
void run();
