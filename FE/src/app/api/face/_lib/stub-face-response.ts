import { NextResponse } from "next/server";

export function stubFaceJson(
  image: Blob,
  formData: FormData,
  extra: Record<string, unknown> = {},
) {
  const captureWidth = formData.get("captureWidth");
  const captureHeight = formData.get("captureHeight");

  return NextResponse.json({
    ok: true,
    stub: true,
    receivedBytes: image.size,
    imageType: image.type || "image/jpeg",
    captureWidth: typeof captureWidth === "string" ? captureWidth : null,
    captureHeight: typeof captureHeight === "string" ? captureHeight : null,
    note: "Bandi BE가 아닌 Next.js BFF 스텁입니다. 터미널에도 수신 로그가 출력됩니다.",
    ...extra,
  });
}

export function logFaceStubReceived(
  route: string,
  image: Blob,
  formData: FormData,
) {
  const w = formData.get("captureWidth");
  const h = formData.get("captureHeight");
  console.info(
    `[face-stub] ${route} image=${image.size}B type=${image.type || "image/jpeg"} capture=${w}x${h}`,
  );
}
