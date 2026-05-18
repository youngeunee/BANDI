(() => {
  const canonicalUrl =
    document.querySelector('link[rel="canonical"]')?.href || location.href;
  const BANDI_ACCESS_TOKEN_KEY = "bandiAccessToken";

  function isBandiWebAppHost() {
    try {
      const host = location.hostname;
      return (
        host === "bandi.io.kr" ||
        host.endsWith(".bandi.io.kr") ||
        host === "localhost" ||
        host === "127.0.0.1"
      );
    } catch {
      return false;
    }
  }

  function syncWebTokenToExtension() {
    if (!isBandiWebAppHost()) return;
    try {
      const token = localStorage.getItem(BANDI_ACCESS_TOKEN_KEY)?.trim();
      if (!token) return;
      chrome.runtime.sendMessage({ type: "BANDI_SYNC_WEB_TOKEN", token });
    } catch {
      // 확장 컨텍스트가 아니거나 응답 없음
    }
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type !== "BANDI_GET_PAGE_URL") return;
    sendResponse({ url: canonicalUrl });
  });

  syncWebTokenToExtension();
  window.addEventListener("storage", (event) => {
    if (event.key === BANDI_ACCESS_TOKEN_KEY) {
      syncWebTokenToExtension();
    }
  });
})();
