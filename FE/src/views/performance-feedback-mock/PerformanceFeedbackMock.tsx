"use client";

import {
  useCallback,
  useId,
} from "react";

import { useDualAudioUpload } from "@/features/performance-feedback/model/useDualAudioUpload";
import { TrackSlot } from "./ui";
import styles from "./PerformanceFeedbackMock.module.css";

export type PerformanceFeedbackMockProps = {
  pageTitle: string;
};

export function PerformanceFeedbackMock({ pageTitle }: PerformanceFeedbackMockProps) {
  const baseId = useId();
  const { original, mine, bothReady, setOriginalFile, setMineFile } =
    useDualAudioUpload();

  const onGenerate = useCallback(() => {
    if (!bothReady) return;
    alert(
      `[mock] 피드백 리포트 생성 요청\n· 원본: ${original!.file.name}\n· 내 음원: ${mine!.file.name}`,
    );
  }, [bothReady, original, mine]);

  return (
    <div className={styles.root}>
      <h1 className={styles.title}>{pageTitle}</h1>


      <div className={styles.readiness} aria-live="polite">
        <span
          className={`${styles.readinessItem} ${original ? styles.readinessItemDone : ""}`}
        >
          <span className={`${styles.check} ${original ? styles.checkOn : ""}`}>
            {original ? "✓" : "·"}
          </span>
          본 음원(원본)
        </span>
        <span
          className={`${styles.readinessItem} ${mine ? styles.readinessItemDone : ""}`}
        >
          <span className={`${styles.check} ${mine ? styles.checkOn : ""}`}>
            {mine ? "✓" : "·"}
          </span>
          내 음원
        </span>
      </div>

      <div className={styles.slots}>
        <TrackSlot
          slotId="original"
          title="본 음원"
          hint="악보·밴드 편곡에 쓰는 참고용 원본 트랙"
          badgeText="Reference"
          value={original}
          onFile={setOriginalFile}
          inputId={`${baseId}-original`}
        />
        <TrackSlot
          slotId="mine"
          title="내 음원"
          hint="비교할 내 연주·녹음(또는 렌더)"
          badgeText="My take"
          value={mine}
          onFile={setMineFile}
          inputId={`${baseId}-mine`}
        />
      </div>

      <div className={styles.actions}>
        <button
          type="button"
          className={styles.generate}
          disabled={!bothReady}
          onClick={onGenerate}
        >
          생성 하기
        </button>

      </div>
    </div>
  );
}
