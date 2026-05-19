/**
 * PDF 미리보기 — Offscreen Document (pdf.js, 문서 캐시).
 */
import * as pdfjsLib from "./vendor/pdf.min.mjs";

pdfjsLib.GlobalWorkerOptions.workerSrc = chrome.runtime.getURL(
  "vendor/pdf.worker.min.mjs",
);

let cachedDoc = null;
let activeStorageKey = null;

function base64ToUint8Array(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function closeCachedDoc() {
  if (!cachedDoc) {
    return;
  }
  try {
    await cachedDoc.destroy();
  } catch {
    // ignore
  }
  cachedDoc = null;
}

async function loadPdfBytes(bytes) {
  await closeCachedDoc();
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const task = pdfjsLib.getDocument({
    data,
    useWorkerFetch: false,
    isEvalSupported: false,
    disableFontFace: true,
    disableAutoFetch: true,
    disableStream: true,
    useSystemFonts: true,
    verbosity: 0,
  });
  cachedDoc = await task.promise;
  if (!cachedDoc.numPages || cachedDoc.numPages < 1) {
    await closeCachedDoc();
    throw new Error("PDF에 페이지가 없습니다.");
  }
  return { numPages: cachedDoc.numPages };
}

async function loadPdfFromStorageKey(storageKey) {
  const db = globalThis.BandiPdfPreviewDb;
  if (!db?.getPdfBytes) {
    throw new Error("PDF 저장소를 초기화하지 못했습니다.");
  }
  const bytes = await db.getPdfBytes(storageKey);
  return loadPdfBytes(bytes);
}

async function loadPdfFromBase64(pdfBase64) {
  return loadPdfBytes(base64ToUint8Array(pdfBase64));
}

async function renderCachedPage(pageNumber, targetWidth) {
  if (!cachedDoc) {
    throw new Error("PDF가 열려 있지 않습니다. 미리보기를 다시 열어 주세요.");
  }

  const numPages = cachedDoc.numPages;
  const pageIndex = Math.min(
    numPages,
    Math.max(1, Math.floor(Number(pageNumber) || 1)),
  );
  const page = await cachedDoc.getPage(pageIndex);
  const width = Math.max(120, Math.min(480, Math.floor(Number(targetWidth) || 268)));
  const baseViewport = page.getViewport({ scale: 1 });
  const scale = width / baseViewport.width;
  const viewport = page.getViewport({ scale });

  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("캔버스를 만들지 못했습니다.");
  }

  await page.render({ canvasContext: ctx, viewport, canvas }).promise;

  const blob = await new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("PNG 변환 실패"))),
      "image/png",
    );
  });
  const buffer = await blob.arrayBuffer();

  return {
    pngBase64: arrayBufferToBase64(buffer),
    width: canvas.width,
    height: canvas.height,
    page: pageIndex,
    numPages,
  };
}

function reply(sendResponse, message, payload) {
  sendResponse({
    ...payload,
    requestId: message?.requestId ?? null,
  });
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  const type = message?.type;
  if (!type || !String(type).startsWith("OFFSCREEN_PDF_")) {
    return false;
  }

  void (async () => {
    try {
      if (type === "OFFSCREEN_PDF_PING") {
        reply(sendResponse, message, { ok: true, ready: true, hasDoc: Boolean(cachedDoc) });
        return;
      }
      if (type === "OFFSCREEN_PDF_INIT") {
        let opened;
        const storageKey = String(message.storageKey ?? "").trim();
        if (storageKey) {
          activeStorageKey = storageKey;
          opened = await loadPdfFromStorageKey(storageKey);
        } else if (typeof message.pdfBase64 === "string" && message.pdfBase64.length > 8) {
          activeStorageKey = null;
          opened = await loadPdfFromBase64(message.pdfBase64);
        } else {
          throw new Error("PDF 데이터가 없습니다.");
        }
        reply(sendResponse, message, { ok: true, ...opened });
        return;
      }
      if (type === "OFFSCREEN_PDF_RENDER_PAGE") {
        const result = await renderCachedPage(message.page, message.width);
        reply(sendResponse, message, { ok: true, ...result });
        return;
      }
      if (type === "OFFSCREEN_PDF_CLOSE") {
        await closeCachedDoc();
        if (activeStorageKey && globalThis.BandiPdfPreviewDb?.removePdfBytes) {
          await globalThis.BandiPdfPreviewDb.removePdfBytes(activeStorageKey).catch(() => {});
        }
        activeStorageKey = null;
        reply(sendResponse, message, { ok: true });
        return;
      }
      reply(sendResponse, message, { ok: false, error: `Unknown type: ${type}` });
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      console.error("[Bandi offscreen] PDF error:", msg, error);
      reply(sendResponse, message, { ok: false, error: msg });
    }
  })();

  return true;
});
