"use client";

import { Eye, EyeOff } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { SheetListItem } from "@/shared/model/mock-sheet-library";

import { PdfSpreadViewer } from "./PdfSpreadViewer";
import styles from "./SheetViewerPage.module.css";

type SheetViewerPageProps = {
  sheet: SheetListItem;
};

export function SheetViewerPage({ sheet }: SheetViewerPageProps) {
  const [uiVisible, setUiVisible] = useState(true);

  const toggleUi = useCallback(() => {
    setUiVisible((v) => !v);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setUiVisible(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className={styles.root}>
      <header className={`${styles.header} ${!uiVisible ? styles.chromeHidden : ""}`}>
        <Link href="/" className={styles.backLink}>
          내 악보
        </Link>
        <h1 className={styles.title}>{sheet.title}</h1>
        <div className={styles.headerActions}>
          <a
            href={sheet.assetUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={styles.openTab}
          >
            새 탭
          </a>
          <button
            type="button"
            className={styles.uiToggle}
            onClick={toggleUi}
            aria-pressed={uiVisible}
            title="악보만 보기 (다시 보이기: 우측 상단 또는 Esc)"
          >
            <EyeOff size={20} strokeWidth={1.75} aria-hidden />
            <span className={styles.uiToggleLabel}>숨기기</span>
          </button>
        </div>
      </header>

      {!uiVisible ? (
        <button
          type="button"
          className={styles.revealFab}
          onClick={toggleUi}
          aria-label="메뉴 다시 보기"
          title="메뉴 다시 보기"
        >
          <Eye size={16} strokeWidth={2} aria-hidden />
          <span className={styles.revealFabLabel}>메뉴</span>
        </button>
      ) : null}

      <div className={styles.viewerShell}>
        <PdfSpreadViewer pdfUrl={sheet.assetUrl} uiVisible={uiVisible} />
      </div>
      <p className={`${styles.kbdHint} ${!uiVisible ? styles.chromeHidden : ""}`}>
        ← → 펼침 이동 · 숨김 시 우측 상단「메뉴」· Esc 로 다시 표시
      </p>
    </div>
  );
}
