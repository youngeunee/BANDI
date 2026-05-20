(() => {
  const BANDI_ACCESS_TOKEN_KEY = "bandiAccessToken";

  function readDomYoutubeVideoId() {
    try {
      const host = location.hostname.replace(/^www\./, "").toLowerCase();
      if (
        host !== "youtube.com" &&
        host !== "m.youtube.com" &&
        host !== "music.youtube.com" &&
        host !== "youtu.be"
      ) {
        return null;
      }
      const flexy = document.querySelector("ytd-watch-flexy");
      const flexyId = flexy?.getAttribute?.("video-id");
      if (flexyId) return flexyId;
      const shorts = document.querySelector("ytd-shorts[video-id], ytd-shorts");
      const shortsId = shorts?.getAttribute?.("video-id");
      if (shortsId) return shortsId;
    } catch {
      // ignore
    }
    return null;
  }

  function readCurrentPageUrl() {
    try {
      if (
        typeof BandiJobCoordinator !== "undefined" &&
        typeof BandiJobCoordinator.getPanelJobUrl === "function"
      ) {
        return BandiJobCoordinator.getPanelJobUrl();
      }
    } catch {
      // ignore
    }
    const domId = readDomYoutubeVideoId();
    if (domId) {
      return `https://www.youtube.com/watch?v=${domId}`;
    }
    try {
      const href = window.location.href.split("#")[0];
      if (href) {
        return href;
      }
    } catch {
      // ignore
    }
    return "";
  }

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
    if (message?.type === "BANDI_GET_PAGE_URL") {
      sendResponse({ url: readCurrentPageUrl() });
      return;
    }
    if (message?.type === "BANDI_GET_PAGE_TITLE") {
      const targetUrl = message.url || readCurrentPageUrl();
      let title = null;
      try {
        if (typeof BandiJobCoordinator !== "undefined") {
          BandiJobCoordinator.rememberYouTubePageTitle();
          title = BandiJobCoordinator.resolveYoutubeTitleForJobUrl(targetUrl) || null;
        }
      } catch {
        // ignore
      }
      sendResponse({ title });
      return;
    }
    if (message?.type === "BANDI_RESOLVE_PAGE_TITLE") {
      void (async () => {
        const targetUrl = message.url || readCurrentPageUrl();
        let title = null;
        try {
          if (
            typeof BandiJobCoordinator !== "undefined" &&
            BandiJobCoordinator.resolveYoutubeTitleForJobUrlAsync
          ) {
            const resolved = await BandiJobCoordinator.resolveYoutubeTitleForJobUrlAsync(targetUrl);
            title = resolved || null;
          } else if (typeof BandiJobCoordinator !== "undefined") {
            BandiJobCoordinator.rememberYouTubePageTitle();
            title = BandiJobCoordinator.resolveYoutubeTitleForJobUrl(targetUrl) || null;
          }
        } catch {
          // ignore
        }
        sendResponse({ title });
      })();
      return true;
    }
  });

  syncWebTokenToExtension();
  window.addEventListener("storage", (event) => {
    if (event.key === BANDI_ACCESS_TOKEN_KEY) {
      syncWebTokenToExtension();
    }
  });
})();
