"use client";

import { useSheetMusicGeneration } from "@/features/sheet-music-generation/model/useSheetMusicGeneration";
import { AudioPlayerBar } from "@/shared/ui/audio-player-bar";
import { GenerateButton } from "@/shared/ui/generate-button";
import { UploadSection } from "@/shared/ui/upload-section";

import type { HomeWorkspaceProps } from "./types";
import styles from "./HomeWorkspace.module.css";

export function HomeWorkspace({
  instruction,
  sampleTrackTitle,
  sampleDurationLabel,
}: HomeWorkspaceProps) {
  const { audioFile, pickFile, generate, isLoading, errorMessage, status } =
    useSheetMusicGeneration();

  return (
    <div className={styles.root}>
      <UploadSection instruction={instruction} onFileChange={pickFile} />
      <AudioPlayerBar
        title={sampleTrackTitle}
        durationLabel={sampleDurationLabel}
      />
      <GenerateButton
        disabled={isLoading}
        onClick={() => {
          void generate();
        }}
      />
      {audioFile ? (
        <p className={styles.fileName}>{audioFile.name}</p>
      ) : null}
      {errorMessage ? (
        <p className={styles.error} role="alert">
          {errorMessage}
        </p>
      ) : null}
      {status === "success" ? (
        <p className={styles.success}>요청이 접수되었습니다.</p>
      ) : null}
    </div>
  );
}