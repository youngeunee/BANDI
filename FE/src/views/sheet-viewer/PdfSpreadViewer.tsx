"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
import type { ReactNode } from "react";
import { useCallback, useEffect, useRef, useState } from "react";

import { usePwaPortraitLayout } from "@/shared/lib/pwa/use-pwa-portrait-layout";

import styles from "./PdfSpreadViewer.module.css";

type LoadState = "idle" | "loading" | "ready" | "error";

type Props = {
  pdfUrl: string;
  /** 원격 PDF 등에 `Authorization` 등을 붙일 때 사용 */
  httpHeaders?: Record<string, string>;
  /** false이면 하단 툴바만 숨김(헤더는 부모에서 처리) */
  uiVisible?: boolean;
  /** 페이지 넘기기 푸터 바로 위에 표시 (예: 스템 재생 바) */
  stemBar?: ReactNode;
};

function maxSpreadIndex(numPages: number): number {
  if (numPages <= 0) {
    return 0;
  }
  return Math.max(0, Math.ceil(numPages / 2) - 1);
}

function maxViewIndex(numPages: number, singlePage: boolean): number {
  if (numPages <= 0) {
    return 0;
  }
  return singlePage ? numPages - 1 : maxSpreadIndex(numPages);
}

/** 레티나 등에서 1배율만 쓰면 오선이 흐릿해져서, 물리 픽셀 배율을 올립니다. */
function pixelRatio(): number {
  if (typeof window === "undefined") {
    return 1;
  }
  return Math.min(window.devicePixelRatio || 1, 2.5);
}

type PdfRenderTask = { cancel: () => void; promise: Promise<void> };

function isRenderCancelledError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }
  return (
    error.name === "RenderingCancelledException" ||
    error.message.includes("cancelled") ||
    error.message.includes("same canvas")
  );
}

async function renderPdfPageToCanvas(
  page: PDFPageProxy,
  canvas: HTMLCanvasElement,
  scale: number,
  isPaintStale: () => boolean,
  trackTask: (task: PdfRenderTask) => void,
): Promise<{ cssW: number; cssH: number } | null> {
  const pr = pixelRatio();
  const viewport = page.getViewport({ scale });
  const cssW = Math.floor(viewport.width);
  const cssH = Math.floor(viewport.height);
  const pxW = Math.max(1, Math.floor(cssW * pr));
  const pxH = Math.max(1, Math.floor(cssH * pr));

  canvas.width = pxW;
  canvas.height = pxH;
  canvas.style.width = `${cssW}px`;
  canvas.style.height = `${cssH}px`;

  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) {
    return { cssW, cssH };
  }

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = "#fffef8";
  ctx.fillRect(0, 0, pxW, pxH);

  const transform = pr !== 1 ? [pr, 0, 0, pr, 0, 0] : undefined;
  const renderTask = page.render({ canvasContext: ctx, viewport, transform });
  trackTask(renderTask);

  try {
    await renderTask.promise;
  } catch (error) {
    if (isRenderCancelledError(error) || isPaintStale()) {
      return null;
    }
    throw error;
  }

  if (isPaintStale()) {
    return null;
  }

  return { cssW, cssH };
}

