import { readFile } from "node:fs/promises";
import path from "node:path";

import { isMockPdfOnDisk } from "@/mock/list-mock-sheets";
import { NextResponse } from "next/server";

const MOCK_DIR = path.join(process.cwd(), "src", "mock");

function isPathInsideMockDir(resolvedFile: string): boolean {
  const base = path.resolve(MOCK_DIR);
  const target = path.resolve(resolvedFile);
  const relative = path.relative(base, target);
  return relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative);
}

type RouteContext = { params: Promise<{ filename: string }> };

export async function GET(_request: Request, context: RouteContext) {
  const { filename: rawSegment } = await context.params;
  const filename = decodeURIComponent(rawSegment);

  if (!(await isMockPdfOnDisk(filename))) {
    return new NextResponse("Not found", { status: 404 });
  }

  const filePath = path.join(MOCK_DIR, filename);
  if (!isPathInsideMockDir(filePath)) {
    return new NextResponse("Not found", { status: 404 });
  }

  try {
    const buf = await readFile(filePath);
    return new NextResponse(buf, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(filename)}`,
        "Cache-Control": "public, max-age=3600",
      },
    });
  } catch {
    return new NextResponse("Not found", { status: 404 });
  }
}
