/**
 * 확장 악기 패널 PDF 미리보기 — fetch·파싱은 SW/Offscreen, UI만 담당.
 */
(function (global) {
  const WORKER_MESSAGE_TIMEOUT_MS = 95000;

  function sendWorkerMessage(type, payload, timeoutMs) {
    const limit = timeoutMs ?? WORKER_MESSAGE_TIMEOUT_MS;
    return new Promise((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) {
          return;
        }
        settled = true;
        reject(new Error("요청 시간이 초과되었습니다. 잠시 후 다시 시도해 주세요."));
      }, limit);
      chrome.runtime.sendMessage({ type, ...payload }, (res) => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        const err = chrome.runtime.lastError;
        if (err) {
          reject(new Error(err.message || String(err)));
          return;
        }
        resolve(res);
      });
    });
  }

  /**
   * @param {HTMLElement} mountEl shadow DOM 내 컨테이너
   */
  function create(mountEl) {
    const stage = document.createElement("div");
    stage.className = "instrumentPreviewStage";

    const previewImg = document.createElement("img");
    previewImg.className = "instrumentPdfImage";
    previewImg.alt = "악보 PDF 미리보기";
    previewImg.draggable = false;
    previewImg.hidden = true;

    const hint = document.createElement("p");
    hint.className = "instrumentPreviewHint";
    hint.hidden = true;

    stage.append(previewImg, hint);

    const nav = document.createElement("div");
    nav.className = "instrumentPdfNav";
    nav.hidden = true;

    const prevBtn = document.createElement("button");
    prevBtn.type = "button";
    prevBtn.className = "instrumentPdfNavBtn";
    prevBtn.textContent = "이전";
    prevBtn.setAttribute("aria-label", "이전 페이지");

    const pageLabel = document.createElement("span");
    pageLabel.className = "instrumentPdfPageLabel";
    pageLabel.textContent = "1 / 1";

    const nextBtn = document.createElement("button");
    nextBtn.type = "button";
    nextBtn.className = "instrumentPdfNavBtn";
    nextBtn.textContent = "다음";
    nextBtn.setAttribute("aria-label", "다음 페이지");

    nav.append(prevBtn, pageLabel, nextBtn);
    mountEl.append(stage, nav);

    let previewOpen = false;
    let numPages = 0;
    let currentPage = 1;
    let loadToken = 0;
    let renderSeq = 0;

    function setHint(text, visible) {
      hint.textContent = text;
      hint.hidden = !visible;
      if (visible) {
        previewImg.hidden = true;
      }
    }

    function updateNav() {
      if (numPages <= 1) {
        nav.hidden = true;
        return;
      }
      nav.hidden = false;
      pageLabel.textContent = `${currentPage} / ${numPages}`;
      prevBtn.disabled = currentPage <= 1;
      nextBtn.disabled = currentPage >= numPages;
    }

    async function renderCurrentPage() {
      if (!previewOpen) {
        return false;
      }
      const seq = ++renderSeq;
      const tokenAtStart = loadToken;
      const width = Math.max(120, stage.clientWidth || 268);
      setHint("페이지 렌더링 중…", true);

      try {
        const res = await sendWorkerMessage("BANDI_RENDER_INSTRUMENT_PDF_PAGE", {
          page: currentPage,
          width,
        });
        if (seq !== renderSeq || tokenAtStart !== loadToken) {
          return false;
        }
        if (!res?.ok) {
          setHint(res?.error || "페이지를 표시하지 못했습니다.", true);
          return false;
        }
        if (!res.pngBase64) {
          setHint("렌더 결과가 비어 있습니다.", true);
          return false;
        }
        numPages = typeof res.numPages === "number" ? res.numPages : numPages;
        currentPage =
          typeof res.page === "number"
            ? Math.min(numPages, Math.max(1, res.page))
            : currentPage;
        previewImg.src = `data:image/png;base64,${res.pngBase64}`;
        previewImg.hidden = false;
        hint.hidden = true;
        updateNav();
        return true;
      } catch (error) {
        if (seq !== renderSeq || tokenAtStart !== loadToken) {
          return false;
        }
        const msg =
          error instanceof Error ? error.message : "페이지를 표시하지 못했습니다.";
        setHint(msg, true);
        return false;
      }
    }

    prevBtn.addEventListener("click", () => {
      if (currentPage <= 1) return;
      currentPage -= 1;
      void renderCurrentPage();
    });

    nextBtn.addEventListener("click", () => {
      if (currentPage >= numPages) return;
      currentPage += 1;
      void renderCurrentPage();
    });

    return {
      /**
       * SW에서 PDF를 연 뒤 첫 페이지를 렌더합니다.
       * @returns {Promise<{ ok: boolean, error?: string }>}
       */
      async openPreview(numPagesFromWorker, generation) {
        const gen = generation ?? 0;
        loadToken = gen;
        renderSeq = 0;
        previewOpen = true;
        numPages =
          typeof numPagesFromWorker === "number" && numPagesFromWorker > 0
            ? numPagesFromWorker
            : 1;
        currentPage = 1;
        nav.hidden = numPages <= 1;
        updateNav();
        previewImg.removeAttribute("src");
        previewImg.hidden = true;

        const rendered = await renderCurrentPage();
        if (loadToken !== gen) {
          return { ok: false, error: "요청이 취소되었습니다." };
        }
        if (!rendered) {
          return {
            ok: false,
            error: hint.textContent || "미리보기를 표시하지 못했습니다.",
          };
        }
        return { ok: true };
      },

      showError(message) {
        previewOpen = false;
        setHint(message, true);
        nav.hidden = true;
      },

      destroy() {
        loadToken += 1;
        renderSeq += 1;
        previewOpen = false;
        numPages = 0;
        currentPage = 1;
        previewImg.removeAttribute("src");
        previewImg.hidden = true;
        hint.hidden = true;
        hint.textContent = "";
        nav.hidden = true;
        void sendWorkerMessage("BANDI_PDF_PREVIEW_CLOSE", {}, 8000).catch(() => {});
      },
    };
  }

  global.BandiInstrumentPdfViewer = { create };
})(typeof globalThis !== "undefined" ? globalThis : window);
