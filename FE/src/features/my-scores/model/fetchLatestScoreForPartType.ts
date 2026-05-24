import { fetchMyScores } from "@/features/my-scores/api/myScoresApi";
import { mapMyScoresToSheetListItems } from "@/features/my-scores/model/mapMyScoresToSheetListItems";
import { resolveSheetPartTypeKey } from "@/features/my-scores/model/sheetInstrument";
import { resolveApiBaseUrl } from "@/shared/config/browser-api-base";
import { getValidBackendAccessToken } from "@/shared/lib/auth/backend-access-token";
import type { SheetListItem } from "@/shared/model/mock-sheet-library";

export type LatestScoreForPartType = {
  sheetId: string;
  title: string;
  instrumentLabel: string;
  updatedAtLabel: string;
};

/** AI가 `guitar` → `GUITAR1` 로 매핑해도 `GUITAR2` 악보를 찾을 수 있도록 */
export function partTypesForScoreLookup(partType: string): string[] {
  const norm = partType.trim().toUpperCase();
  if (norm === "GUITAR1" || norm === "GUITAR2") {
    return ["GUITAR1", "GUITAR2"];
  }
  return [norm];
}

function pickLatestMatching(
  sheets: SheetListItem[],
  partTypes: string[],
): SheetListItem | null {
  const allowed = new Set(partTypes.map((p) => p.trim().toUpperCase()));
  let best: SheetListItem | null = null;

  for (const sheet of sheets) {
    const key = resolveSheetPartTypeKey(sheet);
    if (!key || !allowed.has(key)) {
      continue;
    }
    if (!best || sheet.updatedAt > best.updatedAt) {
      best = sheet;
    }
  }

  return best;
}

/**
 * 인식된 `partType`에 해당하는 저장 악보 중 가장 최근 다운로드 항목.
 */
export async function fetchLatestScoreForPartType(args: {
  apiBaseUrl?: string | null;
  partType: string;
}): Promise<LatestScoreForPartType | null> {
  const base = resolveApiBaseUrl(args.apiBaseUrl);
  if (!base) {
    return null;
  }

  const token = await getValidBackendAccessToken(base);
  if (!token) {
    return null;
  }

  const dto = await fetchMyScores({ baseUrl: base, accessToken: token });
  const sheets = mapMyScoresToSheetListItems(base, dto, token);
  const match = pickLatestMatching(sheets, partTypesForScoreLookup(args.partType));
  if (!match) {
    return null;
  }

  return {
    sheetId: match.id,
    title: match.title,
    instrumentLabel: match.typeLabel || args.partType,
    updatedAtLabel: match.updatedAtLabel,
  };
}
