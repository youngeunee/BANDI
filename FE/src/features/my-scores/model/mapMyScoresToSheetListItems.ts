import { joinApiBaseAndPath } from "@/shared/config/browser-api-base";
import type { SheetListItem } from "@/shared/model/mock-sheet-library";

import type { MeScoreDto } from "../api/myScores.types";

function formatDownloadedAtLabel(iso: string): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) {
    return iso;
  }
  return new Date(t).toLocaleString("ko-KR", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function titleFromFileName(fileName: string): string {
  const t = fileName.trim();
  if (t.toLowerCase().endsWith(".pdf")) {
    return t.slice(0, -4).trim() || t;
  }
  return t || "악보";
}

/**
 * API DTO → 메인 그리드용 `SheetListItem` (원격 PDF URL + Bearer 헤더).
 */
export function mapMyScoresToSheetListItems(
  apiBaseUrl: string,
  scores: MeScoreDto[],
  accessToken: string,
): SheetListItem[] {
  const auth = accessToken.trim();
  const headers: Record<string, string> = { Authorization: `Bearer ${auth}` };

  return scores.map((row) => {
    const downloadedMs = Date.parse(row.downloadedAt);
    const updatedAt = Number.isNaN(downloadedMs) ? 0 : downloadedMs;

    return {
      id: String(row.id),
      title: titleFromFileName(row.fileName),
      updatedAt,
      updatedAtLabel: formatDownloadedAtLabel(row.downloadedAt),
      favorited: false,
      typeLabel: "내 악보",
      assetUrl: joinApiBaseAndPath(apiBaseUrl, row.downloadUrl),
      pdfHttpHeaders: headers,
    };
  });
}
