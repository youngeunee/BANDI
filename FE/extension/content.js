(() => {
  const canonicalUrl =
    document.querySelector('link[rel="canonical"]')?.href || location.href;

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type !== "BANDI_GET_PAGE_URL") return;
    sendResponse({ url: canonicalUrl });
  });
})();
