import { NextResponse } from "next/server";

import {
  pickStemUrl,
  resolveStemOutputKeyCandidates,
} from "@/features/music-job/model/resolveStemOutputKey";
import { getBasicUrl } from "@/shared/config/env";

type RouteContext = { params: Promise<{ jobId: string }> };

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null;
}

/**
 * job outputs의 stem WAV — S3 CORS 없이 same-origin으로 스트리밍합니다.
 */
export async function GET(request: Request, context: RouteContext) {
  const { jobId } = await context.params;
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

  const { searchParams } = new URL(request.url);
  const outputKey = searchParams.get("outputKey")?.trim() || null;
  const partType = searchParams.get("partType")?.trim() || null;

  const jobUrl = `${base.replace(/\/$/, "")}/api/v1/jobs/${jobId}`;
  let jobPayload: unknown;
  try {
    const jobRes = await fetch(jobUrl, {
      method: "GET",
      headers: { Authorization: authorization, Accept: "application/json" },
      cache: "no-store",
    });
    const text = await jobRes.text();
    if (!jobRes.ok) {
      return new NextResponse(text, {
        status: jobRes.status,
        headers: { "content-type": jobRes.headers.get("content-type") ?? "text/plain" },
      });
    }
    jobPayload = text.trim() ? JSON.parse(text) : null;
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Job fetch failed";
    return NextResponse.json({ error: msg }, { status: 502 });
  }

  const outputs =
    isRecord(jobPayload) && isRecord(jobPayload.outputs)
      ? (jobPayload.outputs as Record<string, string>)
      : null;

  const stemUrl = pickStemUrl(outputs, resolveStemOutputKeyCandidates(outputKey, partType));
  if (!stemUrl) {
    return new NextResponse("Stem audio not found for this score part", { status: 404 });
  }

  let audioRes: Response;
  try {
    audioRes = await fetch(stemUrl, { redirect: "follow", cache: "no-store" });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Stem fetch failed";
    return NextResponse.json({ error: msg }, { status: 502 });
  }

  if (!audioRes.ok) {
    const text = await audioRes.text();
    return new NextResponse(text, {
      status: audioRes.status,
      headers: { "content-type": audioRes.headers.get("content-type") ?? "text/plain" },
    });
  }

  const body = await audioRes.arrayBuffer();
  const contentType =
    audioRes.headers.get("content-type") ??
    (stemUrl.toLowerCase().includes(".mp3") ? "audio/mpeg" : "audio/wav");

  return new NextResponse(body, {
    status: 200,
    headers: {
      "Content-Type": contentType,
      "Cache-Control": "private, no-store",
    },
  });
}
