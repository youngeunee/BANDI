import { isHttpError } from "@/shared/lib/http/error";

export type CaptureMeta = {
  width: number;
  height: number;
  sizeBytes: number;
  mime: string;
};

/** AI·얼굴 연동 전 고정 mock (PWA·운영 nginx 404 시 클라이언트 폴백) */
export const AI_INSTRUMENT_MOCK = {
  instrument: "guitar",
  사용자: "jiuchu",
} as const;

export type FaceMockOk = {
  ok: true;
  stub?: true;
  clientMock?: true;
  /** DB `face_captures.id` — 본인 확인·감사 추적용 */
  captureId?: number;
  imageUrl?: string;
  receivedBytes?: number;
  message?: string;
  score?: number;
  sessionId?: string | null;
  enrolled?: boolean;
  checkedInAt?: string;
  performanceStartedAt?: string;
  partType?: string;
  instrumentLabel?: string;
  confidence?: number;
  ai?: { instrument: string; 사용자: string };
  instrument?: string;
  사용자?: string;
  fromAi?: boolean;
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

/** 운영 nginx가 `/api/face/*` 를 BE로 넘겨 404·not_found 가 나는 경우 */
export function isFaceApiUnavailable(error: unknown): boolean {
  if (!isHttpError(error)) return false;
  if (error.status === 404 || error.status === 405 || error.status === 502 || error.status === 503) {
    return true;
  }
  const hay = `${error.message} ${error.code ?? ""} ${error.body?.code ?? ""}`.toLowerCase();
  return (
    hay.includes("not_found") ||
    hay.includes("not found") ||
    hay.includes("cannot post") ||
    hay.includes("no static resource")
  );
}

function baseMock(meta?: CaptureMeta, extra: Partial<FaceMockOk> = {}): FaceMockOk {
  return {
    ok: true,
    stub: true,
    clientMock: true,
    receivedBytes: meta?.sizeBytes,
    message: "클라이언트 mock (BFF 미도달 또는 not_found)",
    ...extra,
  };
}

export function mockFaceEnroll(meta?: CaptureMeta): FaceMockOk {
  return baseMock(meta, {
    enrolled: true,
    message: "얼굴 등록 mock",
  });
}

export function mockFaceVerify(meta?: CaptureMeta, sessionId?: string): FaceMockOk {
  return baseMock(meta, {
    score: 0.92,
    sessionId: sessionId ?? null,
    message: "얼굴 인증 mock",
  });
}

export function mockRecognizeInstrument(meta?: CaptureMeta): FaceMockOk {
  const mapped = mapAiInstrumentToPartType(AI_INSTRUMENT_MOCK.instrument);
  return baseMock(meta, {
    ai: { ...AI_INSTRUMENT_MOCK },
    instrument: AI_INSTRUMENT_MOCK.instrument,
    사용자: AI_INSTRUMENT_MOCK.사용자,
    partType: mapped.partType,
    instrumentLabel: mapped.instrumentLabel,
    fromAi: false,
    message: `AI mock: ${AI_INSTRUMENT_MOCK.instrument} · ${AI_INSTRUMENT_MOCK.사용자}`,
  });
}

export function mockSessionCheckIn(meta?: CaptureMeta): FaceMockOk {
  return baseMock(meta, {
    checkedInAt: new Date().toISOString(),
    message: "출석 확인 mock",
  });
}

export function mockSessionPerformance(meta?: CaptureMeta): FaceMockOk {
  return baseMock(meta, {
    performanceStartedAt: new Date().toISOString(),
    message: "연주자 확인 mock",
  });
}
