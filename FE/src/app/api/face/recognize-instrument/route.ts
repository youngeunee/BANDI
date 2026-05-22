import { parseFaceImageForm } from "@/app/api/face/_lib/parse-face-image";
import { logFaceStubReceived, stubFaceJson } from "@/app/api/face/_lib/stub-face-response";

/** BE·AI 연동 전 — 얼굴 프레임으로 악기 파트 추정 (스텁) */
const STUB_PART_TYPES = [
  { partType: "DRUMS", label: "드럼" },
  { partType: "BASS", label: "베이스" },
  { partType: "GUITAR1", label: "기타 멜로디" },
  { partType: "GUITAR2", label: "기타 코드" },
  { partType: "PIANO", label: "피아노" },
] as const;

export async function POST(request: Request) {
  const parsed = await parseFaceImageForm(request);
  if ("error" in parsed) return parsed.error;

  logFaceStubReceived("/api/face/recognize-instrument", parsed.image, parsed.formData);

  const idx = parsed.image.size % STUB_PART_TYPES.length;
  const pick = STUB_PART_TYPES[idx] ?? STUB_PART_TYPES[0];

  return stubFaceJson(parsed.image, parsed.formData, {
    partType: pick.partType,
    instrumentLabel: pick.label,
    confidence: 0.88,
    message: `악기 인식: ${pick.label} (스텁 — BE·AI 연동 후 교체)`,
  });
}
