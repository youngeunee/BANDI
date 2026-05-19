import { resolveApiAssetUrl } from "@/shared/config/browser-api-base";

/** pdf.js — BE 302→S3 대신 Next same-origin 프록시 (CORS 회피) */
function resolveScorePdfViewerUrl(row: MeScoreDto, apiBaseUrl: string): string {
  const id = String(row.id);
  if (/^\d+$/.test(id)) {
    return `/api/me/scores/${id}/pdf`;
  }
  return resolveApiAssetUrl(apiBaseUrl, row.downloadUrl);
}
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
      title:
        typeof row.title === "string" && row.title.trim().length > 0
          ? row.title.trim()
          : titleFromFileName(row.fileName),
      updatedAt,
      updatedAtLabel: formatDownloadedAtLabel(row.downloadedAt),
      favorited: false,
      typeLabel:
        typeof row.displayName === "string" && row.displayName.trim().length > 0
          ? row.displayName.trim()
          : "내 악보",
      sourceUrl: row.sourceUrl?.trim() ?? "",
      assetUrl: resolveScorePdfViewerUrl(row, apiBaseUrl),
      pdfHttpHeaders: headers,
    };
  });
}
