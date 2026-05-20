/**
 * YouTube 악보 요청 패널 — Chrome 확장 팝업(설정)과 분리
 */
var BandiYoutubeRequestPanel = (function () {
  /** @type {import('./youtube-request-panel').RequestPanelBridge | null} */
  let bridge = null;

  const refs = {
    reloadNoticeEl: null,
    sourceUrlInput: null,
    useCurrentTabBtn: null,
    submitJobBtn: null,
    jobPanel: null,
    jobLabel: null,
    jobMeta: null,
    progressBar: null,
    statusText: null,
    refreshStatusBtn: null,
    cancelJobBtn: null,
    dismissJobBtn: null,
    downloadPdfBtn: null,
    requestShell: null,
  };

  let submitting = false;

  function bind(nextBridge) {
    bridge = nextBridge;
  }

  function bindLogo(img) {
    if (!bridge) return;
    img.src = bridge.logoUrl;
    img.addEventListener(
      "error",
      () => {
        img.src = bridge.iconUrl;
        img.classList.add("flagRingHubLogo--fallback");
      },
      { once: true },
    );
  }

  function syncSourceUrlFromPage(hrefOverride) {
    if (!refs.sourceUrlInput || !bridge) return;
    const href = BandiJobCoordinator.normalizeJobUrl(
      typeof hrefOverride === "string" && hrefOverride.length > 0
        ? hrefOverride
        : bridge.getWatchUrl(),
    );
    if (!BandiJobCoordinator.isAcceptableJobUrl(href)) {
      return;
    }
    bridge.setLastHref(href);
    refs.sourceUrlInput.value = href;
    BandiJobCoordinator.rememberYouTubePageTitle();
  }

  function showReloadNotice(visible) {
    if (refs.reloadNoticeEl) refs.reloadNoticeEl.hidden = !visible;
  }

  function setSubmitDisabled(disabled) {
    if (!refs.submitJobBtn) return;
    refs.submitJobBtn.disabled = disabled;
    refs.useCurrentTabBtn.disabled = disabled;
    refs.refreshStatusBtn.disabled =
      disabled || bridge?.getCurrentJobId() == null;
  }

  function updateDismissJobButton(status) {
    const normalized = BandiJobCoordinator.normalizeStatus(status);
    const terminal = BandiJobCoordinator.TERMINAL_STATUSES.includes(normalized);
    if (refs.dismissJobBtn) refs.dismissJobBtn.hidden = !terminal;
    if (refs.downloadPdfBtn) refs.downloadPdfBtn.hidden = normalized !== "DONE";
  }

  function updateCancelJobButton(status) {
    if (!refs.cancelJobBtn || !bridge) return;
    const normalized = BandiJobCoordinator.normalizeStatus(status);
    refs.cancelJobBtn.hidden =
      bridge.getCurrentJobId() == null ||
      BandiJobCoordinator.TERMINAL_STATUSES.includes(normalized) ||
      !BandiJobCoordinator.isJobInProgress(normalized, bridge.getTrackStates());
  }

  function jobElapsedSec() {
    const K = BandiJobCoordinator.STORAGE_KEYS;
    return bridge.storageLocalGet({ [K.activeJobStartedAt]: null }).then((local) => {
      const started = local[K.activeJobStartedAt];
      if (typeof started !== "number" || started <= 0) return undefined;
      return Math.max(0, Math.floor((Date.now() - started) / 1000));
    });
  }

  async function renderJob(status, details = {}) {
    if (!refs.jobPanel || !bridge) return;
    const normalized = BandiJobCoordinator.normalizeStatus(status);
    const K = BandiJobCoordinator.STORAGE_KEYS;
    const wrapLocal =
      details.wrappingUp != null
        ? { [K.activeJobWrappingUp]: details.wrappingUp }
        : await bridge.storageLocalGet({ [K.activeJobWrappingUp]: null });
    const wrappingUp = Boolean(
      details.wrappingUp ?? wrapLocal[K.activeJobWrappingUp],
    );
    if (typeof bridge.setCurrentJobWrappingUp === "function") {
      bridge.setCurrentJobWrappingUp(wrappingUp);
    }
    const inProgress = BandiJobCoordinator.isJobInProgress(
      normalized,
      bridge.getTrackStates(),
      { wrappingUp },
    );

    let elapsedSec = details.elapsedSec;
    if (
      elapsedSec == null &&
      inProgress
    ) {
      elapsedSec = await jobElapsedSec();
    }

    const pipelineStage =
      details.pipelineStage != null
        ? details.pipelineStage
        : typeof bridge.getCurrentJobStage === "function"
          ? bridge.getCurrentJobStage()
          : null;

    let progressMax =
      typeof details.progressMax === "number"
        ? details.progressMax
        : typeof bridge.getCurrentJobProgressMax === "function"
          ? bridge.getCurrentJobProgressMax()
          : 0;

    const view = BandiJobCoordinator.getJobView(status, {
      ...details,
      elapsedSec,
      pollTick: bridge.getLastJobPollTick(),
      pipelineStage,
      progressMax,
      wrappingUp,
    });

    let displayProgress = view.progress;
    if (inProgress) {
      displayProgress = BandiJobCoordinator.clampInProgressProgress(
        view.progress,
        progressMax,
      );
      if (typeof bridge.setCurrentJobProgressMax === "function") {
        bridge.setCurrentJobProgressMax(displayProgress);
      }
    }

    updateDismissJobButton(status);
    updateCancelJobButton(status);
    refs.jobPanel.hidden = false;
    refs.jobPanel.classList.toggle("isError", status === "FAILED");
    refs.jobLabel.textContent = view.label;
    refs.jobMeta.textContent = BandiJobCoordinator.formatJobMetaLabel(
      bridge.getCurrentJobId(),
      bridge.getCurrentJobTitle(),
    );
    if (refs.progressBar) {
      refs.progressBar.style.width = `${displayProgress}%`;
      refs.progressBar.style.background = bridge.hubProgressColor;
    }
    if (refs.statusText) refs.statusText.textContent = view.text;
  }

  async function requestJobPdfDownload(force = false) {
    if (!bridge || bridge.getCurrentJobId() == null) return null;
    try {
      return await bridge.sendExtensionMessage("BANDI_DOWNLOAD_JOB_PDF", {
        jobId: bridge.getCurrentJobId(),
        force,
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      await renderJob("DONE", { message: `다운로드 실패: ${msg}` });
      return { ok: false, error: msg };
    }
  }

  async function cancelActiveJob() {
    if (!bridge) return;
    const K = BandiJobCoordinator.STORAGE_KEYS;
    const stored = await bridge.storageLocalGet({ [K.activeJobId]: null });
    const jobId = bridge.getCurrentJobId() ?? stored[K.activeJobId];
    if (jobId == null || refs.cancelJobBtn?.disabled) return;

    bridge.stopProgressAnimation();
    refs.cancelJobBtn.disabled = true;
    const prevLabel = refs.cancelJobBtn.textContent;
    refs.cancelJobBtn.textContent = "중단 중…";
    try {
      const res = await bridge.sendExtensionMessage("BANDI_CANCEL_JOB");
      if (!res?.ok) {
        await renderJob(bridge.getCurrentJobStatus() || "FAILED", {
          message: res?.error || "작업 중단에 실패했습니다.",
        });
        return;
      }
      bridge.setCurrentJobId(jobId);
      bridge.setGenerationUiActive(false);
      bridge.onAfterJobSync();
      await syncJobStateFromStorage();
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      await renderJob(bridge.getCurrentJobStatus() || "FAILED", { message: msg });
    } finally {
      refs.cancelJobBtn.textContent = prevLabel;
      refs.cancelJobBtn.disabled = bridge.getCurrentJobId() == null;
    }
  }

  async function dismissActiveJob() {
    if (!bridge) return;
    try {
      const res = await bridge.sendExtensionMessage("BANDI_CLEAR_ACTIVE_JOB");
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

  async function clearActiveJobLocally() {
    if (!bridge) return;
    await bridge.storageLocalRemove(BandiJobCoordinator.JOB_LOCAL_KEYS);
    bridge.finishSheetGeneration();
    if (refs.jobPanel) refs.jobPanel.hidden = true;
    updateDismissJobButton("IDLE");
    updateCancelJobButton("IDLE");
    syncSourceUrlFromPage();
    setSubmitDisabled(false);
  }

  async function refreshActiveJobStatus() {
    if (!refs.refreshStatusBtn || !bridge) return;
    const prevLabel = refs.refreshStatusBtn.textContent;
    refs.refreshStatusBtn.disabled = true;
    refs.refreshStatusBtn.textContent = "확인 중…";
    try {
      const res = await bridge.sendExtensionMessage("BANDI_FORCE_POLL_JOB");
      if (res?.ok === false) {
        throw new Error(res.error || "상태 조회에 실패했습니다.");
      }
      await syncJobStateFromStorage();
    } catch (error) {
      if (refs.jobPanel) {
        refs.jobPanel.hidden = false;
        const msg = error instanceof Error ? error.message : String(error);
        await renderJob(bridge.getCurrentJobStatus() || "FAILED", {
          message: `새로고침 실패: ${msg}`,
        });
      }
    } finally {
      refs.refreshStatusBtn.textContent = prevLabel;
      refs.refreshStatusBtn.disabled = bridge.getCurrentJobId() == null;
    }
  }

  async function submitJob() {
    if (!bridge || submitting) return;
    if (!bridge.isExtensionAlive()) {
      showReloadNotice(true);
      return;
    }

    const rawInput = refs.sourceUrlInput.value.trim();
    const sourceUrl = rawInput
      ? BandiJobCoordinator.normalizeJobUrl(rawInput)
      : BandiJobCoordinator.getPanelJobUrl();
    if (!sourceUrl) {
      refs.jobPanel.hidden = false;
      void renderJob("FAILED", { message: "음악 URL을 입력해 주세요." });
      return;
    }
    if (
      !BandiJobCoordinator.isAcceptableJobUrl(sourceUrl) ||
      !BandiJobCoordinator.extractYoutubeVideoId(sourceUrl)
    ) {
      refs.jobPanel.hidden = false;
      void renderJob("FAILED", {
        message:
          "유튜브 영상 주소(watch?v=… 또는 shorts)가 필요합니다. 홈·목록 페이지 URL은 사용할 수 없습니다.",
      });
      return;
    }

    let panelTitle = "";
    try {
      const titleRes = await bridge.sendExtensionMessage("BANDI_RESOLVE_TITLE_FOR_URL", {
        url: sourceUrl,
        tabId:
          typeof bridge.getTabId === "function" ? await bridge.getTabId() : undefined,
      });
      if (titleRes?.ok && typeof titleRes.title === "string") {
        panelTitle = titleRes.title.trim();
      }
    } catch {
      // oEmbed·탭 조회 실패 시 제목 없이 생성 (백엔드·UI 폴백)
    }
    if (panelTitle) {
      const videoId = BandiJobCoordinator.extractYoutubeVideoId(sourceUrl);
      if (videoId) {
        BandiJobCoordinator.cacheTitleForVideoId(videoId, panelTitle);
      }
    }

    submitting = true;
    setSubmitDisabled(true);
    bridge.setCurrentJobId(null);
    bridge.setCurrentJobTitle(panelTitle || null);
    bridge.setCurrentJobStatus("PENDING");
    bridge.setGenerationUiActive(true);
    bridge.setJobStartedAtMs(Date.now());
    bridge.setLastJobPollTick(Date.now());
    refs.jobPanel.hidden = false;
    for (const inst of bridge.getInstruments()) {
      bridge.setTrackStatus(inst.id, { status: "PENDING" });
    }
    bridge.onAfterJobSync();
    bridge.startProgressAnimation();
    void renderJob("PENDING", { message: "작업을 생성하고 있습니다." });

    const tabId =
      typeof bridge.getTabId === "function" ? await bridge.getTabId() : null;
    chrome.runtime.sendMessage(
      {
        type: "BANDI_CREATE_JOB",
        url: sourceUrl,
        title: panelTitle || undefined,
        tabId: tabId ?? undefined,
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
          bridge.finishSheetGeneration();
          void renderJob("FAILED", {
            message: response?.error || "요청에 실패했습니다.",
          });
          return;
        }

        bridge.setCurrentJobId(response.jobId ?? null);
        const responseTitle =
          typeof response.title === "string" ? response.title.trim() : "";
        if (responseTitle) {
          bridge.setCurrentJobTitle(responseTitle);
        }
        if (bridge.getCurrentJobId() == null) {
          bridge.finishSheetGeneration();
          void renderJob("PENDING", { message: "작업이 시작되었습니다." });
          return;
        }

        void syncJobStateFromStorage();
      },
    );
  }

  async function syncJobStateFromStorage() {
    if (!bridge) return;
    const K = BandiJobCoordinator.STORAGE_KEYS;
    const local = await bridge.storageLocalGet({
      [K.activeJobId]: null,
      [K.activeJobUrl]: null,
      [K.activeJobTracks]: null,
      [K.activeJobStatus]: null,
      [K.activeJobMessage]: null,
      [K.activeJobStartedAt]: null,
      [K.activeJobTitle]: null,
      [K.activeJobPollTick]: null,
      [K.activeJobStage]: null,
      [K.activeJobProgressMax]: 0,
      [K.activeJobWrappingUp]: null,
    });

    if (!local[K.activeJobId]) {
      if (submitting || bridge.isGenerationUiActive()) {
        return;
      }
      bridge.setCurrentJobId(null);
      bridge.setCurrentJobTitle(null);
      bridge.setCurrentJobStatus(null);
      if (typeof bridge.setCurrentJobStage === "function") {
        bridge.setCurrentJobStage(null);
      }
      if (refs.jobPanel) refs.jobPanel.hidden = true;
      bridge.finishSheetGeneration();
      syncSourceUrlFromPage();
      bridge.onAfterJobSync();
      return;
    }

    bridge.setCurrentJobId(local[K.activeJobId]);
    bridge.setCurrentJobTitle(local[K.activeJobTitle] || null);
    bridge.setTrackStatesFromStorage(local[K.activeJobTracks]);
    bridge.setCurrentJobStatus(local[K.activeJobStatus] || "PENDING");
    if (typeof bridge.setCurrentJobStage === "function") {
      bridge.setCurrentJobStage(local[K.activeJobStage] || null);
    }
    if (typeof bridge.setCurrentJobProgressMax === "function") {
      bridge.setCurrentJobProgressMax(
        typeof local[K.activeJobProgressMax] === "number"
          ? local[K.activeJobProgressMax]
          : 0,
      );
    }
    bridge.setJobStartedAtMs(
      typeof local[K.activeJobStartedAt] === "number"
        ? local[K.activeJobStartedAt]
        : null,
    );
    bridge.setLastJobPollTick(
      typeof local[K.activeJobPollTick] === "number"
        ? local[K.activeJobPollTick]
        : null,
    );
    const wrappingUp = Boolean(local[K.activeJobWrappingUp]);
    if (typeof bridge.setCurrentJobWrappingUp === "function") {
      bridge.setCurrentJobWrappingUp(wrappingUp);
    }
    bridge.setGenerationUiActive(
      BandiJobCoordinator.isJobInProgress(
        bridge.getCurrentJobStatus(),
        bridge.getTrackStates(),
        { wrappingUp },
      ),
    );

    const message = local[K.activeJobMessage] || undefined;
    if (refs.jobPanel) {
      refs.jobPanel.hidden = false;
      const elapsedSec =
        typeof local[K.activeJobStartedAt] === "number" &&
        local[K.activeJobStartedAt] > 0
          ? Math.max(
              0,
              Math.floor((Date.now() - local[K.activeJobStartedAt]) / 1000),
            )
          : undefined;
      await renderJob(bridge.getCurrentJobStatus(), {
        message,
        elapsedSec,
        pipelineStage: local[K.activeJobStage] || null,
        progressMax:
          typeof local[K.activeJobProgressMax] === "number"
            ? local[K.activeJobProgressMax]
            : 0,
        wrappingUp: Boolean(local[K.activeJobWrappingUp]),
      });
    }

    const status = bridge.getCurrentJobStatus();
    if (status === "FAILED") {
      bridge.setGenerationUiActive(false);
    } else if (status === "DONE" && !wrappingUp) {
      bridge.setGenerationUiActive(false);
      // 자동 다운로드·저장은 service worker handleJobCompleted 에서만 수행 (중복 방지)
    }

    if (
      BandiJobCoordinator.isJobInProgress(
        bridge.getCurrentJobStatus(),
        bridge.getTrackStates(),
        { wrappingUp },
      )
    ) {
      bridge.startProgressAnimation();
    } else {
      bridge.stopProgressAnimation();
    }

    syncSourceUrlFromPage();
    bridge.onAfterJobSync();
  }

  async function refreshPanelState() {
    if (!bridge) return;
    const alive = bridge.isExtensionAlive();
    showReloadNotice(!alive);
    syncSourceUrlFromPage();
    if (!alive) {
      setSubmitDisabled(false);
      return;
    }
    await syncJobStateFromStorage();
    setSubmitDisabled(false);
  }

  function openFromHub() {
    if (!bridge) return;
    bridge.openMainPanel();
    syncSourceUrlFromPage();
    bridge.pingExtension((alive) => {
      if (!alive) {
        showReloadNotice(true);
        return;
      }
      void syncJobStateFromStorage();
    });
  }

  function openSettingsPopup() {
    if (!bridge) return;
    if (!bridge.isExtensionAlive()) {
      showReloadNotice(true);
      return;
    }
    void bridge.sendExtensionMessage("BANDI_OPEN_POPUP").catch(() => {
      // 제스처 전달 실패 등 — 서비스 워커 폴백 창으로 열림
    });
  }

  function refreshInProgressDisplay() {
    if (!bridge || !refs.jobPanel || refs.jobPanel.hidden) return;
    const status = bridge.getCurrentJobStatus();
    const wrappingUp =
      typeof bridge.getCurrentJobWrappingUp === "function"
        ? bridge.getCurrentJobWrappingUp()
        : false;
    if (
      !status ||
      !BandiJobCoordinator.isJobInProgress(status, bridge.getTrackStates(), {
        wrappingUp,
      })
    ) {
      return;
    }
    const started = bridge.getJobStartedAtMs();
    const elapsedSec =
      typeof started === "number" && started > 0
        ? Math.max(0, Math.floor((Date.now() - started) / 1000))
        : undefined;
    void renderJob(status, {
      elapsedSec,
      pollTick: bridge.getLastJobPollTick(),
      pipelineStage:
        typeof bridge.getCurrentJobStage === "function"
          ? bridge.getCurrentJobStage()
          : null,
      progressMax:
        typeof bridge.getCurrentJobProgressMax === "function"
          ? bridge.getCurrentJobProgressMax()
          : 0,
      wrappingUp,
    });
  }

  function build(mainPanelWrap) {
    refs.requestShell = document.createElement("main");
    refs.requestShell.className = "shell";

    refs.reloadNoticeEl = document.createElement("p");
    refs.reloadNoticeEl.className = "reloadNotice";
    refs.reloadNoticeEl.hidden = true;
    refs.reloadNoticeEl.append(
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
    refs.reloadNoticeEl.append(document.createElement("br"), reloadPageBtn);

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
    refs.sourceUrlInput = document.createElement("textarea");
    refs.sourceUrlInput.rows = 3;
    refs.sourceUrlInput.spellcheck = false;
    refs.sourceUrlInput.placeholder = `https://www.youtube.com/watch?v=… (최대 ${Math.round(BandiJobCoordinator.MAX_JOB_DURATION_SECONDS / 60)}분)`;
    field.append(fieldLabel, refs.sourceUrlInput);

    const actions = document.createElement("div");
    actions.className = "actions";
    refs.useCurrentTabBtn = document.createElement("button");
    refs.useCurrentTabBtn.type = "button";
    refs.useCurrentTabBtn.className = "secondary";
    refs.useCurrentTabBtn.textContent = "현재 탭";
    refs.submitJobBtn = document.createElement("button");
    refs.submitJobBtn.type = "button";
    refs.submitJobBtn.className = "primary";
    refs.submitJobBtn.textContent = "전송";
    actions.append(refs.useCurrentTabBtn, refs.submitJobBtn);
    urlPanel.append(field, actions);

    refs.jobPanel = document.createElement("section");
    refs.jobPanel.className = "jobPanel";
    refs.jobPanel.hidden = true;

    const jobHeader = document.createElement("div");
    jobHeader.className = "jobHeader";
    refs.jobLabel = document.createElement("span");
    refs.jobLabel.textContent = "대기 중";
    refs.jobMeta = document.createElement("span");
    refs.jobMeta.textContent = "작업 -";
    jobHeader.append(refs.jobLabel, refs.jobMeta);

    const progressTrack = document.createElement("div");
    progressTrack.className = "progressTrack";
    progressTrack.setAttribute("aria-hidden", "true");
    refs.progressBar = document.createElement("div");
    refs.progressBar.className = "progressBar";
    progressTrack.appendChild(refs.progressBar);

    refs.statusText = document.createElement("p");
    refs.statusText.className = "statusText";
    refs.statusText.textContent = "준비됨";

    const jobActions = document.createElement("div");
    jobActions.className = "jobActions";
    refs.cancelJobBtn = document.createElement("button");
    refs.cancelJobBtn.type = "button";
    refs.cancelJobBtn.className = "linkButton linkButton--danger";
    refs.cancelJobBtn.textContent = "작업 중단";
    refs.cancelJobBtn.hidden = true;
    refs.refreshStatusBtn = document.createElement("button");
    refs.refreshStatusBtn.type = "button";
    refs.refreshStatusBtn.className = "linkButton";
    refs.refreshStatusBtn.textContent = "새로고침";
    refs.dismissJobBtn = document.createElement("button");
    refs.dismissJobBtn.type = "button";
    refs.dismissJobBtn.className = "linkButton";
    refs.dismissJobBtn.textContent = "닫기";
    refs.dismissJobBtn.hidden = true;
    refs.downloadPdfBtn = document.createElement("button");
    refs.downloadPdfBtn.type = "button";
    refs.downloadPdfBtn.className = "linkButton";
    refs.downloadPdfBtn.textContent = "결과 다운로드";
    refs.downloadPdfBtn.hidden = true;
    jobActions.append(
      refs.cancelJobBtn,
      refs.refreshStatusBtn,
      refs.downloadPdfBtn,
      refs.dismissJobBtn,
    );
    refs.jobPanel.append(jobHeader, progressTrack, refs.statusText, jobActions);

    const panelFooter = document.createElement("footer");
    panelFooter.className = "requestPanelFooter";
    const openSettingsBtn = document.createElement("button");
    openSettingsBtn.type = "button";
    openSettingsBtn.className = "secondary requestPanelSettingsBtn";
    openSettingsBtn.textContent = "설정 열기";
    panelFooter.appendChild(openSettingsBtn);

    refs.requestShell.append(
      refs.reloadNoticeEl,
      header,
      urlPanel,
      refs.jobPanel,
      panelFooter,
    );
    mainPanelWrap.appendChild(refs.requestShell);

    refs.requestShell.addEventListener("click", (e) => e.stopPropagation());
    refs.useCurrentTabBtn.addEventListener("click", () => {
      syncSourceUrlFromPage();
    });
    refs.submitJobBtn.addEventListener("click", () => {
      void submitJob();
    });
    refs.cancelJobBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      void cancelActiveJob();
    });
    refs.dismissJobBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      void dismissActiveJob();
    });
    refs.downloadPdfBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      void (async () => {
        refs.downloadPdfBtn.disabled = true;
        const prev = refs.downloadPdfBtn.textContent;
        refs.downloadPdfBtn.textContent = "다운로드 중…";
        await requestJobPdfDownload(true);
        refs.downloadPdfBtn.textContent = prev;
        refs.downloadPdfBtn.disabled = false;
      })();
    });
    refs.refreshStatusBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      void refreshActiveJobStatus();
    });
    openSettingsBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      openSettingsPopup();
    });
  }

  return {
    bind,
    build,
    openFromHub,
    syncSourceUrlFromPage,
    syncJobStateFromStorage,
    refreshPanelState,
    refreshInProgressDisplay,
    showReloadNotice,
  };
})();
