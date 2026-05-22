import { parseFaceImageForm } from "@/app/api/face/_lib/parse-face-image";
import { logFaceStubReceived, stubFaceJson } from "@/app/api/face/_lib/stub-face-response";

/** BFF 스텁 — BE 연동 전 로컬·태블릿 테스트용 */
export async function POST(request: Request) {
  const parsed = await parseFaceImageForm(request);
  if ("error" in parsed) return parsed.error;

  logFaceStubReceived("/api/face/enroll", parsed.image, parsed.formData);
  return stubFaceJson(parsed.image, parsed.formData, {
    enrolled: true,
    message: "얼굴 등록이 완료되었습니다. (스텁)",
  });
}
