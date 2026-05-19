/**
 * 유튜브 우측 하단 플래그 — 클릭 시 확장 팝업과 동일 UI
 * (서비스 워커가 유튜브 탭 로드 시 주입)
 */
(() => {
  const HOST_ID = "bandi-youtube-flag-host";
  const DEAD_BTN_ID = "bandi-youtube-flag-dead";
  /** 확장 업데이트 후 유튜브 탭에 남은 구버전 스크립트를 교체하기 위한 버전 */
  const SCRIPT_VERSION = "0.10.59";
  const INIT_GUARD_KEY = "__bandiYoutubeFlagInit";

  if (typeof BandiJobCoordinator === "undefined") {
    console.error("[Bandi] bandi-job-coordinator.js 가 로드되지 않았습니다.");
    return;
  }

  function showDeadContextButton() {
    if (document.getElementById(DEAD_BTN_ID)) return;
    const btn = document.createElement("button");
    btn.id = DEAD_BTN_ID;
    btn.type = "button";
    btn.textContent = "Bandi — 페이지 새로고침";
    btn.style.cssText =
      "position:fixed;right:-26px;bottom:68px;z-index:2147483647;padding:10px 14px;" +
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

  const flagHosts = document.querySelectorAll(`#${HOST_ID}`);
  if (
    window[INIT_GUARD_KEY] === SCRIPT_VERSION &&
    flagHosts.length === 1 &&
    flagHosts[0].dataset.scriptVersion === SCRIPT_VERSION
  ) {
    return;
  }
  if (window[INIT_GUARD_KEY] === "__building__") {
    return;
  }
  window[INIT_GUARD_KEY] = "__building__";
  flagHosts.forEach((node) => node.remove());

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
  const BANDI_ACCESS_TOKEN_KEY = "bandiAccessToken";
  const LEGACY_GOOGLE_TOKEN_KEY = "googleAccessToken";
  const BACKEND_USER_META_KEY = "bandiBackendUserMeta";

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

  const HUB_PROGRESS_COLOR = "#86efac";

  function progressColorForInstrument(status) {
    const normalized = BandiJobCoordinator.normalizeStatus(status);
    if (normalized === "DONE") return "#52525b";
    if (normalized === "FAILED") return "#a1a1aa";
    if (normalized === "PROCESSING") return "#71717a";
    if (normalized === "PENDING" || normalized === "DOWNLOADING")
      return "#9ca3af";
    return "#d4d4d8";
  }

  const INSTRUMENTS = [
    {
      id: "guitar1",
      label: "기타 1",
      short: "G1",
      iconAsset: "assets/guitar.png",
    },
    {
      id: "guitar2",
      label: "기타 2",
      short: "G2",
      iconAsset: "assets/guitar-instrument.png",
    },
    {
      id: "drums",
      label: "드럼",
      short: "DR",
      iconAsset: "assets/drum-kit.png",
    },
    {
      id: "bass",
      label: "베이스",
      short: "BS",
      iconAsset: "assets/bass-guitar.png",
    },
    {
      id: "piano",
      label: "피아노",
      short: "PI",
      iconAsset: "assets/piano.png",
    },
  ];

  const statusView = BandiJobCoordinator.STATUS_VIEW;
  const IN_PROGRESS_STATUSES = BandiJobCoordinator.IN_PROGRESS_STATUSES;

  let hostEl = null;
  let flagRoot = null;
  let flagRing = null;
  let flagRingArc = null;
  /** 진행 링 + 허브 버튼을 한 덩어리로 이동시키는 뇌부 컨테이너 */
  let hubCoreEl = null;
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
  let cancelJobBtn = null;
  let dismissJobBtn = null;
  let downloadPdfBtn = null;
  let panelOpen = false;
  let submitting = false;
  let currentJobId = null;
  let currentJobTitle = null;
  let currentJobStatus = null;
  let generationUiActive = false;
  let apiBaseUrl = DEFAULT_API_BASE_URL;
  let autoDownloadPdf = true;
  let autoUploadSheet = false;
  let bandiAccessToken = null;
  let lastHref = "";
  let oauthPollTimer = null;
  let jobStartedAtMs = null;
  let lastJobPollTick = null;
  let progressAnimTimer = null;
  /** jobId별 자동 PC 다운로드 1회 트리거 */
  let jobAutoDownloadHandledForId = null;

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
        if (
          err?.message?.includes("invalidated") ||
          err?.message?.includes("Extension context")
        ) {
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
    return BandiJobCoordinator.getYouTubePageUrl();
  }

  /** URL 입력란을 현재 유튜브 페이지 주소와 맞춤 (작업 URL storage 값으로 덮지 않음) */
  function syncSourceUrlFromPage(hrefOverride) {
    if (!sourceUrlInput) return;
    const href = BandiJobCoordinator.normalizeJobUrl(
      typeof hrefOverride === "string" && hrefOverride.length > 0
        ? hrefOverride
        : getWatchUrl(),
    );
    lastHref = href;
    sourceUrlInput.value = href;
    BandiJobCoordinator.rememberYouTubePageTitle();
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

  function sendExtensionMessage(type, payload = {}) {
    return new Promise((resolve, reject) => {
      if (!isExtensionAlive()) {
        reject(
          new Error(
            "확장 프로그램 연결이 끊어졌습니다. chrome://extensions 에서 Bandi를 새로고침하세요.",
          ),
        );
        return;
      }
      try {
        chrome.runtime.sendMessage({ type, ...payload }, (res) => {
          const err = chrome.runtime.lastError;
          if (err) {
            const msg = err.message || String(err);
            if (/message port closed|receiving end does not exist/i.test(msg)) {
              reject(
                new Error(
                  "확장 프로그램과 통신이 끊어졌습니다. chrome://extensions 에서 Bandi를 새로고침한 뒤 다시 시도하세요.",
                ),
              );
              return;
            }
            reject(new Error(msg));
            return;
          }
          resolve(res ?? {});
        });
      } catch (e) {
        reject(e instanceof Error ? e : new Error(String(e)));
      }
    });
  }

  function startBandiOAuthTab() {
    showOAuthWaiting("Google 로그인 창을 여는 중입니다.");

    void (async () => {
      try {
        const res = await sendExtensionMessage("BANDI_OPEN_OAUTH");
        if (!res.ok) {
          throw new Error(
            typeof res.error === "string"
              ? res.error
              : "로그인에 실패했습니다.",
          );
        }
        if (res.openedTab) {
          showOAuthWaiting("로그인 탭에서 Google 계정을 선택해 주세요.");
          return;
        }
        await applyAuthUiAfterLogin();
        if (jobPanel && currentJobId == null) {
          renderJob("DONE", { message: "로그인되었습니다." });
          stopOAuthPoll();
          window.setTimeout(() => {
            if (currentJobId == null && jobPanel) {
              jobPanel.hidden = true;
            }
          }, 1200);
        }
      } catch (error) {
        stopOAuthPoll();
        if (jobPanel) {
          jobPanel.hidden = false;
          renderJob("FAILED", {
            message: error instanceof Error ? error.message : String(error),
          });
        }
      }
    })();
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

  function layoutRingItems() {
    if (!flagRing) return;
    const hubSize = 58;
    const itemSize = 40;
    const radius = 88;
    const pad = 10;
    /* 반원 중심(=밴디 허브) 기준 왼쪽 호: 위 → 왼 → 아래 */
    const startDeg = 92;
    const endDeg = 268;
    const bleed = 14;
    const ringW = pad * 2 + radius + hubSize;
    const ringH = pad * 2 + radius * 2 + itemSize + bleed;
    const cx = ringW - pad - hubSize / 2;
    const cy = pad + radius;

    flagRing.style.width = `${ringW}px`;
    flagRing.style.height = `${ringH}px`;
    flagRing.style.setProperty("--ring-center-x", `${cx}px`);
    flagRing.style.setProperty("--ring-center-y", `${cy}px`);

    flagRing.style.setProperty("--hub-core-right", `${pad}px`);
    flagRing.style.setProperty(
      "--hub-core-bottom",
      `${(cy - hubSize / 2).toFixed(1)}px`,
    );

    const centerLeft = cx - itemSize / 2;
    const centerBottom = cy - itemSize / 2;
    const total = INSTRUMENTS.length;
    for (let index = 0; index < total; index += 1) {
      const inst = INSTRUMENTS[index];
      const el = instrumentTabEls[inst.id];
      if (!el?.btn) continue;
      const t = total <= 1 ? 0.5 : index / (total - 1);
      const deg = startDeg + (endDeg - startDeg) * t;
      const rad = (deg * Math.PI) / 180;
      const x = Math.cos(rad) * radius;
      const y = Math.sin(rad) * radius;
      el.btn.style.left = `${centerLeft.toFixed(1)}px`;
      el.btn.style.bottom = `${centerBottom.toFixed(1)}px`;
      el.btn.style.right = "auto";
      el.btn.style.setProperty("--ring-tx", `${x.toFixed(2)}px`);
      el.btn.style.setProperty("--ring-ty", `${(-y).toFixed(2)}px`);
      el.btn.style.setProperty("--ring-i", String(index));
      el.btn.style.setProperty(
        "--ring-stagger",
        `${(index * 0.045).toFixed(3)}s`,
      );
    }
  }

  function setRingHover(active) {
    if (!flagRing) return;
    flagRing.classList.toggle("flagRing--hover", active);
  }

  function syncRingHoverFromPointer() {
    if (!flagRing) return;
    setRingHover(flagRing.matches(":hover"));
  }

  function bindRingHover() {
    if (!flagRing) return;
    flagRing.addEventListener("mouseenter", () => setRingHover(true));
    flagRing.addEventListener("mouseleave", (e) => {
      const next = e.relatedTarget;
      if (next && flagRing.contains(next)) return;
      requestAnimationFrame(syncRingHoverFromPointer);
    });
    for (const inst of INSTRUMENTS) {
      const btn = instrumentTabEls[inst.id]?.btn;
      if (!btn) continue;
      btn.addEventListener("mouseenter", () => setRingHover(true));
    }
    if (hubCoreEl) {
      hubCoreEl.addEventListener("mouseenter", () => setRingHover(true));
    }
    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(() => layoutRingItems());
      ro.observe(flagRing);
    }
    window.addEventListener("resize", layoutRingItems);
  }

  function updateInstrumentTabsVisibility() {
    const show = isGeneratingSheet();
    if (flagRing) {
      flagRing.classList.toggle("flagRing--generating", show);
    }
    if (flagRingArc) {
      flagRingArc.setAttribute(
        "aria-hidden",
        panelOpen || !show ? "true" : "false",
      );
    }
    for (const inst of INSTRUMENTS) {
      const el = instrumentTabEls[inst.id];
      if (!el?.btn) continue;
      el.btn.tabIndex = 0;
      el.btn.setAttribute("aria-hidden", "false");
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
    stopProgressAnimation();
    generationUiActive = false;
    currentJobId = null;
    currentJobStatus = null;
    jobStartedAtMs = null;
    lastJobPollTick = null;
    initTrackStatesIdle();
  }

  function getJobProgressContext() {
    const elapsedSec =
      typeof jobStartedAtMs === "number" && jobStartedAtMs > 0
        ? Math.max(0, Math.floor((Date.now() - jobStartedAtMs) / 1000))
        : 0;
    return { elapsedSec, pollTick: lastJobPollTick };
  }

  function getTrackView(instId, status) {
    return BandiJobCoordinator.getTrackView(
      instId,
      status,
      getJobProgressContext(),
    );
  }

  function refreshInProgressBars() {
    if (!BandiJobCoordinator.isJobInProgress(currentJobStatus, trackStates))
      return;
    renderAllInstrumentTabs();
    if (progressBar && currentJobStatus) {
      const view = BandiJobCoordinator.getJobView(currentJobStatus, {
        ...getJobProgressContext(),
      });
      progressBar.style.width = `${view.progress}%`;
    }
    if (activeTabId && activeTabId !== "main") {
      renderInstrumentPanel(activeTabId);
    }
  }

  function startProgressAnimation() {
    stopProgressAnimation();
    progressAnimTimer = setInterval(refreshInProgressBars, 900);
  }

  function stopProgressAnimation() {
    if (progressAnimTimer != null) {
      clearInterval(progressAnimTimer);
      progressAnimTimer = null;
    }
  }

  function renderInstrumentTab(inst) {
    const el = instrumentTabEls[inst.id];
    if (!el) return;
    const state = trackStates[inst.id] || { status: "IDLE" };
    const view = getTrackView(inst.id, state.status);
    const working = IN_PROGRESS_STATUSES.includes(state.status);
    el.btn.dataset.status = state.status;
    el.btn.classList.toggle("flagRingItem--working", working);
    el.btn.style.setProperty("--progress", String(view.progress));
    el.btn.style.setProperty(
      "--progress-color",
      progressColorForInstrument(state.status),
    );
    if (el.trackBar) {
      el.trackBar.style.width = `${view.progress}%`;
    }
    if (el.label) {
      el.label.textContent = inst.label;
    }
    if (el.statusHint) {
      el.statusHint.textContent = state.errorMessage
        ? BandiJobCoordinator.formatJobMessage(state.errorMessage)
        : view.text;
    }
    el.btn.classList.toggle(
      "flagRingItem--active",
      panelOpen && activeTabId === inst.id,
    );
    el.btn.setAttribute(
      "aria-expanded",
      panelOpen && activeTabId === inst.id ? "true" : "false",
    );
  }

  function updateHubAverageProgress() {
    if (!hubCoreEl) return;
    const show = isGeneratingSheet();
    if (!show) {
      hubCoreEl.style.setProperty("--progress", "0");
      hubCoreEl.classList.remove("flagRingHubCore--progress");
      hubCoreEl.style.removeProperty("--progress-color");
      return;
    }
    let sum = 0;
    for (const inst of INSTRUMENTS) {
      const state = trackStates[inst.id] || { status: "IDLE" };
      sum += getTrackView(inst.id, state.status).progress;
    }
    const avg = Math.round(sum / INSTRUMENTS.length);
    hubCoreEl.style.setProperty("--progress", String(avg));
    hubCoreEl.style.setProperty("--progress-color", HUB_PROGRESS_COLOR);
    hubCoreEl.classList.add("flagRingHubCore--progress");
  }

  function renderAllInstrumentTabs() {
    layoutRingItems();
    for (const inst of INSTRUMENTS) {
      renderInstrumentTab(inst);
    }
    if (mainTabBtn) {
      mainTabBtn.classList.toggle(
        "flagRingHub--active",
        panelOpen && activeTabId === "main",
      );
      mainTabBtn.setAttribute(
        "aria-expanded",
        panelOpen && activeTabId === "main" ? "true" : "false",
      );
    }
    updateHubAverageProgress();
    updateInstrumentTabsVisibility();
  }

  function renderInstrumentPanel(instId) {
    const inst = INSTRUMENTS.find((i) => i.id === instId);
    if (!inst || !instrumentTitleEl) return;
    const state = trackStates[instId] || { status: "IDLE" };
    const view = getTrackView(instId, state.status);
    instrumentTitleEl.innerHTML = "";
    const titleIcon = document.createElement("img");
    titleIcon.className = "instrumentTitleIcon";
    titleIcon.src = extUrl(inst.iconAsset);
    titleIcon.alt = "";
    titleIcon.draggable = false;
    const titleLabel = document.createElement("span");
    titleLabel.textContent = inst.label;
    instrumentTitleEl.append(titleIcon, titleLabel);
    instrumentMetaEl.textContent =
      currentJobId != null
        ? BandiJobCoordinator.formatJobDisplayLabel(
            currentJobId,
            currentJobTitle,
          )
        : "작업 없음";
    instrumentProgressBar.style.width = `${view.progress}%`;
    instrumentProgressBar.style.background = progressColorForInstrument(
      state.status,
    );
    instrumentStatusText.textContent = state.errorMessage
      ? BandiJobCoordinator.formatJobMessage(state.errorMessage)
      : view.text;
    if (instrumentPanelWrap) {
      instrumentPanelWrap.classList.toggle(
        "isError",
        state.status === "FAILED",
      );
    }
  }

  function applyPanelUi() {
    if (!hostEl || !flagRoot) return;
    hostEl.dataset.expanded = panelOpen ? "1" : "0";
    flagRoot.classList.toggle("is-expanded", panelOpen);
    if (flagRing) {
      flagRing.classList.toggle("flagRing--expanded", panelOpen);
    }
    if (panelOpen) {
      setRingHover(false);
    }
    updateInstrumentTabsVisibility();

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
      syncSourceUrlFromPage();
      pingExtension((alive) => {
        if (!alive) {
          showReloadNotice(true);
          return;
        }
        void syncJobStateFromStorage().then(() => safeRefreshPanelState());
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

  function jobElapsedSec() {
    const K = BandiJobCoordinator.STORAGE_KEYS;
    return storageLocalGet({ [K.activeJobStartedAt]: null }).then((local) => {
      const started = local[K.activeJobStartedAt];
      if (typeof started !== "number" || started <= 0) return undefined;
      return Math.max(0, Math.floor((Date.now() - started) / 1000));
    });
  }

  function updateDismissJobButton(status) {
    const normalized = BandiJobCoordinator.normalizeStatus(status);
    const terminal = BandiJobCoordinator.TERMINAL_STATUSES.includes(normalized);
    if (dismissJobBtn) dismissJobBtn.hidden = !terminal;
    if (downloadPdfBtn) downloadPdfBtn.hidden = normalized !== "DONE";
  }

  function updateCancelJobButton(status) {
    if (!cancelJobBtn) return;
    const normalized = BandiJobCoordinator.normalizeStatus(status);
    cancelJobBtn.hidden =
      currentJobId == null ||
      BandiJobCoordinator.TERMINAL_STATUSES.includes(normalized) ||
      !BandiJobCoordinator.isJobInProgress(normalized, trackStates);
  }

  async function cancelActiveJob() {
    const K = BandiJobCoordinator.STORAGE_KEYS;
    const stored = await storageLocalGet({ [K.activeJobId]: null });
    const jobId = currentJobId ?? stored[K.activeJobId];
    if (jobId == null || cancelJobBtn?.disabled) return;

    stopProgressAnimation();
    cancelJobBtn.disabled = true;
    const prevLabel = cancelJobBtn.textContent;
    cancelJobBtn.textContent = "중단 중…";
    try {
      const res = await sendExtensionMessage("BANDI_CANCEL_JOB");
      if (!res?.ok) {
        await renderJob(currentJobStatus || "FAILED", {
          message: res?.error || "작업 중단에 실패했습니다.",
        });
        return;
      }
      currentJobId = jobId;
      generationUiActive = false;
      updateInstrumentTabsVisibility();
      await syncJobStateFromStorage();
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      await renderJob(currentJobStatus || "FAILED", { message: msg });
    } finally {
      cancelJobBtn.textContent = prevLabel;
      cancelJobBtn.disabled = currentJobId == null;
    }
  }

  async function requestJobPdfDownload(force = false) {
    if (currentJobId == null) return null;
    try {
      return await sendExtensionMessage("BANDI_DOWNLOAD_JOB_PDF", {
        jobId: currentJobId,
        force,
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      await renderJob("DONE", { message: `PDF 다운로드 실패: ${msg}` });
      return { ok: false, error: msg };
    }
  }

  async function clearActiveJobLocally() {
    await storageLocalRemove(BandiJobCoordinator.JOB_LOCAL_KEYS);
    finishSheetGeneration();
    if (jobPanel) jobPanel.hidden = true;
    updateDismissJobButton("IDLE");
    updateCancelJobButton("IDLE");
    syncSourceUrlFromPage();
    setSubmitDisabled(false);
  }

  async function dismissActiveJob() {
    try {
      const res = await sendExtensionMessage("BANDI_CLEAR_ACTIVE_JOB");
      if (!res?.ok) {
        await clearActiveJobLocally();
        return;
      }
    } catch {
      await clearActiveJobLocally();
      return;
    }
    await syncJobStateFromStorage();
  }

  async function refreshActiveJobStatus() {
    if (!refreshStatusBtn) return;
    const prevLabel = refreshStatusBtn.textContent;
    refreshStatusBtn.disabled = true;
    refreshStatusBtn.textContent = "확인 중…";
    try {
      const res = await sendExtensionMessage("BANDI_FORCE_POLL_JOB");
      if (res?.ok === false) {
        throw new Error(res.error || "상태 조회에 실패했습니다.");
      }
      await syncJobStateFromStorage();
    } catch (error) {
      if (jobPanel) {
        jobPanel.hidden = false;
        const msg = error instanceof Error ? error.message : String(error);
        await renderJob(currentJobStatus || "FAILED", {
          message: `새로고침 실패: ${msg}`,
        });
      }
    } finally {
      refreshStatusBtn.textContent = prevLabel;
      refreshStatusBtn.disabled = currentJobId == null;
    }
  }

  async function renderJob(status, details = {}) {
    if (!jobPanel) return;
    let elapsedSec = details.elapsedSec;
    if (
      elapsedSec == null &&
      BandiJobCoordinator.IN_PROGRESS_STATUSES.includes(
        BandiJobCoordinator.normalizeStatus(status),
      )
    ) {
      elapsedSec = await jobElapsedSec();
    }
    const view = BandiJobCoordinator.getJobView(status, {
      ...details,
      elapsedSec,
      pollTick: lastJobPollTick,
    });
    updateDismissJobButton(status);
    updateCancelJobButton(status);
    jobPanel.hidden = false;
    jobPanel.classList.toggle("isError", status === "FAILED");
    jobLabel.textContent = view.label;
    jobMeta.textContent =
      currentJobId == null
        ? "작업 -"
        : BandiJobCoordinator.formatJobDisplayLabel(
            currentJobId,
            currentJobTitle,
          );
    progressBar.style.width = `${view.progress}%`;
    progressBar.style.background = HUB_PROGRESS_COLOR;
    statusText.textContent = view.text;
  }

  async function syncJobStateFromStorage() {
    const K = BandiJobCoordinator.STORAGE_KEYS;
    const local = await storageLocalGet({
      [K.activeJobId]: null,
      [K.activeJobUrl]: null,
      [K.activeJobTracks]: null,
      [K.activeJobStatus]: null,
      [K.activeJobMessage]: null,
      [K.activeJobStartedAt]: null,
      [K.activeJobTitle]: null,
      [K.activeJobPollTick]: null,
    });

    if (!local[K.activeJobId]) {
      if (submitting || generationUiActive) {
        return;
      }
      if (jobPanel) jobPanel.hidden = true;
      finishSheetGeneration();
      syncSourceUrlFromPage();
      return;
    }

    currentJobId = local[K.activeJobId];
    currentJobTitle = local[K.activeJobTitle] || null;
    trackStates =
      local[K.activeJobTracks] && typeof local[K.activeJobTracks] === "object"
        ? local[K.activeJobTracks]
        : BandiJobCoordinator.buildInitialJobTracks();
    currentJobStatus = local[K.activeJobStatus] || "PENDING";
    const message = local[K.activeJobMessage] || undefined;
    jobStartedAtMs =
      typeof local[K.activeJobStartedAt] === "number"
        ? local[K.activeJobStartedAt]
        : null;
    lastJobPollTick =
      typeof local[K.activeJobPollTick] === "number"
        ? local[K.activeJobPollTick]
        : null;
    generationUiActive = BandiJobCoordinator.isJobInProgress(
      currentJobStatus,
      trackStates,
    );

    if (jobPanel) {
      jobPanel.hidden = false;
      const elapsedSec =
        typeof local[K.activeJobStartedAt] === "number" &&
        local[K.activeJobStartedAt] > 0
          ? Math.max(
              0,
              Math.floor((Date.now() - local[K.activeJobStartedAt]) / 1000),
            )
          : undefined;
      await renderJob(currentJobStatus, { message, elapsedSec });
    }
    updateInstrumentTabsVisibility();
    renderAllInstrumentTabs();

    if (currentJobStatus === "FAILED") {
      generationUiActive = false;
      updateInstrumentTabsVisibility();
    } else if (currentJobStatus === "DONE") {
      generationUiActive = false;
      updateInstrumentTabsVisibility();
      if (autoDownloadPdf && jobAutoDownloadHandledForId !== currentJobId) {
        jobAutoDownloadHandledForId = currentJobId;
        void requestJobPdfDownload(false).then((res) => {
          if (res?.ok && !res?.skipped) {
            const count = typeof res.count === "number" ? res.count : 1;
            void renderJob("DONE", {
              message: `악보가 준비되었습니다. 결과 ${count}개 파일을 PC로 받는 중입니다.`,
            });
            return;
          }
          if (res?.skipped && res.reason === "auto_download_off") {
            void renderJob("DONE", {
              message: "악보가 준비되었습니다. 자동 다운로드가 꺼져 있습니다.",
            });
            return;
          }
          void renderJob("DONE", {
            message: "악보가 준비되었습니다.",
          });
        });
      } else {
        await renderJob(currentJobStatus, {
          message: "악보가 준비되었습니다.",
        });
      }
    }

    if (BandiJobCoordinator.isJobInProgress(currentJobStatus, trackStates)) {
      startProgressAnimation();
    } else {
      stopProgressAnimation();
    }

    syncSourceUrlFromPage();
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
      typeof local[BANDI_ACCESS_TOKEN_KEY] === "string" &&
      local[BANDI_ACCESS_TOKEN_KEY].length > 0
        ? local[BANDI_ACCESS_TOKEN_KEY]
        : null;
    const legacy =
      typeof local[LEGACY_GOOGLE_TOKEN_KEY] === "string" &&
      local[LEGACY_GOOGLE_TOKEN_KEY].length > 0
        ? local[LEGACY_GOOGLE_TOKEN_KEY]
        : null;
    bandiAccessToken = primary || legacy;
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

  function showOAuthWaiting(message) {
    if (!jobPanel) return;
    jobPanel.hidden = false;
    void renderJob("PENDING", { message });
    startOAuthPoll();
  }

  async function applyAuthUiAfterLogin() {
    await refreshAuthState();
    if (!bandiAccessToken) return;
    stopOAuthPoll();
    await syncJobStateFromStorage();
  }

  async function readStoredUserEmail() {
    const metaStored = await storageLocalGet({ [BACKEND_USER_META_KEY]: null });
    const meta = metaStored[BACKEND_USER_META_KEY];
    if (
      meta &&
      typeof meta === "object" &&
      typeof meta.email === "string" &&
      meta.email.length > 0
    ) {
      return meta.email;
    }
    return null;
  }

  async function refreshAuthState() {
    await loadBandiAccessToken();
    let email = null;
    if (bandiAccessToken) {
      email = await readStoredUserEmail();
      if (!email && isExtensionAlive()) {
        try {
          const res = await sendExtensionMessage("BANDI_FETCH_AUTH_ME", {
            token: bandiAccessToken,
          });
          if (res?.ok && typeof res.email === "string") {
            email = res.email;
          }
        } catch {
          // 유튜브 탭에서는 fetch 직접 호출 불가(CORS) — 서비스 워커 경유만 사용
        }
      }
    }
    renderAccountStatus(email);
  }

  async function loadSettings() {
    const stored = await storageSyncGet({
      autoDownloadPdf: true,
      autoUploadSheet: false,
    });
    autoDownloadPdf = Boolean(stored.autoDownloadPdf);
    autoUploadSheet = Boolean(stored.autoUploadSheet);
    if (autoDownloadPdfToggle) autoDownloadPdfToggle.checked = autoDownloadPdf;
    if (autoUploadSheetToggle) autoUploadSheetToggle.checked = autoUploadSheet;
    await refreshAuthState();
  }

  async function saveSettings(next) {
    const nextAutoDownloadPdf = Boolean(next.autoDownloadPdf);
    const nextAutoUploadSheet = Boolean(next.autoUploadSheet);

    if (nextAutoUploadSheet && !bandiAccessToken) {
      startBandiOAuthTab();
      autoUploadSheet = false;
      if (autoUploadSheetToggle) autoUploadSheetToggle.checked = false;
      await storageSyncSet({ autoUploadSheet: false });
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

    syncSourceUrlFromPage();

    if (!alive) {
      setSubmitDisabled(false);
      return;
    }

    try {
      apiBaseUrl = await getResolvedApiBaseUrl();
      await loadSettings();

      await syncJobStateFromStorage();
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

    syncSourceUrlFromPage();
    const sourceUrl = BandiJobCoordinator.resolveYoutubeJobUrl(
      sourceUrlInput.value.trim(),
      getWatchUrl(),
    );
    sourceUrlInput.value = sourceUrl;
    if (!sourceUrl) {
      jobPanel.hidden = false;
      void renderJob("FAILED", { message: "음악 URL을 입력해 주세요." });
      return;
    }
    if (!BandiJobCoordinator.isAcceptableJobUrl(sourceUrl)) {
      jobPanel.hidden = false;
      void renderJob("FAILED", {
        message:
          "유튜브 영상 주소(watch?v=… 또는 shorts)가 필요합니다. 홈·목록 페이지 URL은 사용할 수 없습니다.",
      });
      return;
    }

    submitting = true;
    setSubmitDisabled(true);
    jobAutoDownloadHandledForId = null;
    currentJobId = null;
    currentJobTitle =
      BandiJobCoordinator.resolveYoutubeTitleForJobUrl(sourceUrl) || null;
    currentJobStatus = "PENDING";
    generationUiActive = true;
    jobStartedAtMs = Date.now();
    lastJobPollTick = Date.now();
    jobPanel.hidden = false;
    for (const inst of INSTRUMENTS) {
      trackStates[inst.id] = { status: "PENDING" };
    }
    updateInstrumentTabsVisibility();
    renderAllInstrumentTabs();
    startProgressAnimation();
    void renderJob("PENDING", { message: "작업을 생성하고 있습니다." });

    const videoTitle =
      currentJobTitle ||
      BandiJobCoordinator.resolveYoutubeTitleForJobUrl(sourceUrl);
    chrome.runtime.sendMessage(
      {
        type: "BANDI_CREATE_JOB",
        url: sourceUrl,
        title: videoTitle || undefined,
      },
      (response) => {
        submitting = false;
        setSubmitDisabled(false);
        const err = chrome.runtime.lastError;
        if (
          err?.message?.includes("invalidated") ||
          err?.message?.includes("Extension context")
        ) {
          showReloadNotice(true);
          return;
        }

        if (!response?.ok) {
          finishSheetGeneration();
          void renderJob("FAILED", {
            message: response?.error || "요청에 실패했습니다.",
          });
          return;
        }

        currentJobId = response.jobId ?? null;
        if (currentJobId == null) {
          finishSheetGeneration();
          void renderJob("PENDING", {
            message: "작업이 시작되었습니다. 확장 팝업에서 진행을 확인하세요.",
          });
          return;
        }

        void syncJobStateFromStorage();
      },
    );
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
    btn.dataset.instrumentId = inst.id;
  }

  function createInstrumentIcon(inst) {
    const iconWrap = document.createElement("span");
    iconWrap.className = "flagTabIcon";
    const img = document.createElement("img");
    img.className = "flagTabIconImg";
    img.src = extUrl(inst.iconAsset);
    img.alt = inst.label;
    img.draggable = false;
    iconWrap.appendChild(img);
    return iconWrap;
  }

  function bindLogo(img) {
    img.src = LOGO_URL;
    img.addEventListener(
      "error",
      () => {
        img.src = ICON_URL;
        img.classList.add("flagRingHubLogo--fallback");
      },
      { once: true },
    );
  }

  function mountHost() {
    const parent = document.body || document.documentElement;
    parent.appendChild(hostEl);
  }

  async function buildUi() {
    const existingHosts = document.querySelectorAll(`#${HOST_ID}`);
    if (
      existingHosts.length === 1 &&
      existingHosts[0].dataset.scriptVersion === SCRIPT_VERSION
    ) {
      window[INIT_GUARD_KEY] = SCRIPT_VERSION;
      return;
    }
    existingHosts.forEach((node) => node.remove());

    hostEl = document.createElement("div");
    hostEl.id = HOST_ID;
    hostEl.dataset.scriptVersion = SCRIPT_VERSION;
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
    sourceUrlInput.placeholder = `https://www.youtube.com/watch?v=… (최대 ${Math.round(BandiJobCoordinator.MAX_JOB_DURATION_SECONDS / 60)}분)`;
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
    cancelJobBtn = document.createElement("button");
    cancelJobBtn.type = "button";
    cancelJobBtn.className = "linkButton linkButton--danger";
    cancelJobBtn.textContent = "작업 중단";
    cancelJobBtn.hidden = true;
    dismissJobBtn = document.createElement("button");
    dismissJobBtn.type = "button";
    dismissJobBtn.className = "linkButton";
    dismissJobBtn.textContent = "닫기";
    dismissJobBtn.hidden = true;
    downloadPdfBtn = document.createElement("button");
    downloadPdfBtn.type = "button";
    downloadPdfBtn.className = "linkButton";
    downloadPdfBtn.textContent = "결과 다운로드";
    downloadPdfBtn.hidden = true;
    jobActions.append(
      cancelJobBtn,
      refreshStatusBtn,
      downloadPdfBtn,
      dismissJobBtn,
    );
    jobPanel.append(jobHeader, progressTrack, statusText, jobActions);

    shell.append(reloadNoticeEl, header, urlPanel, settingsPanel, jobPanel);
    mainPanelWrap.appendChild(shell);

    flagRing = document.createElement("div");
    flagRing.className = "flagRing";

    flagRingArc = document.createElement("div");
    flagRingArc.className = "flagRingArc";
    flagRingArc.setAttribute("aria-hidden", "true");

    for (const inst of INSTRUMENTS) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "flagRingItem";
      btn.setAttribute("aria-label", `${inst.label} 진행 상황`);
      btn.setAttribute("aria-expanded", "false");
      applyInstrumentTabStyle(btn, inst);
      const icon = createInstrumentIcon(inst);
      const hint = document.createElement("div");
      hint.className = "flagRingHint";
      const statusHint = document.createElement("span");
      statusHint.className = "flagRingStatus";
      statusHint.textContent = "대기";
      const label = document.createElement("span");
      label.className = "flagRingLabel";
      label.textContent = inst.label;
      hint.append(label, statusHint);
      const track = document.createElement("div");
      track.className = "flagRingItemTrack";
      track.setAttribute("aria-hidden", "true");
      const trackBar = document.createElement("div");
      trackBar.className = "flagRingItemTrackBar";
      track.appendChild(trackBar);
      btn.append(icon, track, hint);
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        openTab(inst.id);
      });
      instrumentTabEls[inst.id] = { btn, trackBar, label, statusHint };
      flagRingArc.appendChild(btn);
    }

    hubCoreEl = document.createElement("div");
    hubCoreEl.className = "flagRingHubCore";
    const hubProgressEl = document.createElement("div");
    hubProgressEl.className = "flagRingHubProgress";
    hubProgressEl.setAttribute("aria-hidden", "true");
    mainTabBtn = document.createElement("button");
    mainTabBtn.type = "button";
    mainTabBtn.className = "flagRingHub";
    mainTabBtn.setAttribute("aria-label", "Bandi");
    mainTabBtn.setAttribute("aria-expanded", "false");
    const tabImg = document.createElement("img");
    tabImg.className = "flagRingHubLogo";
    tabImg.alt = "Bandi";
    bindLogo(tabImg);
    mainTabBtn.appendChild(tabImg);
    mainTabBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      openTab("main");
    });
    hubCoreEl.append(hubProgressEl, mainTabBtn);
    flagRing.append(flagRingArc, hubCoreEl);
    layoutRingItems();
    bindRingHover();

    flagRoot.append(mainPanelWrap, instrumentPanelWrap, flagRing);
    shadow.appendChild(flagRoot);
    mountHost();
    window[INIT_GUARD_KEY] = SCRIPT_VERSION;

    shell.addEventListener("click", (e) => e.stopPropagation());
    instrumentShell.addEventListener("click", (e) => e.stopPropagation());

    useCurrentTabBtn.addEventListener("click", () => {
      syncSourceUrlFromPage();
    });

    submitJobBtn.addEventListener("click", () => {
      void submitJob();
    });

    cancelJobBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      void cancelActiveJob();
    });

    dismissJobBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      void dismissActiveJob();
    });

    downloadPdfBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      void (async () => {
        downloadPdfBtn.disabled = true;
        const prev = downloadPdfBtn.textContent;
        downloadPdfBtn.textContent = "다운로드 중…";
        await requestJobPdfDownload(true);
        downloadPdfBtn.textContent = prev;
        downloadPdfBtn.disabled = false;
      })();
    });

    refreshStatusBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      void (async () => {
        await refreshAuthState();
        stopOAuthPoll();
        await refreshActiveJobStatus();
        if (currentJobStatus === "DONE" && autoDownloadPdf) {
          await requestJobPdfDownload(true);
        }
      })();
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
      await storageLocalRemove([
        BANDI_ACCESS_TOKEN_KEY,
        LEGACY_GOOGLE_TOKEN_KEY,
        BACKEND_USER_META_KEY,
      ]);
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
    syncSourceUrlFromPage();
    showReloadNotice(!isExtensionAlive());
    setupStorageListeners();
    void refreshPanelState();
  }

  function setupStorageListeners() {
    if (!isExtensionAlive()) return;
    try {
      chrome.storage.onChanged.addListener((changes, areaName) => {
        if (
          areaName === "local" &&
          (changes[BANDI_ACCESS_TOKEN_KEY] || changes[BACKEND_USER_META_KEY])
        ) {
          void applyAuthUiAfterLogin();
          return;
        }
        if (
          areaName === "sync" &&
          (changes[SYNC_API_BASE_KEY] ||
            changes.autoDownloadPdf ||
            changes.autoUploadSheet)
        ) {
          void refreshPanelState();
          return;
        }
        if (areaName === "local") {
          const K = BandiJobCoordinator.STORAGE_KEYS;
          if (
            changes[K.activeJobId] ||
            changes[K.activeJobTracks] ||
            changes[K.activeJobUrl] ||
            changes[K.activeJobStatus] ||
            changes[K.activeJobMessage] ||
            changes[K.activeJobCancelled] ||
            changes[K.activeJobPollTick] ||
            changes[K.activeJobTitle]
          ) {
            void syncJobStateFromStorage();
          }
        }
      });
    } catch {
      // ignore
    }
  }

  function onNavigate(nextHref) {
    const href =
      typeof nextHref === "string" && nextHref.length > 0
        ? BandiJobCoordinator.normalizeJobUrl(nextHref)
        : BandiJobCoordinator.normalizeJobUrl(getWatchUrl());
    if (href === lastHref) return;
    syncSourceUrlFromPage(href);
  }

  function watchNavigation() {
    BandiJobCoordinator.watchYouTubePageNavigation(onNavigate);
    try {
      chrome.runtime.onMessage.addListener((message) => {
        if (message?.type === "BANDI_PAGE_URL_CHANGED") {
          onNavigate(message.url);
        }
      });
    } catch {
      // ignore
    }
  }

  async function init() {
    if (window !== window.top) return;
    await buildUi();
    watchNavigation();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => void init(), {
      once: true,
    });
  } else {
    void init();
  }
})();