export function PdfSpreadViewer({ pdfUrl, httpHeaders, uiVisible = true, stemBar }: Props) {
  const singlePage = usePwaPortraitLayout();
  const containerRef = useRef<HTMLDivElement>(null);
  const leftCanvasRef = useRef<HTMLCanvasElement>(null);
  const rightCanvasRef = useRef<HTMLCanvasElement>(null);
  const pdfRef = useRef<PDFDocumentProxy | null>(null);
  const loadGen = useRef(0);
  const paintGen = useRef(0);
  const paintRafRef = useRef<number | null>(null);
  const renderTasksRef = useRef<PdfRenderTask[]>([]);

  const [loadState, setLoadState] = useState<LoadState>("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [viewIndex, setViewIndex] = useState(0);
  const [viewportTick, setViewportTick] = useState(0);
  const prevSinglePageRef = useRef(singlePage);

  const cancelPendingRenders = useCallback(() => {
    for (const task of renderTasksRef.current) {
      try {
        task.cancel();
      } catch {
        // ignore — task may already be finished
      }
    }
    renderTasksRef.current = [];
  }, []);

  const trackRenderTask = useCallback((task: PdfRenderTask) => {
    renderTasksRef.current.push(task);
  }, []);

  const paintView = useCallback(
    async (pdf: PDFDocumentProxy, idx: number, gen: number) => {
      if (gen !== paintGen.current || pdfRef.current !== pdf) {
        return;
      }

      const leftCv = leftCanvasRef.current;
      const rightCv = rightCanvasRef.current;
      const wrap = containerRef.current;
      if (!leftCv || !rightCv || !wrap) {
        return;
      }

      const rect = wrap.getBoundingClientRect();
      const gap = singlePage ? 0 : 14;
      const padY = 16;
      const width = Math.max(200, rect.width - 8);
      const height = Math.max(200, rect.height - padY * 2);

      const isStale = () => gen !== paintGen.current;

      if (singlePage) {
        const pageNum = idx + 1;
        if (pageNum > pdf.numPages) {
          return;
        }
        const page = await pdf.getPage(pageNum);
        if (isStale()) {
          return;
        }
        const vp = page.getViewport({ scale: 1 });
        const scale = Math.min(width / vp.width, height / vp.height);
        const painted = await renderPdfPageToCanvas(
          page,
          leftCv,
          scale,
          isStale,
          trackRenderTask,
        );
        if (isStale() || painted === null) {
          return;
        }
        return;
      }

      const slotW = (width - gap) / 2;
      const leftNum = idx * 2 + 1;
      const rightNum = idx * 2 + 2;

      if (leftNum > pdf.numPages) {
        return;
      }

      const pageLeft = await pdf.getPage(leftNum);
      if (isStale()) {
        return;
      }

      const vp1 = pageLeft.getViewport({ scale: 1 });
      let scale = Math.min(slotW / vp1.width, height / vp1.height);

      if (rightNum <= pdf.numPages) {
        const pageRight = await pdf.getPage(rightNum);
        if (isStale()) {
          return;
        }
        const vp2 = pageRight.getViewport({ scale: 1 });
        const s2 = Math.min(slotW / vp2.width, height / vp2.height);
        scale = Math.min(scale, s2);
      }

      const leftPainted = await renderPdfPageToCanvas(
        pageLeft,
        leftCv,
        scale,
        isStale,
        trackRenderTask,
      );
      if (isStale() || leftPainted === null) {
        return;
      }

      if (rightNum <= pdf.numPages) {
        const pageRight = await pdf.getPage(rightNum);
        if (isStale()) {
          return;
        }
        const rightPainted = await renderPdfPageToCanvas(
          pageRight,
          rightCv,
          scale,
          isStale,
          trackRenderTask,
        );
        if (isStale() || rightPainted === null) {
          return;
        }
      } else {
        const pr = pixelRatio();
        const vp = pageLeft.getViewport({ scale });
        const cssW = Math.floor(vp.width);
        const cssH = Math.floor(vp.height);
        rightCv.width = Math.max(1, Math.floor(cssW * pr));
        rightCv.height = Math.max(1, Math.floor(cssH * pr));
        rightCv.style.width = `${cssW}px`;
        rightCv.style.height = `${cssH}px`;
        const ctxR = rightCv.getContext("2d", { alpha: false });
        if (!ctxR) {
          return;
        }
        ctxR.fillStyle = "#f0ebe3";
        ctxR.fillRect(0, 0, rightCv.width, rightCv.height);
        ctxR.strokeStyle = "rgba(0, 0, 0, 0.1)";
        ctxR.lineWidth = Math.max(1, pr);
        ctxR.setLineDash([4 * pr, 4 * pr]);
        ctxR.strokeRect(
          pr * 0.75,
          pr * 0.75,
          rightCv.width - pr * 1.5,
          rightCv.height - pr * 1.5,
        );
        ctxR.setLineDash([]);
      }
    },
    [singlePage, trackRenderTask],
  );

  const schedulePaint = useCallback(() => {
    const pdf = pdfRef.current;
    if (!pdf || loadState !== "ready") {
      return;
    }

    if (paintRafRef.current !== null) {
      cancelAnimationFrame(paintRafRef.current);
    }

    paintRafRef.current = requestAnimationFrame(() => {
      paintRafRef.current = null;
      const activePdf = pdfRef.current;
      if (!activePdf || activePdf !== pdf) {
        return;
      }
      cancelPendingRenders();
      const gen = ++paintGen.current;
      void paintView(activePdf, viewIndex, gen);
    });
  }, [cancelPendingRenders, loadState, paintView, viewIndex]);

  useEffect(() => {
    let cancelled = false;
    const gen = ++loadGen.current;

    async function run() {
      setLoadState("loading");
      setErrorMessage(null);
      setNumPages(0);
      setViewIndex(0);

      try {
        const pdfjs = await loadPdfjs();
        if (cancelled || gen !== loadGen.current) {
          return;
        }

        const docInit: Parameters<typeof pdfjs.getDocument>[0] = {
          url: pdfUrl,
          withCredentials: false,
        };
        if (httpHeaders && Object.keys(httpHeaders).length > 0) {
          docInit.httpHeaders = httpHeaders;
        }
        const task = pdfjs.getDocument(docInit);
        const pdf = await task.promise;
        if (cancelled || gen !== loadGen.current) {
          void pdf.destroy();
          return;
        }

        if (pdf.numPages < 1) {
          void pdf.destroy();
          setErrorMessage("PDF에 페이지가 없습니다.");
          setLoadState("error");
          return;
        }

        pdfRef.current = pdf;
        setNumPages(pdf.numPages);
        setLoadState("ready");
      } catch (e) {
        if (cancelled || gen !== loadGen.current) {
          return;
        }
        const msg = e instanceof Error ? e.message : "PDF를 불러오지 못했습니다.";
        setErrorMessage(msg);
        setLoadState("error");
      }
    }

    void run();

    return () => {
      cancelled = true;
      loadGen.current += 1;
      paintGen.current += 1;
      if (paintRafRef.current !== null) {
        cancelAnimationFrame(paintRafRef.current);
        paintRafRef.current = null;
      }
      cancelPendingRenders();
      const p = pdfRef.current;
      pdfRef.current = null;
      if (p) {
        queueMicrotask(() => {
          void p.destroy().catch(() => undefined);
        });
      }
    };
  }, [pdfUrl, httpHeaders, cancelPendingRenders]);

  useEffect(() => {
    if (loadState !== "ready" || !pdfRef.current) {
      return;
    }
    schedulePaint();
  }, [loadState, viewIndex, viewportTick, singlePage, schedulePaint]);

  useEffect(() => {
    if (prevSinglePageRef.current === singlePage) {
      return;
    }
    prevSinglePageRef.current = singlePage;
    setViewIndex((i) => {
      if (singlePage) {
        return Math.min(maxViewIndex(numPages, true), i * 2);
      }
      return Math.min(maxViewIndex(numPages, false), Math.floor(i / 2));
    });
  }, [singlePage, numPages]);

  useEffect(() => {
    const cap = maxViewIndex(numPages, singlePage);
    setViewIndex((i) => Math.min(i, cap));
  }, [numPages, singlePage]);

  useEffect(() => {
    const onResize = () => {
      setViewportTick((t) => t + 1);
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === "undefined") {
      return;
    }
    const ro = new ResizeObserver(() => {
      setViewportTick((t) => t + 1);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const maxIdx = maxViewIndex(numPages, singlePage);
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        setViewIndex((i) => Math.max(0, i - 1));
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        setViewIndex((i) => Math.min(maxIdx, i + 1));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [numPages, singlePage]);

  const maxIdx = maxViewIndex(numPages, singlePage);
  const canPrev = viewIndex > 0;
  const canNext = viewIndex < maxIdx;
  const pageLabel = singlePage
    ? `${viewIndex + 1}`
    : (() => {
        const leftPage = viewIndex * 2 + 1;
        const rightPage = viewIndex * 2 + 2;
        return rightPage <= numPages ? `${leftPage}–${rightPage}` : `${leftPage}`;
      })();

  return (
    <div className={styles.root}>
      <div ref={containerRef} className={styles.spreadStage}>
        {loadState === "loading" ? (
          <p className={styles.hint}>악보를 불러오는 중…</p>
        ) : null}
        {loadState === "error" ? (
          <p className={styles.error} role="alert">
            {errorMessage ?? "오류가 발생했습니다."}
          </p>
        ) : null}
        {loadState === "ready" ? (
          <div
            className={`${styles.spread} ${singlePage ? styles.spreadSingle : ""}`}
          >
            <div className={styles.pageSlot}>
              <canvas ref={leftCanvasRef} className={styles.canvas} />
            </div>
            <div className={styles.gutter} aria-hidden />
            <div className={`${styles.pageSlot} ${styles.pageSlotRight}`}>
              <canvas ref={rightCanvasRef} className={styles.canvas} />
            </div>
          </div>
        ) : null}
      </div>

      {stemBar ? (
        <div className={`${styles.stemBar} ${!uiVisible ? styles.stemBarHidden : ""}`}>{stemBar}</div>
      ) : null}

      <footer className={`${styles.toolbar} ${!uiVisible ? styles.toolbarHidden : ""}`}>
        <button
          type="button"
          className={styles.navBtn}
          disabled={!canPrev || loadState !== "ready"}
          onClick={() => setViewIndex((i) => Math.max(0, i - 1))}
          aria-label={singlePage ? "이전 페이지" : "이전 펼침"}
        >
          <ChevronLeft size={26} strokeWidth={2} />
        </button>
        <p className={styles.pageInfo}>
          <span className={styles.spreadNums}>{pageLabel}</span>
          <span className={styles.sep}> / </span>
          <span>전체 {numPages}페이지</span>
        </p>
        <button
          type="button"
          className={styles.navBtn}
          disabled={!canNext || loadState !== "ready"}
          onClick={() => setViewIndex((i) => Math.min(maxIdx, i + 1))}
          aria-label={singlePage ? "다음 페이지" : "다음 펼침"}
        >
          <ChevronRight size={26} strokeWidth={2} />
        </button>
      </footer>
    </div>
  );
}

async function loadPdfjs() {
  const pdfjs = await import("pdfjs-dist");
  if (typeof window !== "undefined") {
    pdfjs.GlobalWorkerOptions.workerSrc = `https://unpkg.com/pdfjs-dist@${pdfjs.version}/build/pdf.worker.min.mjs`;
  }
  return pdfjs;
}
