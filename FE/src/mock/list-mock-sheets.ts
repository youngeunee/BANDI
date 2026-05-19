import { readdir, stat } from "node:fs/promises";
import path from "node:path";

import type { SheetListItem } from "@/shared/model/mock-sheet-library";
import { mockPdfApiUrl } from "@/shared/model/mock-sheet-library";

const MOCK_DIR = path.join(process.cwd(), "src", "mock");

function isPathInsideMockDir(resolvedFile: string): boolean {
  const base = path.resolve(MOCK_DIR);
  const target = path.resolve(resolvedFile);
  const relative = path.relative(base, target);
  return relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative);
}

function isSafePdfBasename(name: string): boolean {
  return name.toLowerCase().endsWith(".pdf") && !/[/\\]/.test(name) && !name.includes("..");
}

function formatUpdatedLabel(mtimeMs: number): string {
  return new Date(mtimeMs).toLocaleString("ko-KR", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function toSheetItem(filename: string, mtimeMs: number): SheetListItem {
  const title = filename.replace(/\.pdf$/i, "").trim() || filename;
  return {
    id: filename,
    title,
    updatedAt: mtimeMs,
    updatedAtLabel: formatUpdatedLabel(mtimeMs),
    typeLabel: "PDF",
    sourceUrl: "",
    assetUrl: mockPdfApiUrl(filename),
  };
}

/** `src/mock` 디렉터리에 있는 PDF만 목록으로 반환합니다. */
export async function listMockSheetsFromDisk(): Promise<SheetListItem[]> {
  let names: string[];
  try {
    names = await readdir(MOCK_DIR);
  } catch {
    return [];
  }

  const items: SheetListItem[] = [];
  for (const name of names) {
    if (!isSafePdfBasename(name)) {
      continue;
    }
    const fp = path.join(MOCK_DIR, name);
    if (!isPathInsideMockDir(fp)) {
      continue;
    }
    try {
      const st = await stat(fp);
      if (!st.isFile()) {
        continue;
      }
      items.push(toSheetItem(name, st.mtimeMs));
    } catch {
      continue;
    }
  }

  return items.sort((a, b) => b.updatedAt - a.updatedAt);
}

/** 뷰어용: 해당 파일이 mock 폴더에 있으면 메타를 만듭니다. */
export async function getMockSheetByFilename(encodedOrRaw: string): Promise<SheetListItem | undefined> {
  const filename = decodeURIComponent(encodedOrRaw);
  if (!isSafePdfBasename(filename)) {
    return undefined;
  }
  const fp = path.join(MOCK_DIR, filename);
  if (!isPathInsideMockDir(fp)) {
    return undefined;
  }
  try {
    const st = await stat(fp);
    if (!st.isFile()) {
      return undefined;
    }
    return toSheetItem(filename, st.mtimeMs);
  } catch {
    return undefined;
  }
}

/** API에서 `src/mock` 안에 해당 PDF가 있는지 확인합니다. */
export async function isMockPdfOnDisk(filename: string): Promise<boolean> {
  if (!isSafePdfBasename(filename)) {
    return false;
  }
  const fp = path.join(MOCK_DIR, filename);
  if (!isPathInsideMockDir(fp)) {
    return false;
  }
  try {
    const names = await readdir(MOCK_DIR);
    if (!names.includes(filename)) {
      return false;
    }
    const st = await stat(fp);
    return st.isFile();
  } catch {
    return false;
  }
}
