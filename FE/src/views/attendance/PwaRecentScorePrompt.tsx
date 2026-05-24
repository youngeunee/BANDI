"use client";

import type { CSSProperties } from "react";
import { useEffect, useRef, useState } from "react";

import styles from "./PwaRecentScorePrompt.module.css";

const DEFAULT_SECONDS = 5;

type PwaRecentScorePromptProps = {
  sheetId: string;
  title: string;
  instrumentLabel: string;
  updatedAtLabel?: string;
  seconds?: number;
  /** false면 카운트다운 자동 이동 없음 (디버그) */
  autoOpen?: boolean;
  onCancel: () => void;
  onOpen: (sheetId: string) => void;
};

export function PwaRecentScorePrompt({
  sheetId,
  title,
  instrumentLabel,
  updatedAtLabel,
  seconds = DEFAULT_SECONDS,
  autoOpen = true,
  onCancel,
  onOpen,
}: PwaRecentScorePromptProps) {
  const [remaining, setRemaining] = useState(seconds);
  const openedRef = useRef(false);

  useEffect(() => {
    setRemaining(seconds);
    openedRef.current = false;
  }, [seconds, sheetId]);

  useEffect(() => {
    if (!autoOpen) {
      return;
    }
    if (remaining <= 0) {
      if (!openedRef.current) {
        openedRef.current = true;
        onOpen(sheetId);
      }
      return;
    }

    const timer = window.setTimeout(() => {
      setRemaining((n) => n - 1);
    }, 1000);

    return () => window.clearTimeout(timer);
  }, [autoOpen, remaining, onOpen, sheetId]);

  const handleCancel = () => {
    if (openedRef.current) {
      return;
    }
    openedRef.current = true;
    onCancel();
  };

  const handleOpenNow = () => {
    if (openedRef.current) {
      return;
    }
    openedRef.current = true;
    onOpen(sheetId);
  };

  const progress = autoOpen ? Math.max(0, Math.min(1, remaining / seconds)) : 1;
  const opening = autoOpen && remaining <= 0;
  const ringStyle = { "--progress": String(progress) } as CSSProperties;

  return (
    <div
      className={styles.backdrop}
      role="dialog"
      aria-modal="true"
      aria-labelledby="pwa-score-prompt-title"
    >
      <div className={styles.sheet}>
        <div className={styles.handle} aria-hidden />

        <div className={styles.header}>
          {autoOpen ? (
            <div className={styles.timerRing} style={ringStyle} aria-hidden>
              <span className={styles.timerInner}>
                {opening ? (
                  <span className={styles.timerSpinner} aria-label="열기" />
                ) : (
                  <span className={styles.timerValue}>{remaining}</span>
                )}
              </span>
            </div>
          ) : (
            <span className={styles.readyIcon} aria-hidden>
              ♪
            </span>
          )}

          <div className={styles.headerText}>
            <p className={styles.eyebrow}>악기 인식 완료</p>
            <h2 id="pwa-score-prompt-title" className={styles.headline}>
              {instrumentLabel} 악보를 열까요?
            </h2>
          </div>
        </div>

        <div className={styles.scoreCard}>
          <span className={styles.partBadge}>{instrumentLabel}</span>
          <p className={styles.songTitle}>{title}</p>
          {updatedAtLabel ? (
            <p className={styles.downloadedAt}>최근 다운로드 · {updatedAtLabel}</p>
          ) : null}
        </div>

        <p className={styles.hint} aria-live="polite">
          {autoOpen
            ? opening
              ? "악보를 여는 중…"
              : `${remaining}초 후 자동으로 열립니다`
            : "버튼을 눌러 악보를 열 수 있습니다"}
        </p>

        <div className={styles.actions}>
          <button type="button" className={styles.btnGhost} onClick={handleCancel}>
            취소
          </button>
          <button type="button" className={styles.btnPrimary} onClick={handleOpenNow}>
            지금 열기
          </button>
        </div>
      </div>
    </div>
  );
}
