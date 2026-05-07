"use client";

import { useCallback, useEffect, useState } from "react";

export type UploadSlotId = "original" | "mine";

export type UploadedFile = {
  file: File;
  url: string;
};

export function useDualAudioUpload() {
  const [original, setOriginal] = useState<UploadedFile | null>(null);
  const [mine, setMine] = useState<UploadedFile | null>(null);

  useEffect(() => {
    return () => {
      if (original?.url) URL.revokeObjectURL(original.url);
    };
  }, [original?.url]);

  useEffect(() => {
    return () => {
      if (mine?.url) URL.revokeObjectURL(mine.url);
    };
  }, [mine?.url]);

  const updateSlotFile = useCallback(
    (slotId: UploadSlotId, file: File | null) => {
      const setState = slotId === "original" ? setOriginal : setMine;
      setState((prev) => {
        if (prev?.url) URL.revokeObjectURL(prev.url);
        if (!file) return null;
        return { file, url: URL.createObjectURL(file) };
      });
    },
    [],
  );

  return {
    original,
    mine,
    bothReady: Boolean(original && mine),
    setOriginalFile: (file: File | null) => updateSlotFile("original", file),
    setMineFile: (file: File | null) => updateSlotFile("mine", file),
  };
}
