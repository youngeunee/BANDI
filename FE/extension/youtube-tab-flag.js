/**
 * 유튜브 우측 하단 플래그 — 클릭 시 확장 팝업과 동일 UI
 * (서비스 워커가 유튜브 탭 로드 시 주입)
 */
(() => {
  const HOST_ID = "bandi-youtube-flag-host";
  const DEAD_BTN_ID = "bandi-youtube-flag-dead";
  const OAUTH_BRIDGE_FILE = "oauth-bridge.html";

  function showDeadContextButton() {
    if (document.getElementById(DEAD_BTN_ID)) return;
    const btn = document.createElement("button");
    btn.id = DEAD_BTN_ID;
    btn.type = "button";
    btn.textContent = "Bandi — 페이지 새로고침";
    btn.style.cssText =
      "position:fixed;right:0;bottom:88px;z-index:2147483647;padding:10px 14px;" +
      "border:1px solid #e5e7eb;border-radius:12px;background:#fff;font:600 13px system-ui;cursor:pointer;" +
      "box-shadow:-4px 6px 20px rgba(0,0,0,.15);";
    btn.addEventListener("click", () => location.reload());
    (document.body || document.documentElement).appendChild(btn);
  }

  try {
    void chrome.runtime.getURL("ping.txt");
  } catch {
    showDeadContextButton();
    return;
  }

  if (document.getElementById(HOST_ID)) return;

  window.addEventListener("unhandledrejection", (event) => {
    const msg = String(event.reason?.message ?? event.reason ?? "");
    if (msg.includes("invalidated") || msg.includes("Extension context")) {
      event.preventDefault();
      showDeadContextButton();
      showReloadNotice?.(true);
    }
  });

  function extUrl(path) {
    try {
      return chrome.runtime.getURL(path);
    } catch {
      return "";
    }
  }

  const LOGO_URL = extUrl("bandi-logo.png");
  const ICON_URL = extUrl("icons/icon48.png");
  const POPUP_CSS_URL = extUrl("popup.css");
  const OVERRIDES_CSS_URL = extUrl("youtube-flag-overrides.css");

  const DEFAULT_API_BASE_URL = "https://bandi.io.kr";
  const SYNC_API_BASE_KEY = "apiBaseUrl";
  const POLL_INTERVAL_MS = 3000;
  const BANDI_ACCESS_TOKEN_KEY = "bandiAccessToken";
  const LEGACY_GOOGLE_TOKEN_KEY = "googleAccessToken";

  /** fetch 실패 시 최소 표시용 */
  const FALLBACK_CSS = `
    :host { color-scheme: dark; }
    .shell { display:flex; flex-direction:column; gap:14px; padding:18px; border-radius:18px;
      background:#111114; color:#f7f7f8; box-sizing:border-box; }
    .panel { border-radius:8px; background:#1b1b20; padding:14px; box-sizing:border-box; }
    .field { display:flex; flex-direction:column; gap:8px; }
    .field span { font-size:12px; color:#d8dae2; font-weight:650; }
    textarea { width:100%; min-height:82px; border:1px solid #343640; border-radius:8px;
      background:#15161a; color:#f7f7f8; padding:10px; font:inherit; font-size:13px; box-sizing:border-box; }
    .actions { display:flex; gap:10px; margin-top:12px; }
    button { border:0; border-radius:8px; font:inherit; cursor:pointer; }
    .secondary { flex:1; height:36px; background:#202127; color:#f7f7f8; font-weight:750; }
    .primary { width:104px; height:36px; background:#f3f4f6; color:#17171b; font-weight:750; }
    .settingsPanel { display:flex; flex-direction:column; gap:12px; }
    .toggleRow { display:flex; align-items:center; justify-content:space-between; gap:14px; }
    .toggleText { display:flex; flex-direction:column; gap:2px; }
    .toggleText strong { font-size:12px; color:#d8dae2; }
    .toggleText small { font-size:11px; color:#a6a8b2; }
    .brandLogo { width:100px; }
  `;

  const INSTRUMENTS = [
    {
      id: "guitar1",
      label: "기타 1",
      short: "G1",
      accent: "#ea580c",
      bg: "rgba(234, 88, 12, 0.2)",
      bgHover: "rgba(234, 88, 12, 0.28)",
      icon: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v14M9 7l6-2M8 18h8M10 18l-1 3M14 18l1 3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>`,
    },
    {
      id: "guitar2",
      label: "기타 2",
      short: "G2",
      accent: "#ca8a04",
      bg: "rgba(202, 138, 4, 0.2)",
      bgHover: "rgba(202, 138, 4, 0.28)",
      icon: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 3v15M8 6l5-1.5M7 18h8M9 18l-.8 3M15 18l.8 3M6 10h12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>`,
    },
    {
      id: "drums",
      label: "드럼",
      short: "DR",
      accent: "#dc2626",
      bg: "rgba(220, 38, 38, 0.18)",
      bgHover: "rgba(220, 38, 38, 0.26)",
      icon: `<svg viewBox="0 0 24 24" aria-hidden="true"><ellipse cx="12" cy="8" rx="7" ry="3" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M5 8v8c0 1.7 3.1 3 7 3s7-1.3 7-3V8M8 12h8M12 8v11" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>`,
    },
    {
      id: "bass",
      label: "베이스",
      short: "BS",
      accent: "#6366f1",
      bg: "rgba(99, 102, 241, 0.2)",
      bgHover: "rgba(99, 102, 241, 0.28)",
      icon: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 3v16M10 6h6M9 19h8M11 19v2M13 19v2M7 9h10" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>`,
    },
    {
      id: "piano",
      label: "피아노",
      short: "PI",
      accent: "#0891b2",
      bg: "rgba(8, 145, 178, 0.2)",
      bgHover: "rgba(8, 145, 178, 0.28)",
      icon: `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="8" width="16" height="10" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M8 8v10M11 8v10M14 8v10M17 8v10M7 8h2M10 8h2M13 8h2M16 8h2" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>`,
    },
  ];

  const statusView = {
    IDLE: { label: "대기", progress: 0, text: "아직 작업이 없습니다." },
    PENDING: { label: "대기 중", progress: 18, text: "작업이 생성되었습니다." },
    DOWNLOADING: { label: "다운로드 중", progress: 42, text: "URL에서 오디오를 추출하고 있습니다." },
    PROCESSING: { label: "처리 중", progress: 72, text: "악보를 생성하고 있습니다." },
    DONE: { label: "완료", progress: 100, text: "악보가 준비되었습니다." },
    FAILED: { label: "실패", progress: 100, text: "작업에 실패했습니다." },
  };

  /** API에 트랙별 status가 오기 전까지 PROCESSING 시 시각적 차이용 */
  const TRACK_PROGRESS_OFFSET = {
    guitar1: 0,
    guitar2: 6,
    drums: 12,
    bass: 18,
    piano: 24,
  };

  let hostEl = null;
  let flagRoot = null;
  let flagDock = null;
  let mainTabBtn = null;
  let mainPanelWrap = null;
  let instrumentPanelWrap = null;
  let instrumentTitleEl = null;
  let instrumentMetaEl = null;
  let instrumentProgressBar = null;
  let instrumentStatusText = null;
  let instrumentTabEls = {};
  let activeTabId = null;
  let trackStates = {};
  let reloadNoticeEl = null;
  let sourceUrlInput = null;
  let useCurrentTabBtn = null;
  let submitJobBtn = null;
  let autoDownloadPdfToggle = null;
  let autoUploadSheetToggle = null;
  let accountStatusEl = null;
  let googleLoginBtn = null;
  let googleLogoutBtn = null;
  let jobPanel = null;
  let jobLabel = null;
  let jobMeta = null;
  let progressBar = null;
  let statusText = null;
  let refreshStatusBtn = null;
  let panelOpen = false;
  let submitting = false;
  let currentJobId = null;
  let currentJobStatus = null;
  let generationUiActive = false;
  let pollingTimer = null;

  const IN_PROGRESS_STATUSES = ["PENDING", "DOWNLOADING", "PROCESSING"];
  let apiBaseUrl = DEFAULT_API_BASE_URL;
  let autoDownloadPdf = true;
  let autoUploadSheet = false;
  let bandiAccessToken = null;
  let lastHref = "";

  function isExtensionAlive() {
    try {
      void chrome.runtime.getURL("ping.txt");
      return true;
    } catch {
      return false;
    }
  }

  function pingExtension(callback) {
    if (!isExtensionAlive()) {
      callback(false);
      return;
    }
    try {
      chrome.runtime.sendMessage({ type: "BANDI_PING" }, (res) => {
        const err = chrome.runtime.lastError;
        if (err?.message?.includes("invalidated") || err?.message?.includes("Extension context")) {
          callback(false);
          return;
        }
        callback(Boolean(res?.ok));
      });
    } catch {
      callback(false);
    }
  }

  function getWatchUrl() {
    try {
      const top = window.top;
      if (top && top !== window && top.location?.href) {
        const h = top.location.href;
        if (h && (h.includes("youtube.com") || h.includes("youtu.be"))) {
          return h.split("#")[0];
        }
      }
    } catch (_) {
      /* cross-origin */
    }
    const c = document.querySelector('link[rel="canonical"]')?.href?.trim();
    if (c) return c;
    return location.href.split("#")[0];
  }

  function showReloadNotice(visible) {
    if (reloadNoticeEl) reloadNoticeEl.hidden = !visible;
  }

  async function storageSyncGet(defaults) {
    if (!isExtensionAlive()) return defaults;
    try {
      return await chrome.storage.sync.get(defaults);
    } catch {
      return defaults;
    }
  }

  async function storageLocalGet(defaults) {
    if (!isExtensionAlive()) return defaults;
    try {
      return await chrome.storage.local.get(defaults);
    } catch {
      return defaults;
    }
  }

  function safeRefreshPanelState() {
    void refreshPanelState().catch(() => {
      showReloadNotice(true);
    });
  }

  async function storageSyncSet(values) {
    if (!isExtensionAlive()) return;
    try {
      await chrome.storage.sync.set(values);
    } catch {
      // ignore
    }
  }

  async function storageLocalRemove(keys) {
    if (!isExtensionAlive()) return;
    try {
      await chrome.storage.local.remove(keys);
    } catch {
      // ignore
    }
  }

  function startBandiOAuthTab() {
    if (!isExtensionAlive()) {
      showReloadNotice(true);
      return;
    }
    void chrome.tabs.create({ url: chrome.runtime.getURL(OAUTH_BRIDGE_FILE) });
  }

  async function getResolvedApiBaseUrl() {
    const stored = await storageSyncGet({ [SYNC_API_BASE_KEY]: "" });
    const raw = String(stored[SYNC_API_BASE_KEY] ?? "").trim();
    if (raw.length > 0 && /^https?:\/\//i.test(raw)) {
      return raw.replace(/\/$/, "");
    }
    return DEFAULT_API_BASE_URL;
  }

  function buildApiUrl(path) {
    return `${apiBaseUrl}${path.startsWith("/") ? "" : "/"}${path}`;
  }

  function isGeneratingSheet() {
    return generationUiActive;
  }

  function updateInstrumentTabsVisibility() {
    const show = isGeneratingSheet();
    if (flagDock) {
      flagDock.classList.toggle("flagDock--generating", show);
    }
    for (const inst of INSTRUMENTS) {
      const el = instrumentTabEls[inst.id];
      if (!el?.btn) continue;
      el.btn.hidden = !show;
      el.btn.tabIndex = show ? 0 : -1;
      el.btn.setAttribute("aria-hidden", show ? "false" : "true");
    }
    if (!show && panelOpen && activeTabId && activeTabId !== "main") {
      closePanel();
    }
  }

  function initTrackStatesIdle() {
    trackStates = {};
    currentJobStatus = null;
    for (const inst of INSTRUMENTS) {
      trackStates[inst.id] = { status: "IDLE" };
    }
    renderAllInstrumentTabs();
    updateInstrumentTabsVisibility();
  }

  function finishSheetGeneration() {
    generationUiActive = false;
    currentJobId = null;
    currentJobStatus = null;
    initTrackStatesIdle();
  }

  function getTrackView(instId, status) {
    const view = statusView[status] || statusView.PENDING;
    let progress = view.progress;
    if (status === "PROCESSING" && TRACK_PROGRESS_OFFSET[instId] != null) {
      progress = Math.min(96, view.progress + TRACK_PROGRESS_OFFSET[instId]);
    }
    return { ...view, progress };
  }

  function renderInstrumentTab(inst) {
    const el = instrumentTabEls[inst.id];
    if (!el) return;
    const state = trackStates[inst.id] || { status: "IDLE" };
    const view = getTrackView(inst.id, state.status);
    el.btn.dataset.status = state.status;
    el.trackBar.style.width = `${view.progress}%`;
    el.btn.classList.toggle("flagTab--active", panelOpen && activeTabId === inst.id);
    el.btn.setAttribute("aria-expanded", panelOpen && activeTabId === inst.id ? "true" : "false");
    if (panelOpen && activeTabId === inst.id) {
      el.btn.style.background = inst.bgHover;
    } else {
      el.btn.style.background = inst.bg;
    }
  }

  function renderAllInstrumentTabs() {
    for (const inst of INSTRUMENTS) {
      renderInstrumentTab(inst);
    }
    if (mainTabBtn) {
      mainTabBtn.classList.toggle("flagTab--active", panelOpen && activeTabId === "main");
      mainTabBtn.setAttribute("aria-expanded", panelOpen && activeTabId === "main" ? "true" : "false");
    }
    updateInstrumentTabsVisibility();
  }

  function renderInstrumentPanel(instId) {
    const inst = INSTRUMENTS.find((i) => i.id === instId);
    if (!inst || !instrumentTitleEl) return;
    const state = trackStates[instId] || { status: "IDLE" };
    const view = getTrackView(instId, state.status);
    instrumentTitleEl.innerHTML = "";
    const dot = document.createElement("span");
    dot.className = "instrumentTitleAccent";
    dot.style.background = inst.accent;
    instrumentTitleEl.append(dot, document.createTextNode(inst.label));
    instrumentMetaEl.textContent =
      currentJobId != null ? `작업 ${currentJobId}` : "작업 없음";
    instrumentProgressBar.style.width = `${view.progress}%`;
    instrumentStatusText.textContent = state.errorMessage || view.text;
    if (instrumentPanelWrap) {
      instrumentPanelWrap.classList.toggle("isError", state.status === "FAILED");
    }
  }

  function applyPanelUi() {
    if (!hostEl || !flagRoot) return;
    hostEl.dataset.expanded = panelOpen ? "1" : "0";
    flagRoot.classList.toggle("is-expanded", panelOpen);

    if (mainPanelWrap) {
      mainPanelWrap.classList.toggle(
        "flagPanel--visible",
        panelOpen && activeTabId === "main",
      );
    }
    if (instrumentPanelWrap) {
      instrumentPanelWrap.classList.toggle(
        "flagPanel--visible",
        panelOpen && activeTabId !== "main" && activeTabId != null,
      );
    }
    renderAllInstrumentTabs();
    if (activeTabId && activeTabId !== "main") {
      renderInstrumentPanel(activeTabId);
    }
  }

  function openTab(tabId) {
    if (panelOpen && activeTabId === tabId) {
      panelOpen = false;
      activeTabId = null;
      applyPanelUi();
      return;
    }
    activeTabId = tabId;
    panelOpen = true;
    applyPanelUi();
    if (tabId === "main") {
      if (sourceUrlInput) sourceUrlInput.value = getWatchUrl();
      pingExtension((alive) => {
        if (!alive) {
          showReloadNotice(true);
          return;
        }
        safeRefreshPanelState();
      });
    } else {
      renderInstrumentPanel(tabId);
    }
  }

  function closePanel() {
    panelOpen = false;
    activeTabId = null;
    applyPanelUi();
  }

  function stopPolling() {
    if (pollingTimer != null) {
      clearInterval(pollingTimer);
      pollingTimer = null;
    }
  }

  function renderJob(status, details = {}) {
    if (!jobPanel) return;
    const view = statusView[status] || {
      label: status || "대기 중",
      progress: 8,
      text: "상태를 기다리는 중입니다.",
    };
    jobPanel.hidden = false;
    jobPanel.classList.toggle("isError", status === "FAILED");
    jobLabel.textContent = view.label;
    jobMeta.textContent = currentJobId == null ? "작업 -" : `작업 ${currentJobId}`;
    progressBar.style.width = `${view.progress}%`;
    statusText.textContent = details.message || view.text;
  }

  async function parseResponse(response) {
    const text = await response.text();
    const payload = text ? JSON.parse(text) : null;
    if (!response.ok) {
      throw new Error(payload?.message || payload?.error || "요청에 실패했습니다.");
    }
    return payload;
  }

  async function fetchJobStatus(jobId) {
    const response = await fetch(buildApiUrl(`/api/v1/jobs/${jobId}`));
    return parseResponse(response);
  }

  function applyTrackStatusesFromPayload(payload) {
    const overall = payload?.status || "PENDING";
    const message = payload?.errorMessage || undefined;
    const apiTracks =
      payload?.tracks ||
      payload?.instrumentTracks ||
      payload?.stemStatuses ||
      null;

    for (const inst of INSTRUMENTS) {
      const fromApi = apiTracks?.[inst.id];
      const trackStatus =
        typeof fromApi === "string"
          ? fromApi
          : fromApi?.status || overall;
      trackStates[inst.id] = {
        status: trackStatus,
        errorMessage:
          typeof fromApi === "object" && fromApi?.errorMessage
            ? fromApi.errorMessage
            : message,
      };
    }
    renderAllInstrumentTabs();
    if (panelOpen && activeTabId && activeTabId !== "main") {
      renderInstrumentPanel(activeTabId);
    }
  }

  async function persistTrackStates() {
    if (!isExtensionAlive()) return;
    try {
      await chrome.storage.local.set({ activeJobTracks: trackStates });
    } catch {
      // ignore
    }
  }

  async function handleStatusPayload(payload) {
    const status = payload?.status || "PENDING";
    const message = payload?.errorMessage || undefined;
    currentJobStatus = status;
    applyTrackStatusesFromPayload(payload);
    await persistTrackStates();
    if (status === "DONE" || status === "FAILED") {
      stopPolling();
      await storageLocalRemove(["activeJobId", "activeJobUrl", "activeJobTracks"]);
      finishSheetGeneration();
    } else {
      generationUiActive = true;
      updateInstrumentTabsVisibility();
    }
    renderJob(status, { message });
  }

  async function pollOnce() {
    if (currentJobId == null) return;
    try {
      const payload = await fetchJobStatus(currentJobId);
      await handleStatusPayload(payload);
    } catch (error) {
      stopPolling();
      renderJob("FAILED", {
        message: error instanceof Error ? error.message : String(error),
      });
      await storageLocalRemove(["activeJobId", "activeJobUrl", "activeJobTracks"]);
      finishSheetGeneration();
    }
  }

  function startPolling() {
    stopPolling();
    pollingTimer = setInterval(() => {
      void pollOnce();
    }, POLL_INTERVAL_MS);
    void pollOnce();
  }

  function setSubmitDisabled(disabled) {
    if (!submitJobBtn) return;
    submitJobBtn.disabled = disabled;
    useCurrentTabBtn.disabled = disabled;
    refreshStatusBtn.disabled = disabled || currentJobId == null;
  }

  async function loadBandiAccessToken() {
    const local = await storageLocalGet({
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

  async function fetchBandiAccountEmail(token) {
    const res = await fetch(buildApiUrl("/api/v1/auth/me"), {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return null;
    const data = await res.json();
    return typeof data?.email === "string" ? data.email : null;
  }

  function renderAccountStatus(email) {
    if (!accountStatusEl) return;
    if (bandiAccessToken) {
      accountStatusEl.textContent = email ? `로그인됨: ${email}` : "로그인됨";
      googleLogoutBtn.hidden = false;
      googleLoginBtn.hidden = true;
    } else {
      accountStatusEl.textContent = "로그인 필요";
      googleLogoutBtn.hidden = true;
      googleLoginBtn.hidden = false;
    }
  }

  async function loadSettings() {
    if (!autoDownloadPdfToggle) return;
    const stored = await storageSyncGet({
      autoDownloadPdf: true,
      autoUploadSheet: false,
    });
    autoDownloadPdf = Boolean(stored.autoDownloadPdf);
    autoUploadSheet = Boolean(stored.autoUploadSheet);
    autoDownloadPdfToggle.checked = autoDownloadPdf;
    autoUploadSheetToggle.checked = autoUploadSheet;
    await loadBandiAccessToken();
    let email = null;
    if (bandiAccessToken && isExtensionAlive()) {
      email = await fetchBandiAccountEmail(bandiAccessToken);
    }
    renderAccountStatus(email);
  }

  async function saveSettings(next) {
    const nextAutoDownloadPdf = Boolean(next.autoDownloadPdf);
    const nextAutoUploadSheet = Boolean(next.autoUploadSheet);

    if (nextAutoUploadSheet && !bandiAccessToken) {
      startBandiOAuthTab();
      autoUploadSheet = false;
      if (autoUploadSheetToggle) autoUploadSheetToggle.checked = false;
      await storageSyncSet({ autoUploadSheet: false });
      if (jobPanel) {
        jobPanel.hidden = false;
        renderJob("FAILED", {
          message: "로그인 탭에서 마친 뒤, 패널을 다시 연 다음 자동 업로드를 켜 주세요.",
        });
      }
      return;
    }

    autoDownloadPdf = nextAutoDownloadPdf;
    autoUploadSheet = nextAutoUploadSheet;
    await storageSyncSet({ autoDownloadPdf, autoUploadSheet });
    if (autoDownloadPdfToggle) autoDownloadPdfToggle.checked = autoDownloadPdf;
    if (autoUploadSheetToggle) autoUploadSheetToggle.checked = autoUploadSheet;
  }

  async function refreshPanelState() {
    const alive = isExtensionAlive();
    showReloadNotice(!alive);

    if (sourceUrlInput) {
      const url = getWatchUrl();
      lastHref = url;
      sourceUrlInput.value = url;
    }

    if (!alive) {
      setSubmitDisabled(false);
      return;
    }

    try {
      apiBaseUrl = await getResolvedApiBaseUrl();
      await loadSettings();

      const local = await storageLocalGet({
        activeJobId: null,
        activeJobUrl: null,
        activeJobTracks: null,
      });
      if (local.activeJobId) {
        currentJobId = local.activeJobId;
        if (typeof local.activeJobUrl === "string" && local.activeJobUrl.length > 0) {
          sourceUrlInput.value = local.activeJobUrl;
        }
        if (local.activeJobTracks && typeof local.activeJobTracks === "object") {
          trackStates = local.activeJobTracks;
        }
        const inProgress = Object.values(trackStates).some((t) =>
          IN_PROGRESS_STATUSES.includes(t?.status),
        );
        currentJobStatus = inProgress
          ? Object.values(trackStates).find((t) => IN_PROGRESS_STATUSES.includes(t?.status))
              ?.status || "PENDING"
          : "PENDING";
        generationUiActive = inProgress;
        if (!generationUiActive) {
          await storageLocalRemove(["activeJobId", "activeJobUrl", "activeJobTracks"]);
          finishSheetGeneration();
        } else {
          jobPanel.hidden = false;
          renderJob(currentJobStatus, { message: "작업 진행 중입니다." });
          updateInstrumentTabsVisibility();
          renderAllInstrumentTabs();
          startPolling();
        }
      } else {
        jobPanel.hidden = true;
        stopPolling();
        finishSheetGeneration();
      }
    } catch {
      showReloadNotice(true);
    }

    setSubmitDisabled(false);
  }

  async function submitJob() {
    if (submitting) return;
    if (!isExtensionAlive()) {
      showReloadNotice(true);
      return;
    }

    const sourceUrl = sourceUrlInput.value.trim();
    if (!sourceUrl) {
      jobPanel.hidden = false;
      renderJob("FAILED", { message: "음악 URL을 입력해 주세요." });
      return;
    }

    submitting = true;
    setSubmitDisabled(true);
    currentJobId = null;
    currentJobStatus = "PENDING";
    generationUiActive = true;
    jobPanel.hidden = false;
    for (const inst of INSTRUMENTS) {
      trackStates[inst.id] = { status: "PENDING" };
    }
    updateInstrumentTabsVisibility();
    renderAllInstrumentTabs();
    renderJob("PENDING", { message: "작업을 생성하고 있습니다." });

    chrome.runtime.sendMessage({ type: "BANDI_CREATE_JOB", url: sourceUrl }, (response) => {
      submitting = false;
      setSubmitDisabled(false);
      const err = chrome.runtime.lastError;
      if (err?.message?.includes("invalidated") || err?.message?.includes("Extension context")) {
        showReloadNotice(true);
        return;
      }

      if (!response?.ok) {
        finishSheetGeneration();
        renderJob("FAILED", { message: response?.error || "요청에 실패했습니다." });
        return;
      }

      currentJobId = response.jobId ?? null;
      if (currentJobId == null) {
        finishSheetGeneration();
        renderJob("PENDING", {
          message: "작업이 시작되었습니다. 확장 팝업에서 진행을 확인하세요.",
        });
        return;
      }

      currentJobStatus = "PENDING";
      generationUiActive = true;
      void persistTrackStates();
      updateInstrumentTabsVisibility();
      renderJob("PENDING");
      startPolling();
    });
  }

  async function injectStyles(shadow) {
    let popupCss = "";
    let overridesCss = "";
    try {
      if (isExtensionAlive()) {
        [popupCss, overridesCss] = await Promise.all([
          fetch(POPUP_CSS_URL).then((r) => (r.ok ? r.text() : "")),
          fetch(OVERRIDES_CSS_URL).then((r) => (r.ok ? r.text() : "")),
        ]);
      }
    } catch {
      // ignore
    }
    const style = document.createElement("style");
    style.textContent = `${popupCss}\n${overridesCss}\n${FALLBACK_CSS}`;
    shadow.appendChild(style);
  }

  function applyInstrumentTabStyle(btn, inst) {
    btn.style.background = inst.bg;
    btn.style.borderColor = `${inst.accent}55`;
    btn.dataset.instrumentId = inst.id;
    btn.addEventListener("mouseenter", () => {
      if (!btn.classList.contains("flagTab--active")) {
        btn.style.background = inst.bgHover;
      }
    });
    btn.addEventListener("mouseleave", () => {
      if (!btn.classList.contains("flagTab--active")) {
        btn.style.background = inst.bg;
      }
    });
  }

  function createInstrumentIcon(inst) {
    const iconWrap = document.createElement("span");
    iconWrap.className = "flagTabIcon";
    iconWrap.style.color = inst.accent;
    iconWrap.innerHTML = inst.icon;
    return iconWrap;
  }

  function bindLogo(img) {
    img.src = LOGO_URL;
    img.addEventListener(
      "error",
      () => {
        img.src = ICON_URL;
        img.style.width = "40px";
      },
      { once: true },
    );
  }

  function mountHost() {
    const parent = document.body || document.documentElement;
    parent.appendChild(hostEl);
  }

  async function buildUi() {
    if (document.getElementById(HOST_ID)) return;

    hostEl = document.createElement("div");
    hostEl.id = HOST_ID;
    hostEl.dataset.expanded = "0";

    const shadow = hostEl.attachShadow({ mode: "closed" });
    await injectStyles(shadow);

    flagRoot = document.createElement("div");
    flagRoot.className = "flagRoot";

    mainPanelWrap = document.createElement("div");
    mainPanelWrap.className = "flagPanel flagPanel--main";

    instrumentPanelWrap = document.createElement("div");
    instrumentPanelWrap.className = "flagPanel flagPanel--instrument";

    const instrumentShell = document.createElement("main");
    instrumentShell.className = "shell shell--instrument";
    instrumentTitleEl = document.createElement("h2");
    instrumentTitleEl.className = "instrumentTitle";
    instrumentMetaEl = document.createElement("p");
    instrumentMetaEl.className = "instrumentMeta";
    const instProgressTrack = document.createElement("div");
    instProgressTrack.className = "progressTrack";
    instProgressTrack.setAttribute("aria-hidden", "true");
    instrumentProgressBar = document.createElement("div");
    instrumentProgressBar.className = "progressBar";
    instProgressTrack.appendChild(instrumentProgressBar);
    instrumentStatusText = document.createElement("p");
    instrumentStatusText.className = "statusText";
    instrumentShell.append(
      instrumentTitleEl,
      instrumentMetaEl,
      instProgressTrack,
      instrumentStatusText,
    );
    instrumentPanelWrap.appendChild(instrumentShell);

    const shell = document.createElement("main");
    shell.className = "shell";

    reloadNoticeEl = document.createElement("p");
    reloadNoticeEl.className = "reloadNotice";
    reloadNoticeEl.hidden = true;
    reloadNoticeEl.innerHTML = "";
    reloadNoticeEl.append(
      document.createTextNode(
        "확장을 업데이트했습니다. 아래 버튼으로 이 페이지를 새로고침해 주세요.",
      ),
    );
    const reloadPageBtn = document.createElement("button");
    reloadPageBtn.type = "button";
    reloadPageBtn.className = "linkButton";
    reloadPageBtn.style.marginLeft = "6px";
    reloadPageBtn.textContent = "새로고침";
    reloadPageBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      location.reload();
    });
    reloadNoticeEl.append(document.createElement("br"), reloadPageBtn);

    const header = document.createElement("header");
    header.className = "header";
    const brand = document.createElement("div");
    brand.className = "brand";
    const brandLogo = document.createElement("img");
    brandLogo.className = "brandLogo";
    brandLogo.alt = "BANDI";
    bindLogo(brandLogo);
    brand.appendChild(brandLogo);
    header.appendChild(brand);

    const urlPanel = document.createElement("section");
    urlPanel.className = "panel";
    const field = document.createElement("label");
    field.className = "field";
    const fieldLabel = document.createElement("span");
    fieldLabel.textContent = "음악 URL";
    sourceUrlInput = document.createElement("textarea");
    sourceUrlInput.rows = 3;
    sourceUrlInput.spellcheck = false;
    sourceUrlInput.placeholder = "https://www.youtube.com/watch?v=...";
    field.append(fieldLabel, sourceUrlInput);

    const actions = document.createElement("div");
    actions.className = "actions";
    useCurrentTabBtn = document.createElement("button");
    useCurrentTabBtn.type = "button";
    useCurrentTabBtn.className = "secondary";
    useCurrentTabBtn.textContent = "현재 탭";
    submitJobBtn = document.createElement("button");
    submitJobBtn.type = "button";
    submitJobBtn.className = "primary";
    submitJobBtn.textContent = "전송";
    actions.append(useCurrentTabBtn, submitJobBtn);
    urlPanel.append(field, actions);

    const settingsPanel = document.createElement("section");
    settingsPanel.className = "panel settingsPanel";
    settingsPanel.setAttribute("aria-label", "설정");

    const pdfRow = document.createElement("label");
    pdfRow.className = "toggleRow";
    const pdfText = document.createElement("span");
    pdfText.className = "toggleText";
    pdfText.innerHTML =
      "<strong>PDF 자동 다운로드</strong><small>완료 시 현재 기기에 PDF를 자동으로 받습니다.</small>";
    autoDownloadPdfToggle = document.createElement("input");
    autoDownloadPdfToggle.type = "checkbox";
    autoDownloadPdfToggle.className = "toggle";
    pdfRow.append(pdfText, autoDownloadPdfToggle);

    const uploadRow = document.createElement("label");
    uploadRow.className = "toggleRow";
    const uploadText = document.createElement("span");
    uploadText.className = "toggleText";
    uploadText.innerHTML =
      "<strong>내 계정에 악보 자동 업로드</strong><small>Google 로그인(확장) 후 사용 가능합니다.</small>";
    autoUploadSheetToggle = document.createElement("input");
    autoUploadSheetToggle.type = "checkbox";
    autoUploadSheetToggle.className = "toggle";
    uploadRow.append(uploadText, autoUploadSheetToggle);

    const accountRow = document.createElement("div");
    accountRow.className = "accountRow";
    accountStatusEl = document.createElement("span");
    accountStatusEl.className = "accountStatus";
    accountStatusEl.textContent = "로그인 필요";
    const accountActions = document.createElement("div");
    accountActions.className = "accountActions";
    googleLoginBtn = document.createElement("button");
    googleLoginBtn.type = "button";
    googleLoginBtn.className = "linkButton";
    googleLoginBtn.textContent = "Google 로그인";
    googleLogoutBtn = document.createElement("button");
    googleLogoutBtn.type = "button";
    googleLogoutBtn.className = "linkButton";
    googleLogoutBtn.textContent = "로그아웃";
    googleLogoutBtn.hidden = true;
    accountActions.append(googleLoginBtn, googleLogoutBtn);
    accountRow.append(accountStatusEl, accountActions);
    settingsPanel.append(pdfRow, uploadRow, accountRow);

    jobPanel = document.createElement("section");
    jobPanel.className = "jobPanel";
    jobPanel.hidden = true;

    const jobHeader = document.createElement("div");
    jobHeader.className = "jobHeader";
    jobLabel = document.createElement("span");
    jobLabel.textContent = "대기 중";
    jobMeta = document.createElement("span");
    jobMeta.textContent = "작업 -";
    jobHeader.append(jobLabel, jobMeta);

    const progressTrack = document.createElement("div");
    progressTrack.className = "progressTrack";
    progressTrack.setAttribute("aria-hidden", "true");
    progressBar = document.createElement("div");
    progressBar.className = "progressBar";
    progressTrack.appendChild(progressBar);

    statusText = document.createElement("p");
    statusText.className = "statusText";
    statusText.textContent = "준비됨";

    const jobActions = document.createElement("div");
    jobActions.className = "jobActions";
    refreshStatusBtn = document.createElement("button");
    refreshStatusBtn.type = "button";
    refreshStatusBtn.className = "linkButton";
    refreshStatusBtn.textContent = "새로고침";
    jobActions.appendChild(refreshStatusBtn);
    jobPanel.append(jobHeader, progressTrack, statusText, jobActions);

    shell.append(reloadNoticeEl, header, urlPanel, settingsPanel, jobPanel);
    mainPanelWrap.appendChild(shell);

    flagDock = document.createElement("div");
    flagDock.className = "flagDock";

    for (let i = INSTRUMENTS.length - 1; i >= 0; i -= 1) {
      const inst = INSTRUMENTS[i];
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "flagTab flagTab--instrument";
      btn.setAttribute("aria-label", `${inst.label} 진행 상황`);
      btn.setAttribute("aria-expanded", "false");
      applyInstrumentTabStyle(btn, inst);
      const icon = createInstrumentIcon(inst);
      const track = document.createElement("div");
      track.className = "flagTabTrack";
      const trackBar = document.createElement("div");
      trackBar.className = "flagTabTrackBar";
      track.appendChild(trackBar);
      btn.append(icon, track);
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        openTab(inst.id);
      });
      btn.hidden = true;
      instrumentTabEls[inst.id] = { btn, trackBar };
      flagDock.appendChild(btn);
    }

    mainTabBtn = document.createElement("button");
    mainTabBtn.type = "button";
    mainTabBtn.className = "flagTab flagTab--main";
    mainTabBtn.setAttribute("aria-label", "Bandi");
    mainTabBtn.setAttribute("aria-expanded", "false");
    const tabImg = document.createElement("img");
    tabImg.alt = "Bandi";
    bindLogo(tabImg);
    mainTabBtn.appendChild(tabImg);
    mainTabBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      openTab("main");
    });
    flagDock.appendChild(mainTabBtn);

    flagRoot.append(mainPanelWrap, instrumentPanelWrap, flagDock);
    shadow.appendChild(flagRoot);
    mountHost();

    shell.addEventListener("click", (e) => e.stopPropagation());
    instrumentShell.addEventListener("click", (e) => e.stopPropagation());

    useCurrentTabBtn.addEventListener("click", () => {
      sourceUrlInput.value = getWatchUrl();
    });

    submitJobBtn.addEventListener("click", () => {
      void submitJob();
    });

    refreshStatusBtn.addEventListener("click", () => {
      void pollOnce();
    });

    autoDownloadPdfToggle.addEventListener("change", () => {
      void saveSettings({
        autoDownloadPdf: autoDownloadPdfToggle.checked,
        autoUploadSheet,
      });
    });

    autoUploadSheetToggle.addEventListener("change", () => {
      void saveSettings({
        autoDownloadPdf,
        autoUploadSheet: autoUploadSheetToggle.checked,
      });
    });

    googleLoginBtn.addEventListener("click", () => {
      startBandiOAuthTab();
    });

    googleLogoutBtn.addEventListener("click", async () => {
      bandiAccessToken = null;
      await storageLocalRemove([BANDI_ACCESS_TOKEN_KEY, LEGACY_GOOGLE_TOKEN_KEY]);
      if (autoUploadSheet) {
        autoUploadSheet = false;
        autoUploadSheetToggle.checked = false;
        await storageSyncSet({ autoUploadSheet: false });
      }
      renderAccountStatus();
    });

    document.addEventListener("click", (e) => {
      if (!panelOpen || !hostEl) return;
      const path = e.composedPath?.() || [];
      if (path.includes(hostEl)) return;
      closePanel();
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && panelOpen) closePanel();
    });

    generationUiActive = false;
    initTrackStatesIdle();
    updateInstrumentTabsVisibility();
    sourceUrlInput.value = getWatchUrl();
    showReloadNotice(!isExtensionAlive());
  }

  function onNavigate() {
    const href = getWatchUrl();
    if (href === lastHref) return;
    lastHref = href;
    if (panelOpen && activeTabId === "main" && sourceUrlInput && !currentJobId) {
      sourceUrlInput.value = href;
    }
  }

  function watchNavigation() {
    window.addEventListener("yt-navigate-finish", onNavigate, true);
    window.addEventListener("popstate", onNavigate);
    setInterval(onNavigate, 2000);
  }

  async function init() {
    if (window !== window.top) return;
    await buildUi();
    watchNavigation();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => void init(), { once: true });
  } else {
    void init();
  }
})();
