"use client";

import { useCallback, useEffect, useState } from "react";

import {
  BACKEND_ACCESS_TOKEN_STORAGE_KEY,
  clearBackendAccessTokenInBrowserStorage,
} from "@/shared/constants/backend-auth";
import { resolveApiBaseUrl } from "@/shared/config/browser-api-base";
import type { SheetListItem } from "@/shared/model/mock-sheet-library";
import { isHttpError } from "@/shared/lib/http/error";

import { fetchMyScores, markScoreFavorite, unmarkScoreFavorite } from "../api/myScoresApi";
import { BANDI_MY_SCORES_REFRESH_EVENT } from "../constants";
import { mapMyScoresToSheetListItems } from "./mapMyScoresToSheetListItems";

function readAccessToken(): string | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    const t = localStorage.getItem(BACKEND_ACCESS_TOKEN_STORAGE_KEY)?.trim();
    return t && t.length > 0 ? t : null;
  } catch {
    return null;
  }
}

export type NoFetchReason = null | "no_api_base" | "no_token";

/**
 * `GET /api/v1/me/scores` 만 사용합니다. mock 디스크 목록은 사용하지 않습니다.
 */
export function useMyScoresSheetList(serverApiBaseUrl?: string | null): {
  sheets: SheetListItem[];
  isListLoading: boolean;
  noFetchReason: NoFetchReason;
  remoteLoadError: string | null;
  toggleFavorite: (scoreId: string) => Promise<void>;
} {
  const [sheets, setSheets] = useState<SheetListItem[]>([]);
  const [isListLoading, setIsListLoading] = useState(true);
  const [noFetchReason, setNoFetchReason] = useState<NoFetchReason>(null);
  const [remoteLoadError, setRemoteLoadError] = useState<string | null>(null);
  const [eventRefreshTick, setEventRefreshTick] = useState(0);

  useEffect(() => {
    const onRefresh = () => {
      setEventRefreshTick((n) => n + 1);
    };
    window.addEventListener(BANDI_MY_SCORES_REFRESH_EVENT, onRefresh);
    return () => {
      window.removeEventListener(BANDI_MY_SCORES_REFRESH_EVENT, onRefresh);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    queueMicrotask(() => {
      if (cancelled) {
        return;
      }
      setIsListLoading(true);
      setRemoteLoadError(null);

      const base = resolveApiBaseUrl(serverApiBaseUrl);
      const token = readAccessToken();

      if (!base) {
        setNoFetchReason("no_api_base");
        setSheets([]);
        setIsListLoading(false);
        return;
      }
      if (!token) {
        setNoFetchReason("no_token");
        setSheets([]);
        setIsListLoading(false);
        return;
      }

      setNoFetchReason(null);

      void (async () => {
        try {
          const dto = await fetchMyScores({ baseUrl: base, accessToken: token });
          if (cancelled) {
            return;
          }
          setSheets(mapMyScoresToSheetListItems(base, dto, token));
        } catch (e) {
          if (cancelled) {
            return;
          }
          if (isHttpError(e) && e.status === 401) {
            clearBackendAccessTokenInBrowserStorage();
            setNoFetchReason("no_token");
            setRemoteLoadError(null);
            setSheets([]);
            return;
          }
          const msg = isHttpError(e) ? e.message : e instanceof Error ? e.message : "목록을 불러오지 못했습니다.";
          setRemoteLoadError(msg);
          setSheets([]);
        } finally {
          if (!cancelled) {
            setIsListLoading(false);
          }
        }
      })();
    });

    return () => {
      cancelled = true;
    };
  }, [serverApiBaseUrl, eventRefreshTick]);

  const toggleFavorite = useCallback(
    async (scoreId: string) => {
      const base = resolveApiBaseUrl(serverApiBaseUrl);
      const token = readAccessToken();
      if (!base || !token) {
        return;
      }

      const numericId = Number(scoreId);
      if (!Number.isFinite(numericId) || numericId <= 0) {
        return;
      }

      let previousFavorited: boolean | null = null;

      setSheets((prev) => {
        const current = prev.find((row) => row.id === scoreId);
        if (!current) {
          return prev;
        }
        previousFavorited = Boolean(current.favorited);
        const nextFavorited = !previousFavorited;
        return prev.map((row) =>
          row.id === scoreId ? { ...row, favorited: nextFavorited } : row,
        );
      });

      if (previousFavorited == null) {
        return;
      }

      try {
        const response = previousFavorited
          ? await unmarkScoreFavorite({ baseUrl: base, accessToken: token, scoreId: numericId })
          : await markScoreFavorite({ baseUrl: base, accessToken: token, scoreId: numericId });
        setSheets((prev) =>
          prev.map((row) =>
            row.id === scoreId ? { ...row, favorited: Boolean(response.favorite) } : row,
          ),
        );
      } catch (e) {
        if (isHttpError(e) && e.status === 401) {
          clearBackendAccessTokenInBrowserStorage();
          setNoFetchReason("no_token");
          setSheets([]);
          return;
        }
        setSheets((prev) =>
          prev.map((row) =>
            row.id === scoreId ? { ...row, favorited: previousFavorited! } : row,
          ),
        );
      }
    },
    [serverApiBaseUrl],
  );

  return {
    sheets,
    isListLoading,
    noFetchReason,
    remoteLoadError,
    toggleFavorite,
  };
}
