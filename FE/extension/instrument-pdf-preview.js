/**
 * 악기 패널용 PDF 미리보기 (pdf.js) — 페이지 넘김 지원
 */
var BandiInstrumentPdfPreview = (function () {
  let pdfjsPromise = null;
  let pdfjsModule = null;
  let fakeWorkerReady = false;
  let activeToken = 0;
  /** @type {{ pdf: import("pdfjs-dist").PDFDocumentProxy, numPages: number } | null} */
  let docState = null;
  let currentPage = 1;

  /**
   * YouTube 페이지에서는 extension URL Web Worker 생성·blob worker 모두 불가.
   * worker 모듈을 main thread에 import → pdf.js fake worker(루프백) 사용.
   */
  async function ensureFakeWorkerReady(pdfjs) {
    if (fakeWorkerReady) return;
    const workerUrl = chrome.runtime.getURL("vendor/pdf.worker.min.mjs");
    pdfjs.GlobalWorkerOptions.workerPort = null;
    pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
    await import(workerUrl);
    fakeWorkerReady = true;
  }

  async function loadPdfjs() {
    if (!pdfjsPromise) {
      pdfjsPromise = import(chrome.runtime.getURL("vendor/pdf.min.mjs"));
    }
    pdfjsModule = await pdfjsPromise;
    await ensureFakeWorkerReady(pdfjsModule);
    return pdfjsModule;
  }

  function destroyDoc() {
    if (docState?.pdf) {
      void docState.pdf.destroy();
    }
    docState = null;
    currentPage = 1;
  }

  function clearContainer(container) {
    if (!container) return;
    destroyDoc();
    container.replaceChildren();
  }

  function showMessage(container, text) {
    destroyDoc();
    if (!container) return;
    container.replaceChildren();
    const msg = document.createElement("p");
    msg.className = "instrumentPreviewMessage";
    msg.textContent = text;
    container.appendChild(msg);
  }

  function normalizePdfBytes(raw) {
    if (raw == null) return null;
    if (raw instanceof Uint8Array) return raw;
    if (raw instanceof ArrayBuffer) return new Uint8Array(raw);
    if (Array.isArray(raw)) return new Uint8Array(raw);
    return null;
  }

  const A4_WIDTH = 210;
  const A4_HEIGHT = 297;

  function measureA4Box(container, canvasWrap) {
    const stack = container.closest(".instrumentPreviewStack");
    const shell = container.closest(".shell--instrument");
    const actions = stack?.querySelector(".instrumentPreviewActions");
    const pager = container.querySelector(".instrumentPreviewPager");
    const wrapRect = canvasWrap?.getBoundingClientRect();
    const stackRect = stack?.getBoundingClientRect();
    const shellRect = shell?.getBoundingClientRect();

    const pad = 16;
    let maxWidth = Math.max(
      200,
      (wrapRect?.width ?? 0) - pad,
      container?.clientWidth ? container.clientWidth - pad : 0,
      370,
    );

    const reserved =
      (actions?.offsetHeight || 48) + (pager?.offsetHeight || 36) + 12;
    let heightBudget = maxWidth * (A4_HEIGHT / A4_WIDTH);

    const wrapH = (wrapRect?.height ?? 0) - pad;
    const stackInner =
      (stackRect?.height ?? 0) > 120 ? stackRect.height - reserved : 0;
    const shellInner =
      (shellRect?.height ?? 0) > 160 ? shellRect.height - reserved - 72 : 0;
    const viewportBudget = Math.max(440, window.innerHeight * 0.62);

    heightBudget = Math.max(
      heightBudget,
      wrapH > 120 ? wrapH : 0,
      stackInner,
      shellInner,
      viewportBudget,
      440,
    );

    let height = Math.min(maxWidth * (A4_HEIGHT / A4_WIDTH), heightBudget);
    let width = height * (A4_WIDTH / A4_HEIGHT);
    if (width > maxWidth) {
      width = maxWidth;
      height = width * (A4_HEIGHT / A4_WIDTH);
    }
    return { width, height };
  }

  function waitForLayout() {
    return new Promise((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(resolve));
    });
  }

  async function renderPageToCanvas(pdf, pageNumber, container, canvasWrap) {
    const page = await pdf.getPage(pageNumber);
    const baseViewport = page.getViewport({ scale: 1 });
    const box = measureA4Box(container, canvasWrap);
    const scaleW = box.width / baseViewport.width;
    const scaleH = box.height / baseViewport.height;
    const scale = Math.min(scaleW, scaleH, 4);
    const viewport = page.getViewport({ scale });

    const canvas = document.createElement("canvas");
    canvas.className = "instrumentPreviewCanvas";
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("캔버스를 만들 수 없습니다.");
    }
    await page.render({ canvasContext: ctx, viewport }).promise;
    return canvas;
  }

  function updatePagerUI(pagerEl, pageNumber, numPages) {
    if (!pagerEl) return;
    const prevBtn = pagerEl.querySelector('[data-action="prev"]');
    const nextBtn = pagerEl.querySelector('[data-action="next"]');
    const label = pagerEl.querySelector(".instrumentPreviewPagerLabel");
    if (label) {
      label.textContent = `${pageNumber} / ${numPages}`;
    }
    if (prevBtn) {
      prevBtn.disabled = pageNumber <= 1;
    }
    if (nextBtn) {
      nextBtn.disabled = pageNumber >= numPages;
    }
  }

  function createPager(container, token) {
    const pager = document.createElement("div");
    pager.className = "instrumentPreviewPager";
    pager.setAttribute("role", "navigation");
    pager.setAttribute("aria-label", "악보 페이지");

    const prevBtn = document.createElement("button");
    prevBtn.type = "button";
    prevBtn.className = "instrumentPreviewPagerBtn";
    prevBtn.dataset.action = "prev";
    prevBtn.textContent = "이전";
    prevBtn.setAttribute("aria-label", "이전 페이지");

    const label = document.createElement("span");
    label.className = "instrumentPreviewPagerLabel";

    const nextBtn = document.createElement("button");
    nextBtn.type = "button";
    nextBtn.className = "instrumentPreviewPagerBtn";
    nextBtn.dataset.action = "next";
    nextBtn.textContent = "다음";
    nextBtn.setAttribute("aria-label", "다음 페이지");

    const go = (delta) => {
      if (token !== activeToken || !docState) return;
      const target = currentPage + delta;
      if (target < 1 || target > docState.numPages) return;
      currentPage = target;
      void paintPage(container, token);
    };

    prevBtn.addEventListener("click", () => go(-1));
    nextBtn.addEventListener("click", () => go(1));

    pager.append(prevBtn, label, nextBtn);
    return pager;
  }

  async function paintPage(container, token) {
    if (!container || token !== activeToken || !docState) return;

    const root = container.querySelector(".instrumentPreviewRoot");
    const canvasWrap =
      root?.querySelector(".instrumentPreviewCanvasWrap") ?? null;
    const pagerEl = root?.querySelector(".instrumentPreviewPager") ?? null;

    if (!canvasWrap) return;

    canvasWrap.replaceChildren();
    const loading = document.createElement("p");
    loading.className = "instrumentPreviewMessage";
    loading.textContent = "페이지 불러오는 중…";
    canvasWrap.appendChild(loading);

    try {
      await waitForLayout();
      if (token !== activeToken) return;
      const canvas = await renderPageToCanvas(
        docState.pdf,
        currentPage,
        container,
        canvasWrap,
      );
      if (token !== activeToken) return;

      canvasWrap.replaceChildren(canvas);
      updatePagerUI(pagerEl, currentPage, docState.numPages);
    } catch (error) {
      if (token !== activeToken) return;
      const msg = error instanceof Error ? error.message : String(error);
      canvasWrap.replaceChildren();
      const err = document.createElement("p");
      err.className = "instrumentPreviewMessage";
      err.textContent = `페이지 표시 실패: ${msg}`;
      canvasWrap.appendChild(err);
    }
  }

  /**
   * @param {HTMLElement} container
   * @param {{ pdfUrl?: string, pdfBytes?: number[]|Uint8Array|ArrayBuffer, headers?: Record<string, string> }} opts
   */
  async function renderFirstPage(container, opts) {
    const token = ++activeToken;
    destroyDoc();

    const pdfUrl = String(opts?.pdfUrl ?? "").trim();
    const headers =
      opts?.headers && typeof opts.headers === "object" ? opts.headers : {};
    const pdfData = normalizePdfBytes(opts?.pdfBytes);

    if (!container) return;
    if (!pdfData && !pdfUrl) {
      showMessage(container, "미리볼 PDF 데이터가 없습니다.");
      return;
    }

    showMessage(container, "악보 미리보기 불러오는 중…");

    try {
      const pdfjs = await loadPdfjs();
      if (token !== activeToken) return;

      const docInit = pdfData
        ? { data: pdfData }
        : { url: pdfUrl, withCredentials: false };
      if (!pdfData && Object.keys(headers).length > 0) {
        docInit.httpHeaders = headers;
      }

      const task = pdfjs.getDocument(docInit);
      const pdf = await task.promise;
      if (token !== activeToken) {
        void pdf.destroy();
        return;
      }

      if (pdf.numPages < 1) {
        void pdf.destroy();
        showMessage(container, "PDF에 페이지가 없습니다.");
        return;
      }

      docState = { pdf, numPages: pdf.numPages };
      currentPage = 1;

      container.replaceChildren();
      const root = document.createElement("div");
      root.className = "instrumentPreviewRoot";

      const canvasWrap = document.createElement("div");
      canvasWrap.className = "instrumentPreviewCanvasWrap";

      root.appendChild(canvasWrap);
      if (pdf.numPages > 1) {
        root.appendChild(createPager(container, token));
      }
      container.appendChild(root);

      await waitForLayout();
      if (token !== activeToken) return;
      await paintPage(container, token);
    } catch (error) {
      if (token !== activeToken) return;
      destroyDoc();
      const msg = error instanceof Error ? error.message : String(error);
      showMessage(container, `미리보기 실패: ${msg}`);
    }
  }

  function cancel() {
    activeToken += 1;
    destroyDoc();
  }

  return {
    renderFirstPage,
    cancel,
    clear: clearContainer,
  };
})();
