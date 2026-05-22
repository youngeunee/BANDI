import { NextResponse } from "next/server";

import { getBasicUrl } from "@/shared/config/env";

/**
 * 얼굴 촬영 multipart → BandiBE 저장 API 프록시.
 * `BASE_URL` 미설정 시 null 반환(호출측 스텁 폴백).
 */
export async function proxyFaceFormRoute(
  request: Request,
  backendPath: string,
): Promise<NextResponse | null> {
  const base = getBasicUrl();
  if (!base) {
    return null;
  }

  const authorization = request.headers.get("authorization")?.trim();
  if (!authorization) {
    return NextResponse.json(
      { ok: false, error: "로그인이 필요합니다. Google 로그인 후 다시 시도해 주세요." },
      { status: 401 },
    );
  }

  const normalizedPath = backendPath.startsWith("/") ? backendPath : `/${backendPath}`;
  const upstreamUrl = `${base.replace(/\/$/, "")}${normalizedPath}`;

  let upstream: Response;
  try {
    const formData = await request.formData();
    upstream = await fetch(upstreamUrl, {
      method: "POST",
      headers: { Authorization: authorization },
      body: formData,
      cache: "no-store",
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Face API proxy failed";
    return NextResponse.json({ ok: false, error: msg }, { status: 502 });
  }

  const text = await upstream.text();
  const contentType = upstream.headers.get("content-type") ?? "application/json";

  return new NextResponse(text, {
    status: upstream.status,
    headers: { "content-type": contentType },
  });
}
