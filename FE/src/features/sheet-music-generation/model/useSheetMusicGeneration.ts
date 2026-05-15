"use client";

import { useCallback, useState } from "react";

type GenerationStatus = "idle" | "loading" | "success" | "error";

export function useSheetMusicGeneration() {
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [status, setStatus] = useState<GenerationStatus>("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const pickFile = useCallback((file: File | null) => {
    setAudioFile(file);
    setErrorMessage(null);
    setStatus("idle");
  }, []);

  const reset = useCallback(() => {
    setAudioFile(null);
    setErrorMessage(null);
    setStatus("idle");
  }, []);

  const runGenerateWithFile = useCallback(async (file: File) => {
    void file;
    setStatus("error");
    setErrorMessage(
      "백엔드 작업 API는 현재 HTTP(S) URL(예: 유튜브 링크)만 받습니다. 홈에서 「유튜브 링크」로 악보를 만들어 주세요.",
    );
  }, []);

  const generate = useCallback(async () => {
    if (!audioFile) {
      setErrorMessage("먼저 오디오 파일을 선택해 주세요.");
      setStatus("error");
      return;
    }

    await runGenerateWithFile(audioFile);
  }, [audioFile, runGenerateWithFile]);

  const submitWithFile = useCallback(
    async (file: File) => {
      setAudioFile(file);
      setErrorMessage(null);
      await runGenerateWithFile(file);
    },
    [runGenerateWithFile],
  );

  return {
    audioFile,
    pickFile,
    generate,
    submitWithFile,
    reset,
    status,
    errorMessage,
    isLoading: status === "loading",
  };
}
