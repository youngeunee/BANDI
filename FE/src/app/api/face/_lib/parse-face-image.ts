import { NextResponse } from "next/server";

export async function parseFaceImageForm(request: Request) {
  const formData = await request.formData();
  const image = formData.get("image");
  if (!(image instanceof Blob) || image.size === 0) {
    return {
      error: NextResponse.json({ ok: false, error: "image 필드가 필요합니다." }, { status: 400 }),
    };
  }
  return { image, formData };
}
