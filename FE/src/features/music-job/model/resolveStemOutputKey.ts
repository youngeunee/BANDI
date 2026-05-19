/** AI job `outputs`의 `stem_*` 키 후보 (앞에서부터 존재하는 URL 사용) */
const OUTPUT_KEY_TO_STEM_KEYS: Record<string, string[]> = {
  drums_pdf: ["stem_drums"],
  bass_pdf: ["stem_bass"],
  piano_pdf: ["stem_piano"],
  guitar_melody_pdf: ["stem_guitar", "stem_other"],
  guitar_chords_pdf: ["stem_guitar", "stem_other"],
  vocal_melody_pdf: ["stem_vocals", "stem_vocal"],
};

const PART_TYPE_TO_STEM_KEYS: Record<string, string[]> = {
  DRUMS: ["stem_drums"],
  BASS: ["stem_bass"],
  PIANO: ["stem_piano"],
  GUITAR1: ["stem_guitar", "stem_other"],
  GUITAR2: ["stem_guitar", "stem_other"],
  VOCAL: ["stem_vocals", "stem_vocal"],
};

/**
 * 악보 `outputKey` / `partType` → job outputs에 저장된 stem 키 목록.
 * `full_score_pdf` 등 단일 스템이 없는 파트는 빈 배열.
 */
export function resolveStemOutputKeyCandidates(
  outputKey: string | null | undefined,
  partType?: string | null | undefined,
): string[] {
  const normalizedKey = outputKey?.trim();
  if (normalizedKey === "full_score_pdf") {
    return [];
  }

  if (normalizedKey && OUTPUT_KEY_TO_STEM_KEYS[normalizedKey]) {
    return OUTPUT_KEY_TO_STEM_KEYS[normalizedKey];
  }

  const normalizedPart = partType?.trim().toUpperCase();
  if (normalizedPart && PART_TYPE_TO_STEM_KEYS[normalizedPart]) {
    return PART_TYPE_TO_STEM_KEYS[normalizedPart];
  }

  if (normalizedKey?.endsWith("_pdf")) {
    const slug = normalizedKey.slice(0, -"_pdf".length);
    return [`stem_${slug}`];
  }

  return [];
}

export function pickStemUrl(
  outputs: Record<string, string> | null | undefined,
  candidates: string[],
): string | null {
  if (!outputs || candidates.length === 0) {
    return null;
  }
  for (const key of candidates) {
    const url = outputs[key]?.trim();
    if (url) {
      return url;
    }
  }
  return null;
}
