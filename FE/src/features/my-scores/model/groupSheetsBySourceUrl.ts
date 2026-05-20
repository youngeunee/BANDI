import type { SheetListItem } from "@/shared/model/mock-sheet-library";

export type SheetListGroup =
  | { kind: "single"; sheet: SheetListItem }
  | {
      kind: "folder";
      groupKey: string;
      sourceUrl: string;
      /** 그룹 내 악보 카드 제목(곡명) 기준 */
      folderTitle: string;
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

const PLACEHOLDER_TITLES = new Set(["source", "untitled", "bandi"]);

function isPlaceholderTitle(value: string): boolean {
  const normalized = value.trim().toLowerCase();
  return normalized.length === 0 || PLACEHOLDER_TITLES.has(normalized);
}

/** 같은 출처 폴더에 표시할 곡 제목 — 악보 `title` 다수결, 없으면 출처 라벨 */
export function folderTitleFromSheets(sheets: SheetListItem[]): string {
  const counts = new Map<string, number>();
  for (const sheet of sheets) {
    const title = sheet.title?.trim();
    if (!title || isPlaceholderTitle(title)) {
      continue;
    }
    counts.set(title, (counts.get(title) ?? 0) + 1);
  }

  let bestTitle = "";
  let bestCount = 0;
  for (const [title, count] of counts) {
    if (count > bestCount) {
      bestTitle = title;
      bestCount = count;
    }
  }
  if (bestTitle) {
    return bestTitle;
  }

  const firstTitle = sheets[0]?.title?.trim();
  if (firstTitle) {
    return firstTitle;
  }

  const sourceUrl = sheets[0]?.sourceUrl?.trim() ?? "";
  return folderLabelFromSourceUrl(sourceUrl);
}

function folderHintFromSourceUrl(sourceUrl: string): string {
  const trimmed = sourceUrl.trim();
  if (!trimmed) {
    return "원본 링크 없음";
  }
  try {
    const url = new URL(trimmed);
    const host = url.hostname.replace(/^www\./i, "");
    const path = `${url.pathname}${url.search}`;
    if (path === "/" || path === "") {
      return host;
    }
    const label = `${host}${path}`;
    return label.length > 56 ? `${label.slice(0, 53)}…` : label;
  } catch {
    const path = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
    if (path.startsWith("/watch")) {
      const label = `youtube.com${path}`;
      return label.length > 56 ? `${label.slice(0, 53)}…` : label;
    }
    return trimmed.length > 48 ? `${trimmed.slice(0, 45)}…` : trimmed;
  }
}

/** YouTube `sourceUrl` → 임베드용 video id (`youtube:ID` 정규화 재사용) */
export function extractYoutubeVideoId(sourceUrl: string): string | null {
  const key = normalizeSourceUrlForGroup(sourceUrl);
  if (!key.startsWith("youtube:")) {
    return null;
  }
  const id = key.slice("youtube:".length).trim();
  return id.length > 0 ? id : null;
}

/** 폴더 출처 URL — 표시는 `folderHint`, 클릭은 전체 YouTube 링크 */
export function folderSourceHref(sourceUrl: string): string | null {
  const trimmed = sourceUrl.trim();
  if (!trimmed) {
    return null;
  }
  try {
    return new URL(trimmed).toString();
  } catch {
    if (trimmed.startsWith("/watch")) {
      return `https://www.youtube.com${trimmed}`;
    }
    if (trimmed.startsWith("watch")) {
      return `https://www.youtube.com/${trimmed}`;
    }
    return null;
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
      folderTitle: folderTitleFromSheets(orderedItems),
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
