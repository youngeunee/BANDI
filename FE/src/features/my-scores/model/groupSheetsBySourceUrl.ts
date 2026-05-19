import type { SheetListItem } from "@/shared/model/mock-sheet-library";

export type SheetListGroup =
  | { kind: "single"; sheet: SheetListItem }
  | {
      kind: "folder";
      groupKey: string;
      sourceUrl: string;
      folderLabel: string;
      folderHint: string;
      sheets: SheetListItem[];
    };

/** 같은 영상·링크끼리 묶기 위한 출처 URL 정규화 */
export function normalizeSourceUrlForGroup(sourceUrl: string): string {
  const trimmed = sourceUrl.trim();
  if (!trimmed) {
    return "";
  }
  try {
    const url = new URL(trimmed);
    const host = url.hostname.replace(/^www\./i, "").toLowerCase();

    if (host === "youtu.be") {
      const id = url.pathname.replace(/^\//, "").split("/")[0];
      if (id) {
        return `youtube:${id}`;
      }
    }

    if (host === "youtube.com" || host === "m.youtube.com" || host === "music.youtube.com") {
      const videoId = url.searchParams.get("v");
      if (videoId) {
        return `youtube:${videoId}`;
      }
      const shortsMatch = /^\/shorts\/([^/?#]+)/.exec(url.pathname);
      if (shortsMatch?.[1]) {
        return `youtube:${shortsMatch[1]}`;
      }
    }

    url.hash = "";
    return url.toString();
  } catch {
    return trimmed;
  }
}

export function folderLabelFromSourceUrl(sourceUrl: string): string {
  const trimmed = sourceUrl.trim();
  if (!trimmed) {
    return "출처 없음";
  }
  try {
    const url = new URL(trimmed);
    const host = url.hostname.replace(/^www\./i, "").toLowerCase();
    if (
      host === "youtube.com" ||
      host === "m.youtube.com" ||
      host === "music.youtube.com" ||
      host === "youtu.be"
    ) {
      return "YouTube 영상";
    }
    return host;
  } catch {
    return trimmed.length > 40 ? `${trimmed.slice(0, 37)}…` : trimmed;
  }
}

function folderHintFromSourceUrl(sourceUrl: string): string {
  const trimmed = sourceUrl.trim();
  if (!trimmed) {
    return "원본 링크 없음";
  }
  try {
    const url = new URL(trimmed);
    const path = `${url.pathname}${url.search}`;
    const compact = path.length > 42 ? `${path.slice(0, 39)}…` : path;
    return compact === "/" || compact === "" ? url.hostname : compact;
  } catch {
    return trimmed.length > 48 ? `${trimmed.slice(0, 45)}…` : trimmed;
  }
}


/**
 * `sourceUrl`이 같으면 폴더로 묶고, 단일 항목은 기존 카드 그대로 노출합니다.
 */
export function groupSheetsBySourceUrl(sheets: SheetListItem[]): SheetListGroup[] {
  const buckets = new Map<string, SheetListItem[]>();

  for (const sheet of sheets) {
    const normalized = normalizeSourceUrlForGroup(sheet.sourceUrl ?? "");
    const key = normalized || `__empty__:${sheet.id}`;
    const list = buckets.get(key) ?? [];
    list.push(sheet);
    buckets.set(key, list);
  }

  const groups: SheetListGroup[] = [];

  const sheetOrder = new Map(sheets.map((sheet, index) => [sheet.id, index]));

  for (const [groupKey, items] of buckets) {
    const orderedItems = [...items].sort(
      (a, b) => (sheetOrder.get(a.id) ?? 0) - (sheetOrder.get(b.id) ?? 0),
    );
    if (orderedItems.length <= 1) {
      groups.push({ kind: "single", sheet: orderedItems[0]! });
      continue;
    }

    const sourceUrl = orderedItems[0]?.sourceUrl?.trim() ?? "";
    groups.push({
      kind: "folder",
      groupKey,
      sourceUrl,
      folderLabel: folderLabelFromSourceUrl(sourceUrl),
      folderHint: folderHintFromSourceUrl(sourceUrl),
      sheets: orderedItems,
    });
  }

  const groupSortIndex = (group: SheetListGroup) => {
    if (group.kind === "single") {
      return sheetOrder.get(group.sheet.id) ?? 0;
    }
    return Math.min(...group.sheets.map((sheet) => sheetOrder.get(sheet.id) ?? 0));
  };

  groups.sort((a, b) => groupSortIndex(a) - groupSortIndex(b));

  return groups;
}
