chrome.runtime.onInstalled.addListener(async () => {
  const stored = await chrome.storage.sync.get({ apiBaseUrl: null });
  if (!stored.apiBaseUrl) {
    await chrome.storage.sync.set({ apiBaseUrl: "http://localhost:8080" });
  }
});
