/**
 * 유튜브 영상(플레이어) 위 우클릭 시 뜨는 페이지 내 메뉴에
 * "Bandi로 악보만들기"를 붙입니다.
 *
 * 주의: 문서 전체에 상시 MutationObserver를 두면 유튜브처럼 DOM이 자주 바뀌는
 * 페이지에서 탭이 멈출 수 있어, 우클릭 직후 짧은 시간만 관찰합니다.
 */
(() => {
  const MENU_RETRY_MS = [0, 50, 120, 250, 450, 700];
  const OBSERVER_MS = 2200;
  let observer = null;
  let observerOffTimer = null;
  let injectScheduled = false;

  function walkElements(root, callback) {
    if (!root) return;
    try {
      callback(root);
    } catch (_) {
      /* ignore */
    }
    try {
      const sr = root.shadowRoot;
      if (sr) walkElements(sr, callback);
    } catch (_) {
      /* closed shadow */
    }
    const kids = root.children || [];
    for (let i = 0; i < kids.length; i++) walkElements(kids[i], callback);
  }

  function queryDeep(selector, root = document.documentElement) {
    const out = [];
    walkElements(root, (el) => {
      if (el.nodeType === Node.ELEMENT_NODE && el.matches?.(selector)) out.push(el);
    });
    return out;
  }

  function isVisible(el) {
    const r = el.getBoundingClientRect?.();
    if (!r || r.width < 2 || r.height < 2) return false;
    const st = window.getComputedStyle?.(el);
    if (st && (st.visibility === "hidden" || st.display === "none")) return false;
    return true;
  }

  function looksLikePlayerContextMenuText(t) {
    const s = (t || "").slice(0, 1200);
    return (
      s.includes("URL") ||
      s.includes("url") ||
      s.includes("연속") ||
      s.includes("루프") ||
      s.includes("소형") ||
      s.includes("플레이어") ||
      s.includes("동영상") ||
      s.includes("소스 코드") ||
      s.includes("Loop") ||
      s.includes("Miniplayer") ||
      s.includes("Copy video") ||
      s.includes("재생 문제") ||
      s.includes("통계")
    );
  }

  function findPaperListboxMenu() {
    const candidates = [
      ...queryDeep("tp-yt-paper-listbox#items"),
      ...queryDeep("tp-yt-paper-listbox.items"),
      ...queryDeep('tp-yt-paper-listbox[id="items"]'),
    ];

    for (const el of candidates) {
      if (!isVisible(el)) continue;
      const hasNative =
        el.querySelector("tp-yt-paper-item") || el.querySelector("ytd-menu-service-item-renderer");
      if (hasNative && looksLikePlayerContextMenuText(el.innerText)) return { kind: "paper", el };
    }
    return null;
  }

  function findYtpContextMenu() {
    const selectors = [
      ".ytp-contextmenu",
      ".ytp-popup.ytp-contextmenu",
      "div.ytp-contextmenu",
      ".ytp-panel-menu",
    ];
    const seen = new Set();
    for (const sel of selectors) {
      for (const el of queryDeep(sel)) {
        if (seen.has(el)) continue;
        seen.add(el);
        if (!isVisible(el)) continue;
        const item = el.querySelector(".ytp-menuitem, .ytp-menuitem-label");
        if (item && looksLikePlayerContextMenuText(el.innerText)) return { kind: "ytp", el };
      }
    }
    return null;
  }

  function findPlayerMenuContainer() {
    return findYtpContextMenu() || findPaperListboxMenu();
  }

  function readYoutubeVideoTitle() {
    try {
      const og = document.querySelector('meta[property="og:title"]');
      if (og?.content) {
        return String(og.content).replace(/\s*-\s*YouTube\s*$/i, "").trim();
      }
      const heading = document.querySelector(
        "h1.ytd-watch-metadata yt-formatted-string, h1 yt-formatted-string.ytd-watch-metadata",
      );
      if (heading?.textContent) {
        return heading.textContent.trim();
      }
      return String(document.title || "")
        .replace(/\s*-\s*YouTube\s*$/i, "")
        .trim();
    } catch {
      return "";
    }
  }

  function getWatchUrl() {
    if (typeof BandiJobCoordinator !== "undefined" && BandiJobCoordinator.getYouTubePageUrl) {
      return BandiJobCoordinator.getYouTubePageUrl();
    }
    return location.href.split("#")[0];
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

  function injectPaperListbox(listbox) {
    listbox.querySelectorAll("[data-bandi-menu-item]").forEach((n) => n.remove());

    const template =
      listbox.querySelector("ytd-menu-service-item-renderer") ||
      listbox.querySelector("tp-yt-paper-item");
    if (!template) return false;

    const row = template.cloneNode(true);
    row.setAttribute("data-bandi-menu-item", "1");
    const formatted = row.querySelector(".yt-formatted-string");
    if (formatted) formatted.textContent = "Bandi로 악보만들기";
    else {
      const byId = row.querySelector("#label, #text") || row.querySelector(".item-title");
      if (byId) byId.textContent = "Bandi로 악보만들기";
    }

    row.addEventListener(
      "click",
      (e) => {
        e.preventDefault();
        e.stopPropagation();
        void (async () => {
          const url =
            typeof BandiJobCoordinator.getPanelJobUrl === "function"
              ? BandiJobCoordinator.getPanelJobUrl()
              : BandiJobCoordinator.normalizeJobUrl(getWatchUrl());
          let title = "";
          if (
            typeof BandiJobCoordinator !== "undefined" &&
            BandiJobCoordinator.resolveYoutubeTitleForJobUrlAsync
          ) {
            title = await BandiJobCoordinator.resolveYoutubeTitleForJobUrlAsync(url);
          } else if (
            typeof BandiJobCoordinator !== "undefined" &&
            BandiJobCoordinator.resolveYoutubeTitleForJobUrl
          ) {
            title = BandiJobCoordinator.resolveYoutubeTitleForJobUrl(url) || "";
          }
          if (!title) {
            title = readYoutubeVideoTitle();
          }
          const tabId = await getTabId();
          chrome.runtime.sendMessage(
            {
              type: "BANDI_CREATE_JOB",
              url,
              title: title || undefined,
              tabId: tabId ?? undefined,
            },
            (response) => {
              const err = chrome.runtime.lastError;
              if (err || !response?.ok) {
                console.warn("[Bandi]", err?.message || response?.error || "악보 생성 요청 실패");
              }
            },
          );
        })();
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      },
      true,
    );

    listbox.appendChild(row);
    return true;
  }

  function injectYtpMenu(menuRoot) {
    menuRoot.querySelectorAll("[data-bandi-menu-item]").forEach((n) => n.remove());

    const template = menuRoot.querySelector(".ytp-menuitem");
    if (!template) return false;

    const row = template.cloneNode(true);
    row.setAttribute("data-bandi-menu-item", "1");
    row.removeAttribute("href");

    const label =
      row.querySelector(".ytp-menuitem-label") ||
      row.querySelector(".ytp-menuitem-label-contents") ||
      row;
    if (label && label !== row) {
      label.textContent = "Bandi로 악보만들기";
    } else {
      row.textContent = "Bandi로 악보만들기";
    }

    row.addEventListener(
      "click",
      (e) => {
        e.preventDefault();
        e.stopPropagation();
        void (async () => {
          const url =
            typeof BandiJobCoordinator.getPanelJobUrl === "function"
              ? BandiJobCoordinator.getPanelJobUrl()
              : BandiJobCoordinator.normalizeJobUrl(getWatchUrl());
          let title = "";
          if (
            typeof BandiJobCoordinator !== "undefined" &&
            BandiJobCoordinator.resolveYoutubeTitleForJobUrlAsync
          ) {
            title = await BandiJobCoordinator.resolveYoutubeTitleForJobUrlAsync(url);
          } else if (
            typeof BandiJobCoordinator !== "undefined" &&
            BandiJobCoordinator.resolveYoutubeTitleForJobUrl
          ) {
            title = BandiJobCoordinator.resolveYoutubeTitleForJobUrl(url) || "";
          }
          if (!title) {
            title = readYoutubeVideoTitle();
          }
          const tabId = await getTabId();
          chrome.runtime.sendMessage(
            {
              type: "BANDI_CREATE_JOB",
              url,
              title: title || undefined,
              tabId: tabId ?? undefined,
            },
            (response) => {
              const err = chrome.runtime.lastError;
              if (err || !response?.ok) {
                console.warn("[Bandi]", err?.message || response?.error || "악보 생성 요청 실패");
              }
            },
          );
        })();
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      },
      true,
    );

    menuRoot.appendChild(row);
    return true;
  }

  function tryInjectMenu() {
    const found = findPlayerMenuContainer();
    if (!found) return;
    if (found.kind === "ytp") injectYtpMenu(found.el);
    else injectPaperListbox(found.el);
  }

  function scheduleTryInjectCoalesced() {
    if (injectScheduled) return;
    injectScheduled = true;
    requestAnimationFrame(() => {
      injectScheduled = false;
      tryInjectMenu();
    });
  }

  function stopObserver() {
    if (observerOffTimer != null) {
      clearTimeout(observerOffTimer);
      observerOffTimer = null;
    }
    if (observer) {
      observer.disconnect();
      observer = null;
    }
  }

  /** 우클릭 직후 잠시만 DOM 변화를 감시 (상시 감시 금지) */
  function startBriefObserver() {
    stopObserver();
    observer = new MutationObserver(() => {
      scheduleTryInjectCoalesced();
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
    observerOffTimer = window.setTimeout(() => {
      stopObserver();
    }, OBSERVER_MS);
  }

  function isVideoContextMenuTarget(target) {
    const el = target && target.nodeType === Node.ELEMENT_NODE ? target : null;
    if (!el) return false;
    if (el.closest("#movie_player") || el.closest(".html5-video-player")) return true;
    if (el.tagName === "VIDEO") return true;
    if (el.closest(".ytp-chrome-bottom") || el.closest(".ytp-chrome-top")) return true;
    return false;
  }

  window.addEventListener(
    "contextmenu",
    (ev) => {
      if (!isVideoContextMenuTarget(ev.target)) return;
      startBriefObserver();
      MENU_RETRY_MS.forEach((ms) => setTimeout(scheduleTryInjectCoalesced, ms));
    },
    true,
  );
})();
