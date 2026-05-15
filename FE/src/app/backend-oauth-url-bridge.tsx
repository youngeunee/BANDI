"use client";

import { useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";

import {
  BACKEND_ACCESS_TOKEN_STORAGE_KEY,
  BACKEND_OAUTH_CALLBACK_SEARCH_KEYS,
  BACKEND_USER_META_STORAGE_KEY,
} from "@/shared/constants/backend-auth";

/**
 * 백엔드 Google OAuth 콜백이 `/?accessToken=...` 등으로 돌려줄 때
 * 어떤 경로에서든 토큰을 저장하고 쿼리만 제거합니다.
 */
export function BackendOAuthUrlBridge() {
  const router = useRouter();
  const searchParams = useSearchParams();

  useEffect(() => {
    const accessToken = searchParams.get("accessToken");
    if (!accessToken?.trim()) {
      return;
    }
    const userId = searchParams.get("userId")?.trim() ?? "";
    const email = searchParams.get("email")?.trim() ?? "";
    try {
      localStorage.setItem(BACKEND_ACCESS_TOKEN_STORAGE_KEY, accessToken.trim());
      if (userId || email) {
        localStorage.setItem(
          BACKEND_USER_META_STORAGE_KEY,
          JSON.stringify({ userId: userId || undefined, email: email || undefined }),
        );
      }
    } catch {
      /* */
    }
    const url = new URL(window.location.href);
    for (const key of BACKEND_OAUTH_CALLBACK_SEARCH_KEYS) {
      url.searchParams.delete(key);
    }
    const qs = url.searchParams.toString();
    router.replace(qs ? `${url.pathname}?${qs}` : url.pathname);
  }, [searchParams, router]);

  return null;
}
