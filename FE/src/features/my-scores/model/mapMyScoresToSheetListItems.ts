import { joinApiBaseAndPath, resolveApiAssetUrl } from "@/shared/config/browser-api-base";
import type { SheetListItem } from "@/shared/model/mock-sheet-library";

import type { MeScoreDto } from "../api/myScores.types";
import { folderLabelFromSourceUrl } from "./groupSheetsBySourceUrl";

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

const PLACEHOLDER_TITLES = new Set(["source", "untitled", "bandi"]);

const PART_TYPE_LABELS: Record<string, string> = {
  DRUMS: "드럼",
  BASS: "베이스",
  GUITAR1: "기타 멜로디",
  GUITAR2: "기타 코드",
  PIANO: "피아노",
  VOCAL: "보컬",
  FULL_SCORE: "풀 스코어",
};

const OUTPUT_KEY_LABELS: Record<string, string> = {
  drums_pdf: "드럼",
  bass_pdf: "베이스",
  guitar_melody_pdf: "기타 멜로디",
  guitar_chords_pdf: "기타 코드",
  piano_pdf: "피아노",
  vocal_melody_pdf: "보컬",
  full_score_pdf: "풀 스코어",
};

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

function isPlaceholderTitle(value: string): boolean {
  const normalized = value.trim().toLowerCase();
  return normalized.length === 0 || PLACEHOLDER_TITLES.has(normalized);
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

function fallbackTitleFromSourceUrl(sourceUrl: string): string | null {
  const trimmed = sourceUrl.trim();
  if (!trimmed) {
    return null;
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
      const videoId =
        url.searchParams.get("v") ||
        (host === "youtu.be" ? url.pathname.replace(/^\//, "").split("/")[0] : null) ||
        /^\/shorts\/([^/?#]+)/.exec(url.pathname)?.[1];
      if (videoId) {
        return `YouTube · ${videoId}`;
      }
      return "YouTube 악보";
    }
  } catch {
    // ignore
  }
  const label = folderLabelFromSourceUrl(trimmed);
  return label === "출처 없음" ? null : label;
}

function resolveSongTitle(row: MeScoreDto): string {
  const candidates = [
    row.jobTitle?.trim(),
    parseScoreFileName(row.fileName).songTitle,
  ].filter((value): value is string => Boolean(value));

  for (const candidate of candidates) {
    if (!isPlaceholderTitle(candidate)) {
      return candidate;
    }
  }

  const fromSource = row.sourceUrl ? fallbackTitleFromSourceUrl(row.sourceUrl) : null;
  if (fromSource) {
    return fromSource;
  }

  if (row.jobId) {
    return `악보 #${row.jobId}`;
  }
  return "악보";
}

function instrumentLabelFromFileName(fileName: string): string | null {
  const base = fileName.trim().replace(/\.pdf$/i, "");
  for (const slug of INSTRUMENT_FILE_SUFFIXES) {
    if (base.endsWith(`_${slug}`)) {
      const key = `${slug}_pdf` as keyof typeof OUTPUT_KEY_LABELS;
      if (OUTPUT_KEY_LABELS[key]) {
        return OUTPUT_KEY_LABELS[key];
      }
    }
  }
  return null;
}

function resolveInstrumentLabel(row: MeScoreDto): string | null {
  const displayName = row.displayName?.trim();
  if (displayName) {
    return displayName;
  }

  const partType = row.partType?.trim().toUpperCase();
  if (partType && PART_TYPE_LABELS[partType]) {
    return PART_TYPE_LABELS[partType];
  }

  const outputKey = row.outputKey?.trim();
  if (outputKey && OUTPUT_KEY_LABELS[outputKey]) {
    return OUTPUT_KEY_LABELS[outputKey];
  }

  const fromFile = row.fileName ? instrumentLabelFromFileName(row.fileName) : null;
  if (fromFile) {
    return fromFile;
  }

  return null;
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
    const instrumentLabel = resolveInstrumentLabel(row);

    return {
      id: String(row.id),
      title: resolveSongTitle(row),
      updatedAt,
      updatedAtLabel: formatDownloadedAtLabel(row.downloadedAt),
      favorited: Boolean(row.favorite),
      typeLabel: instrumentLabel ?? "",
      sourceUrl: row.sourceUrl?.trim() ?? "",
      assetUrl: resolveScorePdfAssetUrl(row, apiBaseUrl),
      pdfHttpHeaders: headers,
      jobId: row.jobId > 0 ? row.jobId : null,
      outputKey: row.outputKey?.trim() ?? null,
      partType: row.partType?.trim() ?? null,
    };
  });
}
