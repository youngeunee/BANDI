import {
  AI_INSTRUMENT_MOCK,
  mapAiInstrumentToPartType,
} from "@/shared/lib/face-attendance-mock";

export { AI_INSTRUMENT_MOCK, mapAiInstrumentToPartType };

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

export const INSTRUMENT_RECOGNITION_FAILED_MESSAGE =
  "악기 인식에 실패했습니다.";

export class InstrumentRecognitionError extends Error {
  constructor(message = INSTRUMENT_RECOGNITION_FAILED_MESSAGE) {
    super(message);
    this.name = "InstrumentRecognitionError";
  }
}

const UNRECOGNIZED_INSTRUMENT = new Set([
  "",
  "unknown",
  "none",
  "n/a",
  "na",
  "null",
  "undefined",
]);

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

function mapInstrumentOrFail(instrument: string): {
  partType: string;
  instrumentLabel: string;
} {
  const norm = instrument.trim().toLowerCase();
  if (UNRECOGNIZED_INSTRUMENT.has(norm)) {
    throw new InstrumentRecognitionError();
  }
  return mapAiInstrumentToPartType(instrument);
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
      console.warn(`[ai-instrument] upstream ${res.status}`);
      throw new InstrumentRecognitionError();
    }

    const data: unknown = await res.json().catch(() => null);
    const ai = parseAiJsonBody(data);
    if (!ai) {
      console.warn("[ai-instrument] invalid upstream JSON");
      throw new InstrumentRecognitionError();
    }

    const mapped = mapInstrumentOrFail(ai.instrument);
    console.info("[ai-instrument] upstream ok", ai);
    return { ai, fromAi: true, ...mapped };
  } catch (err) {
    if (err instanceof InstrumentRecognitionError) {
      throw err;
    }
    console.warn("[ai-instrument] upstream error", err);
    throw new InstrumentRecognitionError();
  }
}
