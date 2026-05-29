import {
  InstrumentRecognitionError,
  recognizeInstrumentWithAi,
} from "@/app/api/face/_lib/ai-instrument-recognition";
import { parseFaceImageForm } from "@/app/api/face/_lib/parse-face-image";
import { logFaceStubReceived, stubFaceJson } from "@/app/api/face/_lib/stub-face-response";
import { NextResponse } from "next/server";

/** 얼굴 인증 후 AI 악기·사용자 인식 (연동 전 mock fallback) */
export async function POST(request: Request) {
  const parsed = await parseFaceImageForm(request);
  if ("error" in parsed) return parsed.error;

  logFaceStubReceived("/api/face/recognize-instrument", parsed.image, parsed.formData);

  let result;
  try {
    result = await recognizeInstrumentWithAi(parsed.image, parsed.formData);
  } catch (err) {
    if (err instanceof InstrumentRecognitionError) {
      return NextResponse.json({ ok: false, error: err.message }, { status: 422 });
    }
    throw err;
  }

  return stubFaceJson(parsed.image, parsed.formData, {
    ai: result.ai,
    instrument: result.ai.instrument,
    사용자: result.ai.사용자,
    partType: result.partType,
    instrumentLabel: result.instrumentLabel,
    fromAi: result.fromAi,
    message: result.fromAi
      ? `AI 인식: ${result.ai.instrument} · ${result.ai.사용자}`
      : `AI mock: ${result.ai.instrument} · ${result.ai.사용자}`,
  });
}
