"use client";

import { useEffect } from "react";
import { useSearchParams } from "next/navigation";

import {
  BACKEND_ACCESS_TOKEN_EXPIRES_AT_STORAGE_KEY,
  BACKEND_ACCESS_TOKEN_STORAGE_KEY,
  BACKEND_OAUTH_CALLBACK_SEARCH_KEYS,
  BACKEND_USER_META_STORAGE_KEY,
  writeBackendLoginMarkerCookie,
} from "@/shared/constants/backend-auth";

/**
 * 백엔드 Google OAuth 콜백이 `/?accessToken=...` 등으로 돌려줄 때
 * 어떤 경로에서든 토큰을 저장하고 쿼리만 제거합니다.
 * `router.replace`만 하면 이미 마운트된 화면이 토큰을 반영하지 않는 경우가 있어 전체 로드로 넘깁니다.
 */
export function BackendOAuthUrlBridge() {
  const searchParams = useSearchParams();

  useEffect(() => {
    const accessToken = searchParams.get("accessToken");
    if (!accessToken?.trim()) {
      return;
    }
    const userId = searchParams.get("userId")?.trim() ?? "";
    const email = searchParams.get("email")?.trim() ?? "";
    const expiresInRaw = searchParams.get("expiresIn")?.trim();
    const expiresIn = expiresInRaw ? Number(expiresInRaw) : null;
    try {
      localStorage.setItem(BACKEND_ACCESS_TOKEN_STORAGE_KEY, accessToken.trim());
      if (expiresIn != null && Number.isFinite(expiresIn) && expiresIn > 0) {
        localStorage.setItem(
          BACKEND_ACCESS_TOKEN_EXPIRES_AT_STORAGE_KEY,
          String(Date.now() + Math.floor(expiresIn) * 1000),
        );
      } else {
        localStorage.removeItem(BACKEND_ACCESS_TOKEN_EXPIRES_AT_STORAGE_KEY);
      }
      if (userId || email) {
        localStorage.setItem(
          BACKEND_USER_META_STORAGE_KEY,
          JSON.stringify({ userId: userId || undefined, email: email || undefined }),
        );
      }
      writeBackendLoginMarkerCookie(expiresIn);
    } catch {
      /* */
    }
    const url = new URL(window.location.href);
    for (const key of BACKEND_OAUTH_CALLBACK_SEARCH_KEYS) {
      url.searchParams.delete(key);
    }
    const qs = url.searchParams.toString();
    const nextPath = `${url.pathname}${qs ? `?${qs}` : ""}${url.hash}`;
    window.location.replace(nextPath);
  }, [searchParams]);

  return null;
}
