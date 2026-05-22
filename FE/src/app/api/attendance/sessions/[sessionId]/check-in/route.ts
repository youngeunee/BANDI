import { proxyFaceFormRoute } from "@/app/api/face/_lib/proxy-face-route";
import { parseFaceImageForm } from "@/app/api/face/_lib/parse-face-image";
import { logFaceStubReceived, stubFaceJson } from "@/app/api/face/_lib/stub-face-response";

type RouteContext = { params: Promise<{ sessionId: string }> };

export async function POST(request: Request, context: RouteContext) {
  const { sessionId } = await context.params;
  const proxied = await proxyFaceFormRoute(
    request,
    `/api/v1/attendance/sessions/${encodeURIComponent(sessionId)}/check-in`,
  );
  if (proxied) return proxied;

  const parsed = await parseFaceImageForm(request);
  if ("error" in parsed) return parsed.error;

  logFaceStubReceived(`/api/attendance/sessions/${sessionId}/check-in`, parsed.image, parsed.formData);
  return stubFaceJson(parsed.image, parsed.formData, {
    sessionId,
    checkedInAt: new Date().toISOString(),
    message: "출석이 기록되었습니다. (스텁)",
  });
}
