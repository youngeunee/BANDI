"use client";

import { useEffect, useRef, useState } from "react";

import styles from "./PwaRecentScorePrompt.module.css";

const DEFAULT_SECONDS = 3;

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

  return (
    <div
      className={styles.backdrop}
      role="dialog"
      aria-modal="true"
      aria-labelledby="pwa-score-prompt-title"
    >
      <div className={styles.card}>
        <p className={styles.eyebrow}>악기 인식 완료</p>
        <h2 id="pwa-score-prompt-title" className={styles.title}>
          {instrumentLabel} 악보를 열까요?
        </h2>
        <p className={styles.meta}>
          <strong>{title}</strong>
          {updatedAtLabel ? ` · ${updatedAtLabel}` : ""}
        </p>
        <p className={styles.countdown} aria-live="polite">
          {autoOpen
            ? remaining > 0
              ? `${remaining}초 후 자동으로 열립니다`
              : "악보를 여는 중…"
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
