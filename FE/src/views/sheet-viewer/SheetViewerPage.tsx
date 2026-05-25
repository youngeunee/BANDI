"use client";

import { Eye, EyeOff } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { SheetListItem } from "@/shared/model/mock-sheet-library";
import { usePwaPortraitLayout } from "@/shared/lib/pwa/use-pwa-portrait-layout";

import { PdfSpreadViewer } from "./PdfSpreadViewer";
import { SheetViewerStemPlayer } from "./SheetViewerStemPlayer";
import styles from "./SheetViewerPage.module.css";

type SheetViewerPageProps = {
  sheet: SheetListItem;
  /** 서버 `getBasicUrl()` — stem·PDF가 BE(8080)를 가리키도록 */
  apiBaseUrl?: string | null;
};

export function SheetViewerPage({ sheet, apiBaseUrl }: SheetViewerPageProps) {
  const [uiVisible, setUiVisible] = useState(true);
  const pwaPortrait = usePwaPortraitLayout();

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
        <PdfSpreadViewer
          pdfUrl={sheet.assetUrl}
          httpHeaders={sheet.pdfHttpHeaders}
          uiVisible={uiVisible}
          stemBar={
            sheet.jobId && sheet.outputKey !== "full_score_pdf" ? (
              <SheetViewerStemPlayer
                layout="bar"
                jobId={sheet.jobId}
                outputKey={sheet.outputKey}
                partType={sheet.partType}
                instrumentLabel={sheet.typeLabel || undefined}
                apiBaseUrl={apiBaseUrl}
              />
            ) : null
          }
        />
      </div>
      <p className={`${styles.kbdHint} ${!uiVisible ? styles.chromeHidden : ""}`}>
        {pwaPortrait
          ? "← → 페이지 이동 · 숨김 시 우측 상단「메뉴」· Esc 로 다시 표시"
          : "← → 펼침 이동 · 숨김 시 우측 상단「메뉴」· Esc 로 다시 표시"}
      </p>
    </div>
  );
}
