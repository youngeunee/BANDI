import { NextResponse } from "next/server";

import { getBasicUrl } from "@/shared/config/env";

/**
 * 로컬 Next(3000) — BandiBE `GET /api/v1/me/jobs/{jobId}/stem-audio` 로 프록시합니다.
 * 운영(bandi.io.kr)은 nginx가 `/api/**` 를 BE로 직접내므로 이 핸들러는 dev 전용입니다.
 */
export async function proxyStemAudioRoute(request: Request, jobId: string): Promise<NextResponse> {
  if (!/^\d+$/.test(jobId)) {
    return new NextResponse("Invalid job id", { status: 400 });
  }

  const base = getBasicUrl();
  if (!base) {
    return NextResponse.json(
      { error: "서버에 BASE_URL이 설정되어 있지 않습니다." },
      { status: 503 },
    );
  }

  const authorization = request.headers.get("authorization")?.trim();
  if (!authorization) {
    return new NextResponse("Authorization required", { status: 401 });
  }

  const incoming = new URL(request.url);
  const upstreamUrl = `${base.replace(/\/$/, "")}/api/v1/me/jobs/${jobId}/stem-audio${incoming.search}`;

  let upstream: Response;
  try {
    upstream = await fetch(upstreamUrl, {
      method: "GET",
      headers: { Authorization: authorization },
      cache: "no-store",
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Stem audio proxy failed";
    return NextResponse.json({ error: msg }, { status: 502 });
  }

  const body = await upstream.arrayBuffer();
  const contentType = upstream.headers.get("content-type") ?? "text/plain";

  return new NextResponse(body, {
    status: upstream.status,
    headers: {
      "Content-Type": contentType,
      "Cache-Control": "private, no-store",
    },
  });
}
