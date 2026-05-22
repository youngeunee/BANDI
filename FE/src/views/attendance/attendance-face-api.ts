import {
  ATTENDANCE_API_PATHS,
  FACE_ENROLLED_STORAGE_KEY,
} from "@/shared/config/attendance-routes";
import { http } from "@/shared/lib/http/client";

export type FaceApiOk = {
  ok: true;
  stub?: boolean;
  receivedBytes?: number;
  imageType?: string;
  captureWidth?: string | null;
  captureHeight?: string | null;
  note?: string;
  score?: number;
  message?: string;
  sessionId?: string | null;
  checkedInAt?: string;
  performanceStartedAt?: string;
  enrolled?: boolean;
  partType?: string;
  instrumentLabel?: string;
  confidence?: number;
  /** AI 원본 응답 — `{ instrument: "guitar", 사용자: "jiuchu" }` */
  ai?: { instrument: string; 사용자: string };
  instrument?: string;
  사용자?: string;
  fromAi?: boolean;
};

export type PwaStartResult = {
  enrolled?: FaceApiOk;
  verify: FaceApiOk;
  instrument: FaceApiOk;
};
export type FaceApiErr = { ok?: false; error: string };

export type CaptureMeta = {
  width: number;
  height: number;
  sizeBytes: number;
  mime: string;
};

function formWithImage(
  image: Blob,
  extra?: Record<string, string>,
  meta?: CaptureMeta,
): FormData {
  const fd = new FormData();
  fd.append("image", image, "face.jpg");
  if (meta) {
    fd.append("captureWidth", String(meta.width));
    fd.append("captureHeight", String(meta.height));
  }
  if (extra) {
    for (const [k, v] of Object.entries(extra)) {
      fd.append(k, v);
    }
  }
  return fd;
}

export async function postFaceEnroll(
  image: Blob,
  meta?: CaptureMeta,
): Promise<FaceApiOk> {
  return http.postFormData<FaceApiOk>(
    ATTENDANCE_API_PATHS.faceEnroll,
    formWithImage(image, undefined, meta),
  );
}

export async function postFaceReEnroll(
  image: Blob,
  meta?: CaptureMeta,
): Promise<FaceApiOk> {
  return http.postFormData<FaceApiOk>(
    ATTENDANCE_API_PATHS.faceReEnroll,
    formWithImage(image, undefined, meta),
  );
}

export async function postFaceVerify(
  image: Blob,
  sessionId?: string,
  meta?: CaptureMeta,
): Promise<FaceApiOk> {
  return http.postFormData<FaceApiOk>(
    ATTENDANCE_API_PATHS.faceVerify,
    formWithImage(image, sessionId ? { sessionId } : undefined, meta),
  );
}

export async function postSessionCheckIn(
  sessionId: string,
  image: Blob,
  meta?: CaptureMeta,
): Promise<{ verify: FaceApiOk; checkIn: FaceApiOk }> {
  const verify = await postFaceVerify(image, sessionId, meta);
  if (!verify.ok) {
    throw new Error("얼굴 인증에 실패했습니다.");
  }
  const checkIn = await http.postFormData<FaceApiOk>(
    ATTENDANCE_API_PATHS.sessionCheckIn(sessionId),
    formWithImage(image, { verified: "1" }, meta),
  );
  return { verify, checkIn };
}

export async function postSessionPerformance(
  sessionId: string,
  image: Blob,
  meta?: CaptureMeta,
): Promise<{ verify: FaceApiOk; performance: FaceApiOk }> {
  const verify = await postFaceVerify(image, sessionId, meta);
  if (!verify.ok) {
    throw new Error("얼굴 인증에 실패했습니다.");
  }
  const performance = await http.postFormData<FaceApiOk>(
    ATTENDANCE_API_PATHS.sessionPerformance(sessionId),
    formWithImage(image, { verified: "1" }, meta),
  );
  return { verify, performance };
}

export async function postRecognizeInstrument(
  image: Blob,
  meta?: CaptureMeta,
): Promise<FaceApiOk> {
  return http.postFormData<FaceApiOk>(
    ATTENDANCE_API_PATHS.faceRecognizeInstrument,
    formWithImage(image, undefined, meta),
  );
}

function isEnrolledLocally(): boolean {
  try {
    return window.localStorage.getItem(FACE_ENROLLED_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

/** PWA 실행: (미등록 시 등록) → 얼굴 인증 → AI 악기 인식 */
export async function postPwaStart(
  image: Blob,
  meta?: CaptureMeta,
): Promise<PwaStartResult> {
  let enrolled: FaceApiOk | undefined;
  if (!isEnrolledLocally()) {
    enrolled = await postFaceEnroll(image, meta);
  }
  const verify = await postFaceVerify(image, undefined, meta);
  if (!verify.ok) {
    throw new Error("얼굴 인증에 실패했습니다.");
  }
  const instrument = await postRecognizeInstrument(image, meta);
  const partType = instrument.partType?.trim();
  if (!partType) {
    throw new Error("악기 인식 결과가 없습니다.");
  }
  return { enrolled, verify, instrument: { ...instrument, partType } };
}
