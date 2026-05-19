/**
 * PDF 미리보기 바이트 — SW·Offscreen 공유 IndexedDB (메시지 크기 제한 회피).
 */
(function (global) {
  const DB_NAME = "bandiPdfPreview";
  const DB_VERSION = 1;
  const STORE = "pdfs";

  function openDb() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onerror = () => reject(req.error || new Error("IndexedDB open failed"));
      req.onsuccess = () => resolve(req.result);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) {
          db.createObjectStore(STORE);
        }
      };
    });
  }

  async function putPdfBytes(key, bytes) {
    const id = String(key ?? "").trim();
    if (!id) {
      throw new Error("storageKey가 없습니다.");
    }
    const data =
      bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error || new Error("IndexedDB write failed"));
      };
      tx.objectStore(STORE).put(data, id);
    });
  }

  async function getPdfBytes(key) {
    const id = String(key ?? "").trim();
    if (!id) {
      throw new Error("storageKey가 없습니다.");
    }
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, "readonly");
      const req = tx.objectStore(STORE).get(id);
      req.onsuccess = () => {
        db.close();
        const value = req.result;
        if (!value) {
          reject(new Error("PDF 데이터를 찾지 못했습니다."));
          return;
        }
        resolve(value instanceof Uint8Array ? value : new Uint8Array(value));
      };
      req.onerror = () => {
        db.close();
        reject(req.error || new Error("IndexedDB read failed"));
      };
    });
  }

  async function removePdfBytes(key) {
    const id = String(key ?? "").trim();
    if (!id) {
      return;
    }
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error || new Error("IndexedDB delete failed"));
      };
      tx.objectStore(STORE).delete(id);
    });
  }

  global.BandiPdfPreviewDb = {
    putPdfBytes,
    getPdfBytes,
    removePdfBytes,
  };
})(typeof globalThis !== "undefined" ? globalThis : self);
