"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { fetchMyScores } from "@/features/my-scores/api/myScoresApi";
import { mapMyScoresToSheetListItems } from "@/features/my-scores/model/mapMyScoresToSheetListItems";
import { clearBackendAccessTokenInBrowserStorage } from "@/shared/constants/backend-auth";
import { resolveApiBaseUrl } from "@/shared/config/browser-api-base";
import { getValidBackendAccessToken } from "@/shared/lib/auth/backend-access-token";
import { isHttpError } from "@/shared/lib/http/error";
import type { SheetListItem } from "@/shared/model/mock-sheet-library";

import { SheetViewerPage } from "./SheetViewerPage";
import styles from "./RemoteSheetViewerPage.module.css";

type LoadState = "loading" | "error" | SheetListItem;

/** 숫자 id만 처리 — mock PDF 파일명과 구분 */
export function RemoteSheetViewerPage({
  sheetId,
  apiBaseUrl,
}: {
  sheetId: string;
  /** 서버 `getBasicUrl()` — 브라우저 fetch용 공개 오리진 */
  apiBaseUrl?: string | null;
}) {
  const [state, setState] = useState<LoadState>("loading");
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    const base = resolveApiBaseUrl(apiBaseUrl);
    if (!base) {
      queueMicrotask(() => {
        setMessage("로그인이 필요합니다.");
        setState("error");
      });
      return;
    }

    let cancelled = false;

    void (async () => {
      try {
        const token = await getValidBackendAccessToken(base);
        if (!token) {
          setMessage("로그인이 필요합니다.");
          setState("error");
          return;
        }
        const rows = await fetchMyScores({ baseUrl: base, accessToken: token });
        if (cancelled) {
          return;
        }
        const items = mapMyScoresToSheetListItems(base, rows, token);
        const hit = items.find((s) => s.id === sheetId);
        if (!hit) {
          setMessage("해당 악보를 찾을 수 없습니다.");
          setState("error");
          return;
        }
        setState(hit);
      } catch (e) {
        if (cancelled) {
          return;
        }
        if (isHttpError(e) && e.status === 401) {
          clearBackendAccessTokenInBrowserStorage();
          const refreshedToken = await getValidBackendAccessToken(base);
          if (refreshedToken) {
            const rows = await fetchMyScores({ baseUrl: base, accessToken: refreshedToken });
            if (cancelled) {
              return;
            }
            const items = mapMyScoresToSheetListItems(base, rows, refreshedToken);
            const hit = items.find((s) => s.id === sheetId);
            if (hit) {
              setState(hit);
              return;
            }
          }
          setMessage("로그인이 만료되었습니다. 다시 로그인해 주세요.");
        } else {
          setMessage(isHttpError(e) ? e.message : "악보를 불러오지 못했습니다.");
        }
        setState("error");
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [sheetId, apiBaseUrl]);

  if (state === "loading") {
    return (
      <div className={styles.fallbackRoot}>
        <p className={styles.fallbackText}>악보를 불러오는 중…</p>
      </div>
    );
  }

  if (state === "error") {
    return (
      <div className={styles.fallbackRoot}>
        <p className={styles.fallbackText}>{message}</p>
        <div className={styles.fallbackActions}>
          <Link className={styles.fallbackLink} href="/login">
            로그인
          </Link>
          <Link className={styles.fallbackLink} href="/">
            홈으로
          </Link>
        </div>
      </div>
    );
  }

  return <SheetViewerPage sheet={state} apiBaseUrl={apiBaseUrl} />;
}
