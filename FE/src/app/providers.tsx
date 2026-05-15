"use client";

import type { ReactNode } from "react";
import { Suspense } from "react";
import type { Session } from "next-auth";
import { SessionProvider } from "next-auth/react";

import { BackendOAuthUrlBridge } from "./backend-oauth-url-bridge";

type AuthProvidersProps = {
  children: ReactNode;
  /** 서버 `auth()` 결과 — 클라이언트 첫 페인트에서 세션 유실·로그인 루프 방지 */
  session: Session | null;
};

export function AuthProviders({ children, session }: AuthProvidersProps) {
  return (
    <SessionProvider session={session}>
      <Suspense fallback={null}>
        <BackendOAuthUrlBridge />
      </Suspense>
      {children}
    </SessionProvider>
  );
}