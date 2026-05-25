import { joinApiBaseAndPath, resolveApiBaseUrl } from "@/shared/config/browser-api-base";
import { storeBackendAccessToken } from "@/shared/lib/auth/backend-access-token";

type FaceLoginResult = {
  accessToken?: unknown;
  tokenType?: unknown;
  expiresIn?: unknown;
  userId?: unknown;
  email?: unknown;
};

function getErrorMessage(payload: unknown, fallback: string): string {
  if (
    payload &&
    typeof payload === "object" &&
    "message" in payload &&
    typeof (payload as { message: unknown }).message === "string"
  ) {
    return (payload as { message: string }).message;
  }
  if (
    payload &&
    typeof payload === "object" &&
    "error" in payload &&
    typeof (payload as { error: unknown }).error === "string"
  ) {
    return (payload as { error: string }).error;
  }
  return fallback;
}

export async function signInBackendWithFaceImage(
  image: Blob,
  baseUrl = resolveApiBaseUrl(),
): Promise<string> {
  if (!baseUrl) {
    throw new Error("백엔드 API 주소가 설정되어 있지 않습니다.");
  }

  const form = new FormData();
  form.append("image", image, "face-login.jpg");

  const res = await fetch(joinApiBaseAndPath(baseUrl, "/api/v1/auth/face-login"), {
    method: "POST",
    body: form,
    credentials: "include",
    cache: "no-store",
    headers: { Accept: "application/json" },
  });
  const payload = (await res.json().catch(() => null)) as FaceLoginResult | null;
  if (!res.ok) {
    throw new Error(getErrorMessage(payload, "얼굴 로그인에 실패했습니다."));
  }

  const token = storeBackendAccessToken(payload ?? {});
  if (!token) {
    throw new Error("로그인 토큰을 받지 못했습니다.");
  }
  return token;
}
