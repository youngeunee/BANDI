/**
 * 유튜브 우측 하단 플래그 — 허브 클릭 시 악보 요청 패널, 악기 탭은 진행 상황 패널
 * (설정·로그인은 Chrome 확장 팝업 — youtube-request-panel.js 와 분리)
 */
(() => {
  const HOST_ID = "bandi-youtube-flag-host";
  const DEAD_BTN_ID = "bandi-youtube-flag-dead";
  /** 확장 업데이트 후 유튜브 탭에 남은 구버전 스크립트를 교체하기 위한 버전 */
  const SCRIPT_VERSION = "0.12.23";
  const INIT_GUARD_KEY = "__bandiYoutubeFlagInit";

  if (typeof BandiJobCoordinator === "undefined") {
    console.error("[Bandi] bandi-job-coordinator.js 가 로드되지 않았습니다.");
    return;
  }
  if (typeof BandiYoutubeRequestPanel === "undefined") {
    console.error("[Bandi] youtube-request-panel.js 가 로드되지 않았습니다.");
    return;
  }
  if (typeof BandiInstrumentPdfPreview === "undefined") {
    console.error("[Bandi] instrument-pdf-preview.js 가 로드되지 않았습니다.");
    return;
  }

  function showDeadContextButton() {
    if (document.getElementById(DEAD_BTN_ID)) return;
    const btn = document.createElement("button");
    btn.id = DEAD_BTN_ID;
    btn.type = "button";
    btn.textContent = "Bandi — 페이지 새로고침";
    btn.style.cssText =
      "position:fixed;right:-32px;bottom:85px;z-index:2147483647;padding:12px 18px;" +
      "border:1px solid #e5e7eb;border-radius:14px;background:#fff;font:600 16px system-ui;cursor:pointer;" +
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
  const S = typeof BandiExtensionSettings !== "undefined" ? BandiExtensionSettings : null;
  const DUCK_HUB_ASSET = S?.DUCK_HUB_ASSET ?? "assets/hub-duck.png";
  const DUCK_GENERATING_ASSET =
    S?.DUCK_GENERATING_ASSET ?? "assets/ezgif-7517b9de95fe53f0.gif";
  const ICON_HUB_LOGO_ASSET = S?.ICON_HUB_LOGO_ASSET ?? "bandi-logo.png";
  const ICON_HUB_FALLBACK_ASSET = S?.ICON_HUB_FALLBACK_ASSET ?? "icons/icon48.png";
  const scalePx =
    typeof S?.scalePx === "function" ? S.scalePx.bind(S) : (n) => Math.round(Number(n) * 1.25);
  const DUCK_PEEK_VISIBLE_PX = scalePx(80);
  const DUCK_HUB_WIDTH_PX = scalePx(138);
  const DUCK_HUB_HEIGHT_PX = scalePx(150);
  const ICON_HUB_SIZE_PX = scalePx(68);
  const ICON_PEEK_VISIBLE_PX = scalePx(40);
  const RING_ITEM_PX = scalePx(48);
  const RING_RADIUS_PX = scalePx(88);
  const RING_PAD_PX = scalePx(10);
  const RING_BLEED_PX = scalePx(14);
  const DUCK_HUB_ANCHOR_PX = scalePx(36);
  const POPUP_CSS_URL = extUrl("popup.css");
  const OVERRIDES_CSS_URL = extUrl("youtube-flag-overrides.css");
  /** fetch 실패 시 최소 표시용 */
  const FALLBACK_CSS = `
    :host { color-scheme: dark; }
    .shell { display:flex; flex-direction:column; gap:14px; padding:18px; border-radius:18px;
      background:#111114; color:#f7f7f8; box-sizing:border-box; }
    .panel { border-radius:8px; background:#1b1b20; padding:14px; box-sizing:border-box; }
    .field { display:flex; flex-direction:column; gap:8px; }
    .field span { font-size:15px; color:#d8dae2; font-weight:650; }
    textarea { width:100%; min-height:102px; border:1px solid #343640; border-radius:10px;
      background:#15161a; color:#f7f7f8; padding:12px; font:inherit; font-size:16px; box-sizing:border-box; }
    .actions { display:flex; gap:12px; margin-top:15px; }
    button { border:0; border-radius:10px; font:inherit; cursor:pointer; }
    .secondary { flex:1; height:45px; background:#202127; color:#f7f7f8; font-weight:750; font-size:16px; }
    .primary { width:130px; height:45px; background:#f3f4f6; color:#17171b; font-weight:750; font-size:16px; }
    .settingsPanel { display:flex; flex-direction:column; gap:15px; }
    .toggleRow { display:flex; align-items:center; justify-content:space-between; gap:18px; }
    .toggleText { display:flex; flex-direction:column; gap:3px; }
    .toggleText strong { font-size:15px; color:#d8dae2; }
    .toggleText small { font-size:14px; color:#a6a8b2; }
    .brandLogo { width:125px; }
  `;

  const INSTRUMENT_PROGRESS_RING_COLOR = "#facc15";
  const HUB_PROGRESS_COLOR = "#86efac";
  /** layoutRingItems --ring-stagger 과 youtube-flag-overrides.css 진행률 링 opacity 전환과 동기 */
  const RING_STAGGER_STEP_S = 0.045;
  /** 링 opacity 페이드 — 호버 확대 잠금은 스태거의 40% + 50ms 만 적용 */
  const RING_INTRO_EXTRA_MS = 50;
  const RING_INTRO_STAGGER_RATIO = 0.4;

  function progressColorForInstrument(status) {
    const normalized = BandiJobCoordinator.normalizeStatus(status);
    if (
      normalized === "PROCESSING" ||
      normalized === "PENDING" ||
      normalized === "DOWNLOADING"
    ) {
      return INSTRUMENT_PROGRESS_RING_COLOR;
    }
    if (normalized === "DONE") return "#52525b";
    if (normalized === "FAILED") return "#a1a1aa";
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
  let ringIntroTimer = null;
  /** 진행 링 + 허브 버튼을 한 덩어리로 이동시키는 뇌부 컨테이너 */
  let hubCoreEl = null;
  let mainTabBtn = null;
  let hubDuckWrap = null;
  let hubDuckImg = null;
  let hubIconDiscWrap = null;
  let hubIconLogoImg = null;
  let flagHubMode = "duck";
  let mainPanelWrap = null;
  let instrumentPanelWrap = null;
  let instrumentTitleEl = null;
  let instrumentStatusEl = null;
  let instrumentPreviewEl = null;
  let instrumentPreviewActionsEl = null;
  let previewInstrumentId = null;
  let instrumentTabEls = {};
  let activeTabId = null;
  let trackStates = {};
  let panelOpen = false;
  let currentJobId = null;
  let currentJobTitle = null;
  let currentJobStatus = null;
  let generationUiActive = false;
  let lastHref = "";
  let jobStartedAtMs = null;
  let lastJobPollTick = null;
  let progressAnimTimer = null;
  const trackProgressMax = Object.create(null);

  // 스템 플레이어 상태
  let instrumentStemPlayerEl = null;
  let stemAudio = null;
  let stemBlobUrl = null;
  let stemLoadState = "idle"; // idle | loading | ready | unavailable | error
  let stemErrorMsg = null;
  let stemIsPlaying = false;
  let stemCurrentTime = 0;
  let stemDuration = 0;
  let stemAbortCtrl = null;

  function resetTrackProgressMax() {
    for (const key of Object.keys(trackProgressMax)) {
      delete trackProgressMax[key];
    }
  }

  function formatStemTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) return "0:00";
    const total = Math.floor(sec);
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${m}:${s.toString().padStart(2, "0")}`;
  }

  function releaseStemAudio() {
    if (stemAudio) {
      stemAudio.pause();
      stemAudio.removeAttribute("src");
      try { stemAudio.load(); } catch { /* ignore */ }
    }
    if (stemBlobUrl) {
      URL.revokeObjectURL(stemBlobUrl);
      stemBlobUrl = null;
    }
    stemIsPlaying = false;
    stemCurrentTime = 0;
    stemDuration = 0;
  }

  function updateStemPlayerUi() {
    if (!instrumentStemPlayerEl || instrumentStemPlayerEl.hidden) return;
    const playBtn = instrumentStemPlayerEl.querySelector("[data-stem-action='play']");
    const progressFill = instrumentStemPlayerEl.querySelector(".stemProgressFill");
    const progressTrack = instrumentStemPlayerEl.querySelector(".stemProgressTrack");
    const statusEl = instrumentStemPlayerEl.querySelector(".stemStatus");
    const isReady = stemLoadState === "ready";
    if (playBtn) {
      playBtn.disabled = !isReady;
      playBtn.innerHTML = stemIsPlaying
        ? '<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>'
        : '<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><polygon points="5,3 19,12 5,21"/></svg>';
      playBtn.setAttribute("aria-label", stemIsPlaying ? "일시정지" : "재생");
    }
    if (statusEl) {
      if (stemLoadState === "loading") statusEl.textContent = "불러오는 중…";
      else if (stemLoadState === "unavailable") statusEl.textContent = "스템 없음";
      else if (stemLoadState === "error") {
        if (stemErrorMsg && /로그인/i.test(stemErrorMsg)) statusEl.textContent = "로그인 필요";
        else statusEl.textContent = "재생 불가";
      } else if (stemLoadState === "ready")
        statusEl.textContent = `${formatStemTime(stemCurrentTime)} / ${formatStemTime(stemDuration)}`;
      else statusEl.textContent = "";
    }
    if (progressFill) {
      const ratio = stemDuration > 0 ? Math.min(1, stemCurrentTime / stemDuration) : 0;
      progressFill.style.width = `${ratio * 100}%`;
    }
    if (progressTrack) {
      progressTrack.disabled = !isReady;
    }
  }

  function clearStemPlayer() {
    if (stemAbortCtrl) {
      stemAbortCtrl.abort();
      stemAbortCtrl = null;
    }
    releaseStemAudio();
    stemLoadState = "idle";
    stemErrorMsg = null;
    if (instrumentStemPlayerEl) {
      instrumentStemPlayerEl.hidden = true;
      instrumentStemPlayerEl.replaceChildren();
    }
  }

  function buildStemAudio() {
    if (stemAudio) return;
    stemAudio = document.createElement("audio");
    stemAudio.preload = "auto";
    stemAudio.addEventListener("play", () => { stemIsPlaying = true; updateStemPlayerUi(); });
    stemAudio.addEventListener("pause", () => { stemIsPlaying = false; updateStemPlayerUi(); });
    stemAudio.addEventListener("ended", () => { stemIsPlaying = false; updateStemPlayerUi(); });
    stemAudio.addEventListener("timeupdate", () => {
      stemCurrentTime = stemAudio.currentTime;
      updateStemPlayerUi();
    });
    stemAudio.addEventListener("loadedmetadata", () => {
      stemDuration = stemAudio.duration;
      updateStemPlayerUi();
    });
    stemAudio.addEventListener("error", () => {
      const code = stemAudio.error?.code;
      const msg = stemAudio.error?.message || `MediaError ${code}`;
      console.error("[Bandi Stem] audio element error:", code, msg);
      if (stemLoadState === "ready" || stemLoadState === "loading") {
        stemLoadState = "error";
        stemErrorMsg = msg;
        updateStemPlayerUi();
      }
    });
  }

  function buildStemPlayerDom(label) {
    const wrap = document.createElement("div");
    wrap.className = "instrumentStemPlayer";

    const playBtn = document.createElement("button");
    playBtn.type = "button";
    playBtn.className = "stemPlayBtn";
    playBtn.setAttribute("data-stem-action", "play");
    playBtn.setAttribute("aria-label", "재생");
    playBtn.disabled = true;
    playBtn.innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><polygon points="5,3 19,12 5,21"/></svg>';
    playBtn.addEventListener("click", () => {
      if (!stemAudio || stemLoadState !== "ready") return;
      if (stemAudio.paused) {
        stemAudio.play().catch(() => { stemIsPlaying = false; updateStemPlayerUi(); });
      } else {
        stemAudio.pause();
      }
    });

    const main = document.createElement("div");
    main.className = "stemMain";

    const topRow = document.createElement("div");
    topRow.className = "stemTopRow";
    const labelEl = document.createElement("span");
    labelEl.className = "stemLabel";
    labelEl.textContent = `${label} 스템`;
    const statusEl = document.createElement("span");
    statusEl.className = "stemStatus";
    topRow.append(labelEl, statusEl);

    const progressTrack = document.createElement("button");
    progressTrack.type = "button";
    progressTrack.className = "stemProgressTrack";
    progressTrack.setAttribute("aria-label", "재생 위치");
    progressTrack.disabled = true;
    progressTrack.addEventListener("click", (e) => {
      if (!stemAudio || stemLoadState !== "ready" || stemDuration <= 0) return;
      const rect = progressTrack.getBoundingClientRect();
      if (rect.width <= 0) return;
      const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
      stemAudio.currentTime = ratio * stemDuration;
      stemCurrentTime = stemAudio.currentTime;
      updateStemPlayerUi();
    });
    const progressFill = document.createElement("span");
    progressFill.className = "stemProgressFill";
    progressTrack.appendChild(progressFill);

    main.append(topRow, progressTrack);
    wrap.append(playBtn, main);
    return wrap;
  }

  function fetchStemAudioViaPort({ jobId, outputKey, partType }) {
    return new Promise((resolve, reject) => {
      let port;
      try {
        port = chrome.runtime.connect({ name: "bandi-stem-audio" });
      } catch (e) {
        reject(e instanceof Error ? e : new Error(String(e)));
        return;
      }
      const chunks = [];
      let settled = false;
      function settle(result) {
        if (settled) return;
        settled = true;
        try { port.disconnect(); } catch {}
        resolve(result);
      }
      port.onMessage.addListener((msg) => {
        if (msg.type === "chunk") {
          const binaryStr = atob(msg.base64);
          const bytes = new Uint8Array(binaryStr.length);
          for (let i = 0; i < binaryStr.length; i++) bytes[i] = binaryStr.charCodeAt(i);
          chunks.push(bytes);
          try { port.postMessage({ type: "ack" }); } catch {}
        } else if (msg.type === "done") {
          settle({ ok: true, chunks, mimeType: msg.mimeType });
        } else if (msg.type === "error") {
          settle({ ok: false, error: msg.error, unavailable: msg.unavailable });
        }
      });
      port.onDisconnect.addListener(() => {
        if (!settled) {
          const err = chrome.runtime.lastError;
          reject(new Error(err?.message || "포트 연결이 끊어졌습니다."));
        }
      });
      port.postMessage({ jobId, outputKey: outputKey ?? undefined, partType: partType ?? undefined });
    });
  }

  async function renderStemPlayer({ jobId, outputKey, partType, label }) {
    if (!instrumentStemPlayerEl) return;
    if (!jobId || (!outputKey && !partType)) {
      instrumentStemPlayerEl.hidden = true;
      return;
    }

    instrumentStemPlayerEl.replaceChildren(buildStemPlayerDom(label || "이 파트"));
    instrumentStemPlayerEl.hidden = false;
    buildStemAudio();
    stemLoadState = "loading";
    updateStemPlayerUi();

    let cancelled = false;
    const prevAbort = stemAbortCtrl;
    stemAbortCtrl = { abort: () => { cancelled = true; } };
    if (prevAbort) prevAbort.abort();

    try {
      const res = await fetchStemAudioViaPort({ jobId, outputKey, partType });
      if (cancelled) return;

      if (!res?.ok) {
        stemErrorMsg = res?.error ?? null;
        console.error("[Bandi Stem] fetch failed:", stemErrorMsg ?? "(unavailable)");
        stemLoadState = res?.unavailable ? "unavailable" : "error";
        updateStemPlayerUi();
        return;
      }

      const blob = new Blob(res.chunks, { type: res.mimeType || "audio/mpeg" });
      console.log("[Bandi Stem] blob ready:", blob.size, "bytes, type:", blob.type, "chunks:", res.chunks.length);
      stemBlobUrl = URL.createObjectURL(blob);
      stemAudio.src = stemBlobUrl;
      stemAudio.load();
      stemLoadState = "ready";
      updateStemPlayerUi();
    } catch (err) {
      if (cancelled) return;
      stemErrorMsg = err instanceof Error ? err.message : String(err);
      console.error("[Bandi Stem] exception:", stemErrorMsg);
      stemLoadState = "error";
      updateStemPlayerUi();
    }
  }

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

  function getTabId() {
    return new Promise((resolve) => {
      try {
        chrome.tabs.getCurrent((tab) => {
          resolve(tab?.id ?? null);
        });
      } catch {
        resolve(null);
      }
    });
  }

  function rememberPageHref(hrefOverride) {
    BandiYoutubeRequestPanel.syncSourceUrlFromPage(hrefOverride);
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

  function isGeneratingSheet() {
    return generationUiActive;
  }

  function isJobCompleteWithResults() {
    return (
      BandiJobCoordinator.normalizeStatus(currentJobStatus) === "DONE" &&
      currentJobId != null
    );
  }

  function shouldExpandRing() {
    if (!flagRing) return false;
    if (panelOpen) return true;
    if (flagRing.classList.contains("flagRing--hover")) return true;
    if (isGeneratingSheet()) return true;
    if (isJobCompleteWithResults()) return true;
    return false;
  }

  function applyRingDimensions() {
    if (!flagRing) return;
    const peek = !shouldExpandRing();
    flagRing.classList.toggle("flagRing--peek", peek);
    if (peek) {
      const isIcon = flagHubMode === "icon";
      flagRing.style.width = `${isIcon ? ICON_PEEK_VISIBLE_PX : DUCK_PEEK_VISIBLE_PX}px`;
      flagRing.style.height = `${isIcon ? ICON_HUB_SIZE_PX : DUCK_HUB_HEIGHT_PX}px`;
      return;
    }
    const ringW = flagRing.dataset.ringW;
    const ringH = flagRing.dataset.ringH;
    if (ringW) flagRing.style.width = `${ringW}px`;
    if (ringH) flagRing.style.height = `${ringH}px`;
  }

  function layoutRingItems() {
    if (!flagRing) return;
    const isIcon = flagHubMode === "icon";
    const hubSize = isIcon ? ICON_HUB_SIZE_PX : DUCK_HUB_WIDTH_PX;
    const hubHeight = isIcon ? ICON_HUB_SIZE_PX : DUCK_HUB_HEIGHT_PX;
    const hubAnchor = isIcon ? ICON_HUB_SIZE_PX / 2 : DUCK_HUB_ANCHOR_PX;
    const itemSize = RING_ITEM_PX;
    const radius = RING_RADIUS_PX;
    const pad = RING_PAD_PX;
    /* 반원 중심(=허브) 기준 왼쪽 호: 위 → 왼 → 아래 */
    const startDeg = 92;
    const endDeg = 268;
    const bleed = RING_BLEED_PX;
    const ringW = pad * 2 + radius + hubSize;
    const ringH = Math.max(pad * 2 + radius * 2 + itemSize + bleed, hubHeight);
    const cx = ringW - pad - hubAnchor;
    const cy = pad + radius;

    flagRing.dataset.ringW = String(ringW);
    flagRing.dataset.ringH = String(ringH);
    flagRing.style.setProperty("--ring-center-x", `${cx}px`);
    flagRing.style.setProperty("--ring-center-y", `${cy}px`);
    flagRing.style.setProperty("--duck-peek-visible", `${DUCK_PEEK_VISIBLE_PX}px`);
    flagRing.style.setProperty("--duck-height", `${DUCK_HUB_HEIGHT_PX}px`);
    flagRing.style.setProperty("--icon-hub-size", `${ICON_HUB_SIZE_PX}px`);
    flagRing.style.setProperty("--icon-peek-visible", `${ICON_PEEK_VISIBLE_PX}px`);
    flagRing.style.setProperty("--ring-item", `${RING_ITEM_PX}px`);
    flagRing.style.setProperty("--ring-radius", `${RING_RADIUS_PX}px`);
    flagRing.style.setProperty("--ring-hub", `${DUCK_HUB_WIDTH_PX}px`);

    flagRing.style.setProperty("--hub-core-right", "0px");
    flagRing.style.setProperty(
      "--hub-core-bottom",
      `${Math.max(0, cy - hubHeight / 2).toFixed(1)}px`,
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
    applyRingDimensions();
  }

  function ringIntroDurationMs() {
    const total = INSTRUMENTS.length;
    const maxStaggerS =
      total <= 1 ? 0 : (total - 1) * RING_STAGGER_STEP_S;
    return Math.ceil(maxStaggerS * 1000 * RING_INTRO_STAGGER_RATIO) + RING_INTRO_EXTRA_MS;
  }

  function setRingIntro(active) {
    if (!flagRing) return;
    if (ringIntroTimer) {
      clearTimeout(ringIntroTimer);
      ringIntroTimer = null;
    }
    if (!active) {
      flagRing.classList.remove("flagRing--ring-intro");
      return;
    }
    flagRing.classList.add("flagRing--ring-intro");
    ringIntroTimer = setTimeout(() => {
      ringIntroTimer = null;
      flagRing?.classList.remove("flagRing--ring-intro");
    }, ringIntroDurationMs());
  }

  function setRingHover(active) {
    if (!flagRing) return;
    flagRing.classList.toggle("flagRing--hover", active);
    setRingIntro(active);
    applyRingDimensions();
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

  function syncHubDuckVisual() {
    if (!hubDuckImg || flagHubMode === "icon") return;
    const generating = isGeneratingSheet();
    const nextSrc = extUrl(generating ? DUCK_GENERATING_ASSET : DUCK_HUB_ASSET);
    if (hubDuckImg.getAttribute("src") !== nextSrc) {
      hubDuckImg.src = nextSrc;
    }
    if (hubDuckWrap) {
      hubDuckWrap.classList.toggle("flagRingHubDuck--generating", generating);
    }
    hubDuckImg.classList.toggle("flagRingHubDuck__img--generating", generating);
  }

  function updateInstrumentTabsVisibility() {
    const generating = isGeneratingSheet();
    const complete = isJobCompleteWithResults();
    if (flagRing) {
      flagRing.classList.toggle("flagRing--generating", generating);
      flagRing.classList.toggle("flagRing--complete", complete);
    }
    syncHubDuckVisual();
    if (flagRingArc) {
      const hideArc =
        (panelOpen && activeTabId === "main") ||
        (!panelOpen && !shouldExpandRing());
      flagRingArc.setAttribute("aria-hidden", hideArc ? "true" : "false");
    }
    for (const inst of INSTRUMENTS) {
      const el = instrumentTabEls[inst.id];
      if (!el?.btn) continue;
      el.btn.tabIndex = 0;
      el.btn.setAttribute("aria-hidden", "false");
    }
    applyRingDimensions();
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
    currentJobStage = null;
    currentJobProgressMax = 0;
    currentJobWrappingUp = false;
    jobStartedAtMs = null;
    lastJobPollTick = null;
    resetTrackProgressMax();
    initTrackStatesIdle();
  }

  let currentJobStage = null;
  let currentJobProgressMax = 0;
  let currentJobWrappingUp = false;

  function getJobProgressContext() {
    const elapsedSec =
      typeof jobStartedAtMs === "number" && jobStartedAtMs > 0
        ? Math.max(0, Math.floor((Date.now() - jobStartedAtMs) / 1000))
        : 0;
    return {
      elapsedSec,
      pollTick: lastJobPollTick,
      pipelineStage: currentJobStage,
      progressMax: currentJobProgressMax,
      wrappingUp: currentJobWrappingUp,
      overallJobInProgress: BandiJobCoordinator.isJobInProgress(
        currentJobStatus,
        trackStates,
        { wrappingUp: currentJobWrappingUp },
      ),
    };
  }

  function getTrackView(instId, status) {
    const state = trackStates[instId] || {};
    const normalized = BandiJobCoordinator.normalizeStatus(status);
    const view = BandiJobCoordinator.getTrackView(instId, status, {
      ...getJobProgressContext(),
      pipelineStage: state.pipelineStage || currentJobStage,
      progressMax: trackProgressMax[instId] || 0,
    });
    if (BandiJobCoordinator.IN_PROGRESS_STATUSES.includes(normalized)) {
      trackProgressMax[instId] = view.progress;
    } else if (normalized === "DONE") {
      trackProgressMax[instId] = currentJobWrappingUp
        ? view.progress
        : Math.min(84, view.progress);
    } else {
      trackProgressMax[instId] = 0;
    }
    return view;
  }

  function refreshInProgressBars() {
    if (
      !BandiJobCoordinator.isJobInProgress(currentJobStatus, trackStates, {
        wrappingUp: currentJobWrappingUp,
      })
    )
      return;
    renderAllInstrumentTabs();
    if (typeof BandiYoutubeRequestPanel?.refreshInProgressDisplay === "function") {
      BandiYoutubeRequestPanel.refreshInProgressDisplay();
    }
    if (activeTabId && activeTabId !== "main") {
      renderInstrumentPanel(activeTabId);
    }
  }

  function startProgressAnimation() {
    stopProgressAnimation();
    progressAnimTimer = setInterval(refreshInProgressBars, 1400);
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
    const working = BandiJobCoordinator.isJobInProgress(state.status, trackStates, {
      wrappingUp: currentJobWrappingUp,
    });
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
    if (flagHubMode !== "icon") {
      hubCoreEl.style.setProperty("--progress", "0");
      hubCoreEl.classList.remove("flagRingHubCore--progress");
      hubCoreEl.style.removeProperty("--progress-color");
      return;
    }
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

  function canPreviewInstrument(instId) {
    const state = trackStates[instId] || { status: "IDLE" };
    if (state.status === "FAILED") {
      return false;
    }
    if (
      BandiJobCoordinator.isJobInProgress(currentJobStatus, trackStates)
    ) {
      return false;
    }
    return true;
  }

  function setInstrumentViewerLink(viewerUrl, webBase) {
    if (!instrumentPreviewActionsEl) return;
    instrumentPreviewActionsEl.replaceChildren();
    const url = String(viewerUrl ?? "").trim();
    const home = String(webBase ?? "https://bandi.io.kr").replace(/\/$/, "");
    const link = document.createElement("a");
    link.className = "instrumentPreviewViewerLink";
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = "뷰어에서 보기";
    if (url) {
      link.href = url;
      link.setAttribute("aria-label", "Bandi 웹 뷰어에서 이 악보 열기");
    } else {
      link.href = home;
      link.classList.add("instrumentPreviewViewerLink--muted");
      link.setAttribute(
        "aria-label",
        "내 악보에 저장된 뒤 뷰어에서 열 수 있습니다. Bandi 홈으로 이동",
      );
      link.title = "내 악보에 저장된 파트는 홈에서 열 수 있습니다.";
    }
    instrumentPreviewActionsEl.appendChild(link);
    instrumentPreviewActionsEl.hidden = false;
  }

  function clearInstrumentViewerLink() {
    if (!instrumentPreviewActionsEl) return;
    instrumentPreviewActionsEl.replaceChildren();
    instrumentPreviewActionsEl.hidden = true;
  }

  async function loadInstrumentPreview(instId) {
    if (!instrumentPreviewEl) return;
    previewInstrumentId = instId;
    BandiInstrumentPdfPreview.cancel();
    clearInstrumentViewerLink();
    clearStemPlayer();

    if (!canPreviewInstrument(instId)) {
      BandiInstrumentPdfPreview.clear(instrumentPreviewEl);
      instrumentPreviewEl.hidden = true;
      return;
    }

    instrumentPreviewEl.hidden = false;
    try {
      const res = await sendExtensionMessage("BANDI_RESOLVE_INSTRUMENT_PREVIEW", {
        instrumentId: instId,
      });
      if (previewInstrumentId !== instId) return;
      if (!res?.ok || (!res.pdfBytes?.length && !res.pdfUrl)) {
        BandiInstrumentPdfPreview.clear(instrumentPreviewEl);
        clearInstrumentViewerLink();
        const err = res?.error || "미리보기를 불러올 수 없습니다.";
        const msg = document.createElement("p");
        msg.className = "instrumentPreviewMessage";
        msg.textContent = err;
        instrumentPreviewEl.replaceChildren(msg);
        return;
      }
      await BandiInstrumentPdfPreview.renderFirstPage(instrumentPreviewEl, {
        pdfBytes: res.pdfBytes,
        pdfUrl: res.pdfUrl,
        headers: res.headers,
      });
      if (previewInstrumentId !== instId) return;
      setInstrumentViewerLink(res.viewerUrl, res.webBase);
      const inst = INSTRUMENTS.find((i) => i.id === instId);
      void renderStemPlayer({
        jobId: res.jobId,
        outputKey: res.outputKey,
        partType: res.partType,
        label: inst?.label || instId,
      });
    } catch (error) {
      if (previewInstrumentId !== instId) return;
      const msg = error instanceof Error ? error.message : String(error);
      BandiInstrumentPdfPreview.clear(instrumentPreviewEl);
      clearInstrumentViewerLink();
      const el = document.createElement("p");
      el.className = "instrumentPreviewMessage";
      el.textContent = `미리보기 실패: ${msg}`;
      instrumentPreviewEl.replaceChildren(el);
    }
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
    if (instrumentPanelWrap) {
      instrumentPanelWrap.classList.toggle("isError", state.status === "FAILED");
      instrumentPanelWrap.classList.toggle(
        "flagPanel--instrument-preview",
        canPreviewInstrument(instId),
      );
    }
    if (!instrumentStatusEl) return;
    if (canPreviewInstrument(instId)) {
      instrumentStatusEl.textContent = "완료된 악보 미리보기";
      void loadInstrumentPreview(instId);
      return;
    }
    if (instrumentPreviewEl) {
      BandiInstrumentPdfPreview.cancel();
      instrumentPreviewEl.hidden = true;
      BandiInstrumentPdfPreview.clear(instrumentPreviewEl);
      clearInstrumentViewerLink();
      clearStemPlayer();
    }
    if (state.status === "FAILED") {
      instrumentStatusEl.textContent = state.errorMessage
        ? BandiJobCoordinator.formatJobMessage(state.errorMessage)
        : "악보 생성에 실패했습니다.";
    } else {
      instrumentStatusEl.textContent = view.text;
    }
  }

  function applyPanelUi() {
    if (!hostEl || !flagRoot) return;
    hostEl.dataset.expanded = panelOpen ? "1" : "0";
    flagRoot.classList.toggle("is-expanded", panelOpen);
    if (flagRing) {
      const instrumentPanelOpen =
        panelOpen && activeTabId !== "main" && activeTabId != null;
      flagRing.classList.toggle("flagRing--expanded", panelOpen);
      flagRing.classList.toggle("flagRing--instrument-panel", instrumentPanelOpen);
    }
    if (panelOpen && activeTabId === "main") {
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
    if (panelOpen && activeTabId && activeTabId !== "main") {
      renderInstrumentPanel(activeTabId);
    }
  }

  function openTab(tabId) {
    if (tabId === "main") {
      BandiYoutubeRequestPanel.openFromHub();
      return;
    }
    if (panelOpen && activeTabId === tabId) {
      panelOpen = false;
      activeTabId = null;
      applyPanelUi();
      return;
    }
    activeTabId = tabId;
    panelOpen = true;
    applyPanelUi();
    renderInstrumentPanel(tabId);
  }

  function closePanel() {
    panelOpen = false;
    activeTabId = null;
    previewInstrumentId = null;
    BandiInstrumentPdfPreview.cancel();
    clearStemPlayer();
    applyPanelUi();
  }

  async function loadAppearanceSettings() {
    const defaults = S?.syncDefaults() ?? {
      flagHubMode: "duck",
    };
    const stored = await storageSyncGet(defaults);
    flagHubMode = S?.normalizeHubMode(stored.flagHubMode) ?? "duck";
    applyHubAppearance();
  }

  function applyHubAppearance() {
    const isIcon = flagHubMode === "icon";
    if (hubCoreEl) {
      hubCoreEl.classList.toggle("flagRingHubCore--icon", isIcon);
      hubCoreEl.classList.toggle("flagRingHubCore--duck", !isIcon);
    }
    if (flagRing) {
      flagRing.classList.toggle("flagRing--hub-icon", isIcon);
      flagRing.classList.toggle("flagRing--hub-duck", !isIcon);
    }
    if (hubDuckWrap) hubDuckWrap.hidden = isIcon;
    if (hubIconDiscWrap) hubIconDiscWrap.hidden = !isIcon;
    if (mainTabBtn) {
      mainTabBtn.classList.toggle("flagRingHub--icon", isIcon);
      mainTabBtn.classList.toggle("flagRingHub--duck", !isIcon);
    }
    layoutRingItems();
    updateHubAverageProgress();
    syncHubDuckVisual();
  }

  async function syncJobStateFromStorage() {
    await BandiYoutubeRequestPanel.syncJobStateFromStorage();
  }

  async function refreshPanelState() {
    if (!isExtensionAlive()) {
      BandiYoutubeRequestPanel.showReloadNotice(true);
      return;
    }
    await loadAppearanceSettings();
    await BandiYoutubeRequestPanel.refreshPanelState();
  }

  function bindRequestPanel() {
    BandiYoutubeRequestPanel.bind({
      logoUrl: LOGO_URL,
      iconUrl: ICON_URL,
      hubProgressColor: HUB_PROGRESS_COLOR,
      getWatchUrl,
      getTabId,
      getLastHref: () => lastHref,
      setLastHref: (href) => {
        lastHref = href;
      },
      sendExtensionMessage,
      storageLocalGet,
      storageLocalRemove,
      storageSyncGet,
      isExtensionAlive,
      pingExtension,
      getInstruments: () => INSTRUMENTS,
      getCurrentJobId: () => currentJobId,
      setCurrentJobId: (id) => {
        currentJobId = id;
      },
      getCurrentJobTitle: () => currentJobTitle,
      setCurrentJobTitle: (title) => {
        currentJobTitle = title;
      },
      getCurrentJobStatus: () => currentJobStatus,
      setCurrentJobStatus: (status) => {
        currentJobStatus = status;
      },
      getCurrentJobStage: () => currentJobStage,
      setCurrentJobStage: (stage) => {
        currentJobStage = stage ? String(stage) : null;
      },
      setCurrentJobProgressMax: (value) => {
        currentJobProgressMax =
          typeof value === "number" && Number.isFinite(value) ? Math.max(0, value) : 0;
      },
      getCurrentJobProgressMax: () => currentJobProgressMax,
      getCurrentJobWrappingUp: () => currentJobWrappingUp,
      setCurrentJobWrappingUp: (value) => {
        currentJobWrappingUp = Boolean(value);
      },
      getTrackStates: () => trackStates,
      setTrackStatesFromStorage: (tracks) => {
        trackStates =
          tracks && typeof tracks === "object"
            ? tracks
            : BandiJobCoordinator.buildInitialJobTracks();
      },
      setTrackStatus: (instId, state) => {
        trackStates[instId] = state;
      },
      getJobStartedAtMs: () => jobStartedAtMs,
      setJobStartedAtMs: (ms) => {
        jobStartedAtMs = ms;
      },
      getLastJobPollTick: () => lastJobPollTick,
      setLastJobPollTick: (tick) => {
        lastJobPollTick = tick;
      },
      isGenerationUiActive: () => generationUiActive,
      setGenerationUiActive: (active) => {
        generationUiActive = active;
      },
      finishSheetGeneration,
      startProgressAnimation,
      stopProgressAnimation,
      onAfterJobSync: () => {
        updateInstrumentTabsVisibility();
        renderAllInstrumentTabs();
        if (panelOpen && activeTabId && activeTabId !== "main") {
          renderInstrumentPanel(activeTabId);
        }
      },
      openMainPanel: () => {
        if (panelOpen && activeTabId === "main") {
          panelOpen = false;
          activeTabId = null;
          applyPanelUi();
          return;
        }
        activeTabId = "main";
        panelOpen = true;
        applyPanelUi();
      },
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
    BandiYoutubeRequestPanel.build(mainPanelWrap);

    instrumentPanelWrap = document.createElement("div");
    instrumentPanelWrap.className = "flagPanel flagPanel--instrument";

    const instrumentShell = document.createElement("main");
    instrumentShell.className = "shell shell--instrument";
    instrumentTitleEl = document.createElement("h2");
    instrumentTitleEl.className = "instrumentTitle";
    instrumentStatusEl = document.createElement("p");
    instrumentStatusEl.className = "instrumentStatus";
    const instrumentPreviewStack = document.createElement("div");
    instrumentPreviewStack.className = "instrumentPreviewStack";
    instrumentPreviewEl = document.createElement("div");
    instrumentPreviewEl.className = "instrumentPreview";
    instrumentPreviewEl.hidden = true;
    instrumentPreviewActionsEl = document.createElement("div");
    instrumentPreviewActionsEl.className = "instrumentPreviewActions";
    instrumentPreviewActionsEl.hidden = true;
    instrumentStemPlayerEl = document.createElement("div");
    instrumentStemPlayerEl.className = "instrumentStemPlayerWrap";
    instrumentStemPlayerEl.hidden = true;
    instrumentPreviewStack.append(instrumentPreviewEl, instrumentStemPlayerEl, instrumentPreviewActionsEl);
    instrumentShell.append(instrumentTitleEl, instrumentStatusEl, instrumentPreviewStack);
    instrumentPanelWrap.appendChild(instrumentShell);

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
    hubDuckWrap = document.createElement("span");
    hubDuckWrap.className = "flagRingHubDuck";
    hubDuckImg = document.createElement("img");
    hubDuckImg.className = "flagRingHubDuck__img";
    hubDuckImg.alt = "";
    hubDuckImg.draggable = false;
    hubDuckImg.src = extUrl(DUCK_HUB_ASSET);
    hubDuckWrap.appendChild(hubDuckImg);
    const duckGifPreload = new Image();
    duckGifPreload.src = extUrl(DUCK_GENERATING_ASSET);

    hubIconDiscWrap = document.createElement("span");
    hubIconDiscWrap.className = "flagRingHubIconDisc";
    hubIconDiscWrap.hidden = true;
    const hubIconBg = document.createElement("span");
    hubIconBg.className = "flagRingHubIconDisc__bg";
    hubIconBg.setAttribute("aria-hidden", "true");
    hubIconLogoImg = document.createElement("img");
    hubIconLogoImg.className = "flagRingHubIconDisc__logo";
    hubIconLogoImg.alt = "Bandi";
    hubIconLogoImg.draggable = false;
    hubIconLogoImg.src = extUrl(ICON_HUB_LOGO_ASSET);
    hubIconLogoImg.addEventListener(
      "error",
      () => {
        hubIconLogoImg.src = extUrl(ICON_HUB_FALLBACK_ASSET);
        hubIconLogoImg.classList.add("flagRingHubIconDisc__logo--fallback");
      },
      { once: true },
    );
    hubIconDiscWrap.append(hubIconBg, hubIconLogoImg);

    mainTabBtn.append(hubDuckWrap, hubIconDiscWrap);
    mainTabBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      BandiYoutubeRequestPanel.openFromHub();
    });
    hubCoreEl.append(hubProgressEl, mainTabBtn);
    flagRing.append(flagRingArc, hubCoreEl);
    bindRingHover();
    applyHubAppearance();

    flagRoot.append(mainPanelWrap, instrumentPanelWrap, flagRing);
    shadow.appendChild(flagRoot);
    mountHost();
    window[INIT_GUARD_KEY] = SCRIPT_VERSION;

    instrumentShell.addEventListener("click", (e) => e.stopPropagation());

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
    rememberPageHref();
    setupStorageListeners();
    void refreshPanelState();
  }

  function setupStorageListeners() {
    if (!isExtensionAlive()) return;
    try {
      chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName === "sync") {
          const hubModeKey = S?.SYNC_KEYS.flagHubMode ?? "flagHubMode";
          if (changes[hubModeKey]) {
            void loadAppearanceSettings();
          }
        }
        if (areaName === "local") {
          const K = BandiJobCoordinator.STORAGE_KEYS;
          if (
            changes[K.activeJobId] ||
            changes[K.activeJobTracks] ||
            changes[K.activeJobUrl] ||
            changes[K.activeJobStatus] ||
            changes[K.activeJobStage] ||
            changes[K.activeJobProgressMax] ||
            changes[K.activeJobMessage] ||
            changes[K.activeJobCancelled] ||
            changes[K.activeJobPollTick] ||
            changes[K.activeJobTitle] ||
            changes[K.activeJobOutputs]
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
    const liveNow = BandiJobCoordinator.normalizeJobUrl(getWatchUrl());
    const fromEvent =
      typeof nextHref === "string" && nextHref.length > 0
        ? BandiJobCoordinator.normalizeJobUrl(nextHref)
        : "";
    const href = BandiJobCoordinator.isAcceptableJobUrl(fromEvent)
      ? fromEvent
      : liveNow;
    if (!href || href === lastHref) {
      return;
    }
    rememberPageHref(href);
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
    bindRequestPanel();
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
