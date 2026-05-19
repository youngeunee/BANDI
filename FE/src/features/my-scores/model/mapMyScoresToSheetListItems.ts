import { joinApiBaseAndPath, resolveApiAssetUrl } from "@/shared/config/browser-api-base";
import type { SheetListItem } from "@/shared/model/mock-sheet-library";

import type { MeScoreDto } from "../api/myScores.types";

/** `{title}_{instrument}.pdf` 에서 악기 slug (긴 것부터 매칭) */
const INSTRUMENT_FILE_SUFFIXES = [
  "guitar_melody",
  "guitar_chords",
  "vocal_melody",
  "full_score",
  "drums",
  "bass",
  "piano",
] as const;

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

function humanizeUnderscores(value: string): string {
  return value.replace(/_/g, " ").replace(/\s+/g, " ").trim();
}

function parseScoreFileName(fileName: string): { songTitle: string } {
  const base = fileName.trim().replace(/\.pdf$/i, "");
  for (const slug of INSTRUMENT_FILE_SUFFIXES) {
    const suffix = `_${slug}`;
    if (base.endsWith(suffix)) {
      const stem = base.slice(0, -suffix.length);
      if (stem.length > 0) {
        return { songTitle: humanizeUnderscores(stem) };
      }
    }
  }
  return { songTitle: humanizeUnderscores(base) || "악보" };
}

function resolveSongTitle(row: MeScoreDto): string {
  const fromApiTitle = row.title?.trim();
  if (fromApiTitle && fromApiTitle.length > 0) {
    return fromApiTitle;
  }
  const fromJob = row.jobTitle?.trim();
  if (fromJob && fromJob.length > 0) {
    return fromJob;
  }
  return parseScoreFileName(row.fileName).songTitle;
}

/** PDF 뷰어 URL — 운영 BE `/api/v1/.../pdf`, 로컬은 Next 프록시 폴백 */
function resolveScorePdfAssetUrl(row: MeScoreDto, apiBaseUrl: string): string {
  if (row.pdfViewUrl?.trim()) {
    return joinApiBaseAndPath(apiBaseUrl, row.pdfViewUrl);
  }
  const id = String(row.id);
  if (/^\d+$/.test(id)) {
    return `/api/me/scores/${id}/pdf`;
  }
  return resolveApiAssetUrl(apiBaseUrl, row.downloadUrl);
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
    const instrumentLabel =
      typeof row.displayName === "string" && row.displayName.trim().length > 0
        ? row.displayName.trim()
        : "내 악보";

    return {
      id: String(row.id),
      title: resolveSongTitle(row),
      updatedAt,
      updatedAtLabel: formatDownloadedAtLabel(row.downloadedAt),
      favorited: false,
      typeLabel: instrumentLabel,
      sourceUrl: row.sourceUrl?.trim() ?? "",
      assetUrl: resolveScorePdfAssetUrl(row, apiBaseUrl),
      pdfHttpHeaders: headers,
    };
  });
}
