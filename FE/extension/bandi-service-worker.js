/**
 * 알림(chrome.notifications) 미사용 — OS별 필수 필드 오류 방지.
 * 배지·툴팁만 사용합니다.
 * API 베이스는 chrome.storage.sync 의 apiBaseUrl (옵션 페이지) — 없으면 운영 기본값.
 */
const DEFAULT_API_BASE_URL = "https://bandi.io.kr";
const SYNC_API_BASE_KEY = "apiBaseUrl";

const YOUTUBE_DOCUMENT_PATTERNS = [
  "*://*.youtube.com/*",
  "*://youtube.com/*",
  "*://m.youtube.com/*",
  "*://music.youtube.com/*",
  "*://youtu.be/*",
];

chrome.runtime.onInstalled.addListener(async () => {
  await registerYoutubeContextMenu();
});

chrome.runtime.onStartup.addListener(() => {
  void registerYoutubeContextMenu();
});

async function registerYoutubeContextMenu() {
  await chrome.contextMenus.removeAll();
  chrome.contextMenus.create({
    id: "bandi-youtube-sheet",
    title: "Bandi로 악보만들기",
    contexts: ["page", "link"],
    documentUrlPatterns: YOUTUBE_DOCUMENT_PATTERNS,
  });
}

function buildApiUrl(base, path) {
  return `${base}${path.startsWith("/") ? "" : "/"}${path}`;
}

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

async function createJob(sourceUrl) {
  const base = await getResolvedApiBaseUrl();
  const response = await fetch(buildApiUrl(base, "/api/v1/jobs"), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ url: sourceUrl }),
  });
  const text = await response.text();
  const payload = text ? JSON.parse(text) : null;
  if (!response.ok) {
    throw new Error(payload?.message || payload?.error || "요청에 실패했습니다.");
  }
  return payload;
}

function notify(title, message) {
  const safeTitle = String(title ?? "Bandi").trim() || "Bandi";
  const safeMessage = String(message ?? "").trim() || "알림";
  const line = `${safeTitle}: ${safeMessage}`;
  console.info("[Bandi]", line);
  const tip = line.length > 110 ? `${line.slice(0, 107)}…` : line;
  const p1 = chrome.action.setBadgeText({ text: "!" });
  const p2 = chrome.action.setBadgeBackgroundColor({ color: "#0a84ff" });
  const p3 = chrome.action.setTitle({ title: tip });
  void Promise.all([p1, p2, p3]).catch(() => {});
}

function runCreateJobFromUrl(url) {
  const trimmed = (url || "").trim();
  if (!trimmed) {
    notify("Bandi", "가져올 수 있는 URL이 없습니다.");
    return;
  }
  void (async () => {
    try {
      const payload = await createJob(trimmed);
      const jobId = payload?.jobId ?? null;
      if (jobId) {
        await chrome.storage.local.set({ activeJobId: jobId, activeJobUrl: trimmed });
        notify("Bandi", `작업이 시작되었습니다. 확장 팝업에서 진행 상황을 확인할 수 있습니다. (${jobId})`);
      } else {
        notify("Bandi", "작업 응답에 jobId가 없습니다.");
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      notify("Bandi", message);
    }
  })();
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== "BANDI_CREATE_JOB") {
    return false;
  }
  try {
    runCreateJobFromUrl(message.url);
    sendResponse({ ok: true });
  } catch (_) {
    sendResponse({ ok: false });
  }
  return false;
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  const url = (info.linkUrl || tab?.url || "").trim();
  runCreateJobFromUrl(url);
});
