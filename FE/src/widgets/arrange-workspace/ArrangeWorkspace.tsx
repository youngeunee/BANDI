"use client";

import { useState } from "react";

import { AudioPlayerBar } from "@/shared/ui/audio-player-bar";
import { GenerateButton } from "@/shared/ui/generate-button";
import {
  InstrumentSelector,
  type Instrument,
} from "@/shared/ui/instrument-selector";
import { UploadSection } from "@/shared/ui/upload-section";

import styles from "./ArrangeWorkspace.module.css";

const ARRANGE_INSTRUCTION =
  "원하는 음악을 입력해서 밴드 음악으로 편곡, 악보까지 만들어보세요.";
const SAMPLE_TRACK_TITLE = "찬란한 슬픔의 봄-투윅스";
const SAMPLE_DURATION = "03:14";

export function ArrangeWorkspace() {
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [selectedInstruments, setSelectedInstruments] = useState<Instrument[]>(
    [],
  );
  const [isLoading, setIsLoading] = useState(false);

  const handleGenerate = async () => {
    if (!audioFile) return;
    setIsLoading(true);
    // TODO: 백엔드 API 연동
    setIsLoading(false);
  };

  return (
    <div className={styles.root}>
      <UploadSection
        instruction={ARRANGE_INSTRUCTION}
        onFileChange={setAudioFile}
      />
      <AudioPlayerBar
        title={audioFile ? audioFile.name : SAMPLE_TRACK_TITLE}
        durationLabel={SAMPLE_DURATION}
      />
      <InstrumentSelector
        selected={selectedInstruments}
        onChange={setSelectedInstruments}
      />
      <GenerateButton
        disabled={isLoading || !audioFile || selectedInstruments.length === 0}
        onClick={() => {
          void handleGenerate();
        }}
      />
    </div>
  );
}
