"use client";

import Link from "next/link";
import { signIn, signOut } from "next-auth/react";
import type { Session } from "next-auth";

import { buildBackendGoogleOAuthStartUrl } from "@/shared/lib/auth/build-backend-oauth-url";

import styles from "./LoginPage.module.css";

export type LoginViewProps = {
  session: Session | null;
  callbackUrl: string;
  /** 명세: GET 시 `redirect_uri` 쿼리 후 302 → Google OAuth URL (전체 URL 권장) */
  backendOAuthStartUrl?: string;
  /** `NEXT_PUBLIC_OAUTH_REDIRECT_URI` 없을 때 서버에서 `BASIC_URL` 기준으로 넘김 */
  oauthPostLoginRedirectDefault?: string;
  nextAuthConfigured: boolean;
  backendLoggedIn: boolean;
};

export function LoginView({
  session,
  callbackUrl,
  backendOAuthStartUrl,
  oauthPostLoginRedirectDefault,
  nextAuthConfigured,
  backendLoggedIn,
}: LoginViewProps) {
  const safeCallback =
    callbackUrl.startsWith("/") && !callbackUrl.startsWith("//") ? callbackUrl : "/";

  const loginConfigured = Boolean(backendOAuthStartUrl || nextAuthConfigured);

  const signedIn = !!session?.user || backendLoggedIn;

  function startBackendGoogleOAuth() {
    if (!backendOAuthStartUrl) {
      return;
    }
    const fromPublicEnv = process.env.NEXT_PUBLIC_OAUTH_REDIRECT_URI?.trim();
    const redirectUri =
      (fromPublicEnv && fromPublicEnv.length > 0
        ? fromPublicEnv
        : oauthPostLoginRedirectDefault?.trim()) ||
      new URL(safeCallback, window.location.origin).href;
    window.location.assign(buildBackendGoogleOAuthStartUrl(backendOAuthStartUrl, redirectUri));
  }

  return (
    <div className={styles.root}>
      <div className={styles.panel}>
        <h1 className={styles.title}>계정 · 로그인</h1>

        {!loginConfigured ? (
          <p className={styles.warn}>
            <strong>BASIC_URL</strong>(또는 <code className={styles.code}>NEXT_PUBLIC_AUTH_OAUTH_ENTRY</code>) 또는
            NextAuth용 <code className={styles.code}>AUTH_GOOGLE_ID</code>,{" "}
            <code className={styles.code}>AUTH_GOOGLE_SECRET</code>, <code className={styles.code}>AUTH_SECRET</code>를
            설정해 주세요.
          </p>
        ) : null}

        {signedIn ? (
          <div className={styles.signed}>
            <p className={styles.userLine}>
              <span className={styles.label}>로그인됨</span>
              <span className={styles.email}>
                {session?.user?.email ??
                  session?.user?.name ??
                  (backendLoggedIn ? "백엔드 세션으로 로그인된 상태입니다." : "사용자")}
              </span>
            </p>
            <div className={styles.actions}>
              <Link href="/" className={styles.primaryLink}>
                내 악보로 이동
              </Link>
              {session?.user ? (
                <button
                  type="button"
                  className={styles.outlineBtn}
                  onClick={() => signOut({ callbackUrl: "/login" })}
                >
                  로그아웃 (NextAuth)
                </button>
              ) : (
                <p className={styles.hintMuted}>백엔드 로그아웃은 API/쿠키 정책에 맞게 별도 제공해 주세요.</p>
              )}
            </div>
          </div>
        ) : (
          <div className={styles.actions}>
            {backendOAuthStartUrl ? (
              <button type="button" className={styles.googleBtn} onClick={startBackendGoogleOAuth}>
                <GoogleGlyph />
                Google로 계속하기
              </button>
            ) : null}
            {!backendOAuthStartUrl && nextAuthConfigured ? (
              <button
                type="button"
                className={styles.googleBtn}
                onClick={() => signIn("google", { callbackUrl: safeCallback })}
              >
                <GoogleGlyph />
                Google로 계속하기
              </button>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}

function GoogleGlyph() {
  return (
    <span className={styles.googleGlyph} aria-hidden>
      <svg viewBox="0 0 24 24" width="20" height="20">
        <path
          fill="#4285F4"
          d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
        />
        <path
          fill="#34A853"
          d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
        />
        <path
          fill="#FBBC05"
          d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
        />
        <path
          fill="#EA4335"
          d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
        />
      </svg>
    </span>
  );
}
