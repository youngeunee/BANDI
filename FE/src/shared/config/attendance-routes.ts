/**
 * 출석·연주자 확인 (각자 태블릿, 1회 얼굴 등록 + 세션마다 인증)
 *
 * App Router 경로와 BFF API 경로를 한곳에서 관리합니다.
 */

/** 얼굴 등록·재등록 */
export const ATTENDANCE_FACE_PATHS = {
  enroll: "/attendance/face/enroll",
  reEnroll: "/attendance/face/re-enroll",
} as const;

/** 세션(수업·연주) */
export const ATTENDANCE_SESSION_PATHS = {
  list: "/attendance/sessions",
  detail: (sessionId: string) =>
    `/attendance/sessions/${encodeURIComponent(sessionId)}`,
  checkIn: (sessionId: string) =>
    `/attendance/sessions/${encodeURIComponent(sessionId)}/check-in`,
  performance: (sessionId: string) =>
    `/attendance/sessions/${encodeURIComponent(sessionId)}/performance`,
} as const;

/** PWA 아이콘 실행 시 진입 (manifest start_url) */
export const ATTENDANCE_LAUNCH_PATH = "/attendance/launch";

/** 태블릿 허브·설정 */
export const ATTENDANCE_PATHS = {
  hub: "/attendance",
  launch: ATTENDANCE_LAUNCH_PATH,
  ...ATTENDANCE_FACE_PATHS,
  sessions: ATTENDANCE_SESSION_PATHS.list,
} as const;

export const FACE_ENROLLED_STORAGE_KEY = "bandi_face_enrolled";

/** PWA 시작 시 AI 악기 인식 결과 → 메인 필터 */
export const PWA_INSTRUMENT_STORAGE_KEY = "bandi_pwa_instrument";

/**
 * 이번 PWA 실행(탭/앱 세션)에서 얼굴·악기 인식 완료 여부.
 * sessionStorage — 앱을 닫았다 열면 비워져 다시 launch 로 인식.
 */
export const PWA_SESSION_RECOGNIZED_KEY = "bandi_pwa_session_recognized";

export function markPwaSessionRecognized(): void {
  try {
    window.sessionStorage.setItem(PWA_SESSION_RECOGNIZED_KEY, "1");
  } catch {
    /* ignore */
  }
}

export function isPwaSessionRecognized(): boolean {
  try {
    return window.sessionStorage.getItem(PWA_SESSION_RECOGNIZED_KEY) === "1";
  } catch {
    return false;
  }
}

export type AttendanceFacePath =
  (typeof ATTENDANCE_FACE_PATHS)[keyof typeof ATTENDANCE_FACE_PATHS];

export type AttendanceStaticPath =
  | typeof ATTENDANCE_PATHS.hub
  | typeof ATTENDANCE_PATHS.enroll
  | typeof ATTENDANCE_PATHS.reEnroll
  | typeof ATTENDANCE_PATHS.sessions;

/**
 * Next.js BFF → Bandi BE (예정) 프록시 경로
 * - enroll / verify / check-in: 촬영본 S3 + `face_captures` 테이블 저장 (본인 확인용)
 * - verify: 로그인 userId 기준 1:1 인증 (출석·연주 공통, BE `/api/v1/face/*`)
 */
export const ATTENDANCE_API_PATHS = {
  faceEnroll: "/api/v1/face/enroll",
  faceReEnroll: "/api/v1/face/re-enroll",
  faceVerify: "/api/v1/face/verify",
  /** 얼굴 인증 후 AI 악기 인식 (`BANDI_AI_INSTRUMENT_URL`, 실패 시 mock) */
  faceRecognizeInstrument: "/api/face/recognize-instrument",
  faceStatus: "/api/face/status",
  sessions: "/api/attendance/sessions",
  session: (sessionId: string) =>
    `/api/attendance/sessions/${encodeURIComponent(sessionId)}`,
  sessionCheckIn: (sessionId: string) =>
    `/api/attendance/sessions/${encodeURIComponent(sessionId)}/check-in`,
  sessionPerformance: (sessionId: string) =>
    `/api/attendance/sessions/${encodeURIComponent(sessionId)}/performance`,
} as const;

/** `check-in` 완료 후 돌아갈 세션 상세 */
export function attendanceAfterCheckInPath(sessionId: string): string {
  return ATTENDANCE_SESSION_PATHS.detail(sessionId);
}

/** 등록 완료 후: `returnTo`가 있으면 해당 경로, 없으면 허브 */
export function attendanceAfterEnrollPath(returnTo?: string | null): string {
  if (returnTo && returnTo.startsWith("/attendance")) return returnTo;
  return ATTENDANCE_PATHS.hub;
}

/** 세션 딥링크 (QR·알림): 태블릿에서 바로 세션 상세 */
export function attendanceSessionDeepLink(sessionId: string): string {
  return ATTENDANCE_SESSION_PATHS.detail(sessionId);
}
