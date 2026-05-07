"use client";

import { useCallback, useRef, useState, type DragEvent } from "react";

import { ACCEPT_AUDIO_OR_VIDEO } from "@/shared/constants/upload";
import { SpeakerIcon } from "@/shared/ui/speaker-icon";
import type {
  UploadedFile,
  UploadSlotId,
} from "@/features/performance-feedback/model/useDualAudioUpload";
import styles from "../PerformanceFeedbackMock.module.css";

export type TrackSlotProps = {
  slotId: UploadSlotId;
  title: string;
  hint?: string;
  badgeText: string;
  value: UploadedFile | null;
  onFile: (file: File | null) => void;
  inputId: string;
};

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

export function TrackSlot({
  slotId,
  title,
  badgeText,
  value,
  onFile,
  inputId,
}: TrackSlotProps) {
  const [dragOver, setDragOver] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const pickFile = useCallback(() => inputRef.current?.click(), []);

  const onInputChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const f = e.target.files?.[0];
      onFile(f ?? null);
      e.target.value = "";
    },
    [onFile],
  );

  const onDrop = useCallback(
    (e: DragEvent) => {
      e.preventDefault();
      setDragOver(false);
      const f = e.dataTransfer.files?.[0];
      if (f) onFile(f);
    },
    [onFile],
  );

  const isAudio = value?.file.type.startsWith("audio/");
  const showPreview = value && isAudio;

  return (
    <section className={styles.slot} aria-labelledby={`${inputId}-label`}>
      <div className={styles.slotHead}>
        <div className={styles.slotTitleRow}>
          <p id={`${inputId}-label`} className={styles.slotLabel}>
            {title}
          </p>
          <span
            className={`${styles.badge} ${slotId === "original" ? styles.badgeReference : styles.badgeMyTake}`}
          >
            {badgeText}
          </span>
        </div>
      </div>

      <input
        ref={inputRef}
        id={inputId}
        type="file"
        className={styles.hiddenInput}
        accept={ACCEPT_AUDIO_OR_VIDEO}
        onChange={onInputChange}
      />

      {!value ? (
        <div
          role="button"
          tabIndex={0}
          className={`${styles.dropZone} ${dragOver ? styles.dropZoneDragging : ""}`}
          onClick={pickFile}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              pickFile();
            }
          }}
          onDragEnter={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={onDrop}
        >
          <SpeakerIcon className={styles.dropIcon} />
          <p className={styles.dropText}>
            {slotId === "original"
              ? "원본 음악을 업로드해주세요."
              : "내 음악을 업로드해주세요."}
          </p>
          <p className={styles.dropSub}>drag drop / click to upload</p>
        </div>
      ) : (
        <div className={styles.fileRow}>
          <div className={styles.fileMeta}>
            <p className={styles.fileName}>{value.file.name}</p>
            <p className={styles.fileSize}>{formatBytes(value.file.size)}</p>
          </div>
          {showPreview ? (
            <audio
              className={styles.audioBar}
              controls
              src={value.url}
              preload="metadata"
            >
              오디오 미리듣기를 지원하지 않는 환경입니다.
            </audio>
          ) : (
            <p className={styles.dropSub}>
              영상 파일은 브라우저 미리듣기 없이 표시만 됩니다.
            </p>
          )}
          <button
            type="button"
            className={styles.removeBtn}
            onClick={() => onFile(null)}
          >
            이 파일 제거
          </button>
        </div>
      )}
    </section>
  );
}
