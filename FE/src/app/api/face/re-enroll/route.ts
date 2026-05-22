import { proxyFaceFormRoute } from "@/app/api/face/_lib/proxy-face-route";
import { parseFaceImageForm } from "@/app/api/face/_lib/parse-face-image";
import { logFaceStubReceived, stubFaceJson } from "@/app/api/face/_lib/stub-face-response";

export async function POST(request: Request) {
  const proxied = await proxyFaceFormRoute(request, "/api/v1/face/re-enroll");
  if (proxied) return proxied;

  const parsed = await parseFaceImageForm(request);
  if ("error" in parsed) return parsed.error;

  logFaceStubReceived("/api/face/re-enroll", parsed.image, parsed.formData);
  return stubFaceJson(parsed.image, parsed.formData, {
    enrolled: true,
    message: "얼굴 재등록이 완료되었습니다. (스텁)",
  });
}
