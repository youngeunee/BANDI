import type { SheetListItem } from "@/shared/model/mock-sheet-library";

/** `partType` 필터 순서 */
export const PART_TYPE_ORDER = [
  "DRUMS",
  "BASS",
  "GUITAR1",
  "GUITAR2",
  "PIANO",
  "VOCAL",
  "FULL_SCORE",
] as const;

export type PartTypeFilterKey = "ALL" | (typeof PART_TYPE_ORDER)[number] | string;

export const PART_TYPE_LABELS: Record<string, string> = {
  DRUMS: "드럼",
  BASS: "베이스",
  GUITAR1: "기타 멜로디",
  GUITAR2: "기타 코드",
  PIANO: "피아노",
  VOCAL: "보컬",
  FULL_SCORE: "풀 스코어",
};

export function partTypeLabel(key: string): string {
  return PART_TYPE_LABELS[key] ?? key;
}

export function resolveSheetPartTypeKey(sheet: SheetListItem): string | null {
  const partType = sheet.partType?.trim().toUpperCase();
  if (partType) {
    return partType;
  }
  if (sheet.typeLabel) {
    for (const [key, label] of Object.entries(PART_TYPE_LABELS)) {
      if (label === sheet.typeLabel.trim()) {
        return key;
      }
    }
  }
  return null;
}

export function filterSheetsByPartType(
  sheets: SheetListItem[],
  filter: PartTypeFilterKey,
): SheetListItem[] {
  if (filter === "ALL") {
    return sheets;
  }
  return sheets.filter((sheet) => resolveSheetPartTypeKey(sheet) === filter);
}

export function collectPartTypeFilterOptions(
  sheets: SheetListItem[],
): { key: PartTypeFilterKey; label: string }[] {
  const keys = new Set<string>();
  for (const sheet of sheets) {
    const key = resolveSheetPartTypeKey(sheet);
    if (key) {
      keys.add(key);
    }
  }

  const options: { key: PartTypeFilterKey; label: string }[] = [{ key: "ALL", label: "전체" }];
  for (const key of PART_TYPE_ORDER) {
    if (keys.has(key)) {
      options.push({ key, label: partTypeLabel(key) });
    }
  }
  for (const key of keys) {
    if (!(PART_TYPE_ORDER as readonly string[]).includes(key)) {
      options.push({ key, label: partTypeLabel(key) });
    }
  }
  return options;
}
