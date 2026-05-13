"use client";

import { Suspense, useMemo } from "react";
import { useSearchParams } from "next/navigation";

import { useSheetMusicGeneration } from "@/features/sheet-music-generation/model/useSheetMusicGeneration";
import { AudioPlayerBar } from "@/shared/ui/audio-player-bar";
import { GenerateButton } from "@/shared/ui/generate-button";
import { UploadSection } from "@/shared/ui/upload-section";

import type { HomeWorkspaceProps } from "./types";
import styles from "./HomeWorkspace.module.css";

function SourceUrlBanner() {
  const searchParams = useSearchParams();
  const raw = searchParams.get("url");
  const safe = useMemo(() => {
    const t = raw?.trim();
    if (!t || !URL.canParse(t)) {
      return null;
    }
    return new URL(t).href;
  }, [raw]);

  if (!safe) {
    return null;
  }

  return (
    <div className={styles.urlBanner} role="status">
      <p className={styles.urlBannerTitle}>URL로 불러올 주소</p>
      <a href={safe} className={styles.urlBannerLink} target="_blank" rel="noopener noreferrer">
        {safe}
      </a>
      <p className={styles.urlBannerNote}>
        아래에서 오디오 파일을 선택해 생성하거나, 추후 이 주소에서 직접 불러오기가 연동될 예정입니다.
      </p>
    </div>
  );
}

export function HomeWorkspace({
  instruction,
  sampleTrackTitle,
  sampleDurationLabel,
}: HomeWorkspaceProps) {
  const { audioFile, pickFile, generate, isLoading, errorMessage, status } =
    useSheetMusicGeneration();

  return (
    <div className={styles.root}>
      <Suspense fallback={null}>
        <SourceUrlBanner />
      </Suspense>
      <UploadSection instruction={instruction} onFileChange={pickFile} />
      <AudioPlayerBar title={sampleTrackTitle} durationLabel={sampleDurationLabel} />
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
