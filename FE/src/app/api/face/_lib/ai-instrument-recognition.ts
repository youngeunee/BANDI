/**
 * AI 악기·사용자 인식 (BE·AI 연동 전 mock)
 * - `BANDI_AI_INSTRUMENT_URL` 이 있으면 POST 시도
 * - 응답 없음·오류·미설정 시 고정 mock JSON 반환
 */

export const AI_INSTRUMENT_MOCK = {
  instrument: "guitar",
  사용자: "jiuchu",
} as const;

export type AiInstrumentPayload = {
  instrument: string;
  사용자: string;
};

export type AiInstrumentRecognition = {
  ai: AiInstrumentPayload;
  partType: string;
  instrumentLabel: string;
  fromAi: boolean;
};

export function mapAiInstrumentToPartType(instrument: string): {
  partType: string;
  instrumentLabel: string;
} {
  const norm = instrument.trim().toLowerCase();
  switch (norm) {
    case "drum":
    case "drums":
      return { partType: "DRUMS", instrumentLabel: "드럼" };
    case "bass":
      return { partType: "BASS", instrumentLabel: "베이스" };
    case "guitar":
    case "guitar1":
      return { partType: "GUITAR1", instrumentLabel: "기타" };
    case "guitar2":
      return { partType: "GUITAR2", instrumentLabel: "기타 코드" };
    case "piano":
      return { partType: "PIANO", instrumentLabel: "피아노" };
    case "vocal":
      return { partType: "VOCAL", instrumentLabel: "보컬" };
    default:
      return { partType: "GUITAR1", instrumentLabel: instrument || "기타" };
  }
}

function parseAiJsonBody(data: unknown): AiInstrumentPayload | null {
  if (!data || typeof data !== "object") return null;
  const row = data as Record<string, unknown>;
  const instrument = row.instrument ?? row.instraument;
  if (typeof instrument !== "string" || !instrument.trim()) return null;
  const user =
    typeof row.사용자 === "string"
      ? row.사용자
      : typeof row.user === "string"
        ? row.user
        : AI_INSTRUMENT_MOCK.사용자;
  return {
    instrument: instrument.trim(),
    사용자: user.trim() || AI_INSTRUMENT_MOCK.사용자,
  };
}

function mockRecognition(): AiInstrumentRecognition {
  const mapped = mapAiInstrumentToPartType(AI_INSTRUMENT_MOCK.instrument);
  return {
    ai: { ...AI_INSTRUMENT_MOCK },
    fromAi: false,
    ...mapped,
  };
}

/** 얼굴 인증 성공 후 호출 — AI 서버 POST, 실패 시 mock */
export async function recognizeInstrumentWithAi(
  image: Blob,
  formData: FormData,
): Promise<AiInstrumentRecognition> {
  const url = process.env.BANDI_AI_INSTRUMENT_URL?.trim();
  if (!url) {
    console.info("[ai-instrument] BANDI_AI_INSTRUMENT_URL 미설정 — mock", AI_INSTRUMENT_MOCK);
    return mockRecognition();
  }

  const outbound = new FormData();
  outbound.append("image", image, "face.jpg");
  const captureWidth = formData.get("captureWidth");
  const captureHeight = formData.get("captureHeight");
  if (typeof captureWidth === "string") outbound.append("captureWidth", captureWidth);
  if (typeof captureHeight === "string") outbound.append("captureHeight", captureHeight);

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12_000);
    const res = await fetch(url, {
      method: "POST",
      body: outbound,
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!res.ok) {
      console.warn(`[ai-instrument] upstream ${res.status} — mock`, AI_INSTRUMENT_MOCK);
      return mockRecognition();
    }

    const data: unknown = await res.json().catch(() => null);
    const ai = parseAiJsonBody(data);
    if (!ai) {
      console.warn("[ai-instrument] invalid upstream JSON — mock", AI_INSTRUMENT_MOCK);
      return mockRecognition();
    }

    const mapped = mapAiInstrumentToPartType(ai.instrument);
    console.info("[ai-instrument] upstream ok", ai);
    return { ai, fromAi: true, ...mapped };
  } catch (err) {
    console.warn("[ai-instrument] upstream error — mock", AI_INSTRUMENT_MOCK, err);
    return mockRecognition();
  }
}
