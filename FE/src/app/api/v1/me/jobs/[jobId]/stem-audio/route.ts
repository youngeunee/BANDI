import { proxyStemAudioRoute } from "@/app/api/_lib/proxyStemAudioRoute";

type RouteContext = { params: Promise<{ jobId: string }> };

export async function GET(request: Request, context: RouteContext) {
  const { jobId } = await context.params;
  return proxyStemAudioRoute(request, jobId);
}
