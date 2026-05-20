import { proxyStemAudioRoute } from "@/app/api/_lib/proxyStemAudioRoute";

type RouteContext = { params: Promise<{ jobId: string }> };

/** @deprecated 경로 호환 — `/api/v1/me/jobs/.../stem-audio` 와 동일 */
export async function GET(request: Request, context: RouteContext) {
  const { jobId } = await context.params;
  return proxyStemAudioRoute(request, jobId);
}
