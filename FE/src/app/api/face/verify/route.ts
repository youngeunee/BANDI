import { parseFaceImageForm } from "@/app/api/face/_lib/parse-face-image";
import { logFaceStubReceived, stubFaceJson } from "@/app/api/face/_lib/stub-face-response";

export async function POST(request: Request) {
  const parsed = await parseFaceImageForm(request);
  if ("error" in parsed) return parsed.error;

  const sessionId = parsed.formData.get("sessionId");
  logFaceStubReceived("/api/face/verify", parsed.image, parsed.formData);

  return stubFaceJson(parsed.image, parsed.formData, {
    score: 0.92,
    sessionId: typeof sessionId === "string" ? sessionId : null,
    message: "얼굴 인증 성공 (스텁)",
  });
}
