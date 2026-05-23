"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { getSession, signIn, signOut, useSession } from "next-auth/react";
import type { Session } from "next-auth";
import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import { LogOut, Mail, Music2, UserRound } from "lucide-react";

import {
  BACKEND_USER_META_STORAGE_KEY,
  clearBackendAccessTokenInBrowserStorage,
  hasBackendAccessTokenInBrowserStorage,
} from "@/shared/constants/backend-auth";
import { buildBackendGoogleOAuthStartUrl } from "@/shared/lib/auth/build-backend-oauth-url";
import {
  getBrowserLocalOAuthRedirectRoot,
  isLocalDevHostname,
} from "@/shared/lib/auth/resolve-local-public-origin";
import { resolveApiBaseUrl, joinApiBaseAndPath } from "@/shared/config/browser-api-base";
import {
  PLAY_POSITION_OPTIONS,
  PLAY_POSITION_STORAGE_KEY,
  type PlayPositionId,
} from "@/shared/constants/play-position";

import styles from "./LoginPage.module.css";

function readBackendTokenPresent(): boolean {
  return hasBackendAccessTokenInBrowserStorage();
}

function readBackendUserMetaFromStorage(): {
  userId?: string;
  email?: string;
} | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    const raw = localStorage.getItem(BACKEND_USER_META_STORAGE_KEY);
    if (!raw?.trim()) {
      return null;
    }
    return JSON.parse(raw) as { userId?: string; email?: string };
  } catch {
    return null;
  }
}

export type LoginViewProps = {
  session: Session | null;
  callbackUrl: string;
  /** 명세: GET 시 `redirect_uri` 쿼리 후 302 → Google OAuth URL (전체 URL 권장) */
  backendOAuthStartUrl?: string;
  /** `NEXT_PUBLIC_OAUTH_REDIRECT_URI` 없을 때 서버에서 `BASE_URL` 기준으로 넘김 */
  oauthPostLoginRedirectDefault?: string;
  nextAuthConfigured: boolean;
  backendLoggedIn: boolean;
};

export function LoginView({
  session: serverSession,
  callbackUrl,
  backendOAuthStartUrl,
  oauthPostLoginRedirectDefault,
  nextAuthConfigured,
  backendLoggedIn,
}: LoginViewProps) {
  const router = useRouter();
  const { data: clientSession, status } = useSession();
  /**
   * 서버 `auth()`로 넘어온 세션에 user 가 있으면 우선 반영 (OAuth 직후 클라이언트가 잠깐 unauthenticated 인 경우).
   * 클라이언트가 authenticated 이면 최신 클라이언트 세션을 사용.
   */
  const session = useMemo(() => {
    if (status === "authenticated" && clientSession?.user) {
      return clientSession;
    }
    if (serverSession?.user) {
      return serverSession;
    }
    if (status === "loading") {
      return clientSession ?? serverSession;
    }
    return clientSession ?? serverSession;
  }, [clientSession, serverSession, status]);

  useEffect(() => {
    void getSession();
  }, []);

  const [backendUserMeta, setBackendUserMeta] = useState<{
    userId?: string;
    email?: string;
  } | null>(null);

  const [hasBackendAccessToken, setHasBackendAccessToken] = useState(false);

  /** 서버가 모를 때(JWT가 localStorage에만 있을 수 있음) 첫 페인트에 Google 버튼을 그리지 않기 위한 게이트 */
  const needsClientAuthShell = !Boolean(serverSession?.user) && !backendLoggedIn;
  const [authShellReady, setAuthShellReady] = useState(() => !needsClientAuthShell);

  /** localStorage는 동기. paint 전에 반영 */
  useLayoutEffect(() => {
    queueMicrotask(() => {
      setHasBackendAccessToken(readBackendTokenPresent());
      setBackendUserMeta(readBackendUserMetaFromStorage());
      if (needsClientAuthShell) {
        setAuthShellReady(true);
      }
    });
  }, [needsClientAuthShell]);

  const safeCallback =
    callbackUrl.startsWith("/") && !callbackUrl.startsWith("//") ? callbackUrl : "/";

  const loginConfigured = Boolean(backendOAuthStartUrl || nextAuthConfigured);

  const signedIn =
    Boolean(session?.user) || backendLoggedIn || hasBackendAccessToken;

  const [positionLabel, setPositionLabel] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    function readPosition() {
      try {
        const raw = localStorage.getItem(PLAY_POSITION_STORAGE_KEY) as PlayPositionId | null;
        const opt = raw ? PLAY_POSITION_OPTIONS.find((o) => o.id === raw) : undefined;
        setPositionLabel(opt ? opt.label : null);
      } catch {
        setPositionLabel(null);
      }
    }
    readPosition();
    window.addEventListener("focus", readPosition);
    return () => window.removeEventListener("focus", readPosition);
  }, []);

  function startBackendGoogleOAuth() {
    if (!backendOAuthStartUrl) {
      return;
    }
    const fromPublicEnv = process.env.NEXT_PUBLIC_OAUTH_REDIRECT_URI?.trim();
    const redirectUri =
      (typeof window !== "undefined" && isLocalDevHostname(window.location.hostname)
        ? `${window.location.origin}/`
        : undefined) ||
      getBrowserLocalOAuthRedirectRoot() ||
      (fromPublicEnv && fromPublicEnv.length > 0 ? fromPublicEnv : undefined) ||
      oauthPostLoginRedirectDefault?.trim() ||
      new URL(safeCallback, window.location.origin).href;
    window.location.assign(buildBackendGoogleOAuthStartUrl(backendOAuthStartUrl, redirectUri));
  }

  function signInWithGoogle() {
    const isLocal = typeof window !== "undefined" && isLocalDevHostname(window.location.hostname);
    const callbackUrlForProvider = isLocal ? `${window.location.origin}/` : "/";
    void signIn("google", { callbackUrl: callbackUrlForProvider });
  }

  function clearBackendClientAuth() {
    const base = resolveApiBaseUrl();
    if (base) {
      void fetch(joinApiBaseAndPath(base, "/api/v1/auth/logout"), {
        method: "POST",
        credentials: "include",
        cache: "no-store",
      });
    }
    clearBackendAccessTokenInBrowserStorage();
    setHasBackendAccessToken(false);
    setBackendUserMeta(null);
    setAuthShellReady(true);
    router.refresh();
  }

  const user = session?.user;
  const showNextAuthProfile = Boolean(user);
  const displayName = user?.name?.trim() || "이름 없음";
  const email = user?.email?.trim();
  const imageUrl = user?.image?.trim();
  const userId = user && "id" in user ? String((user as { id?: string }).id ?? "") : "";

  const showLogoutNextAuth = Boolean(session?.user);
  const showLogoutBackend = hasBackendAccessToken || backendLoggedIn;

  return (
    <div className={styles.root}>
      <div className={`${styles.panel} ${signedIn ? styles.panelWide : ""}`}>
        <h1 className={styles.title}>
          {needsClientAuthShell && !authShellReady ? "계정" : signedIn ? "내 계정" : "계정 · 로그인"}
        </h1>

        {signedIn && showNextAuthProfile && !hasBackendAccessToken ? (
          <p className={styles.warn}>
            Google(NextAuth)만 로그인된 상태입니다. <strong>내 악보</strong>·확장 자동 저장은 아래{" "}
            <strong>Google로 로그인(백엔드)</strong> 버튼으로 Bandi 계정에 연결해야 합니다.
          </p>
        ) : null}

        {signedIn && showNextAuthProfile && hasBackendAccessToken ? (
          <p className={styles.hintMuted}>
            로그인된 상태입니다. 다른 계정으로 쓰려면 아래 <strong>로그아웃</strong>을 누른 뒤 다시 로그인하세요.
          </p>
        ) : null}

        {authShellReady && !loginConfigured ? (
          <p className={styles.warn}>
            <strong>BASE_URL</strong>(또는 <code className={styles.code}>NEXT_PUBLIC_AUTH_OAUTH_ENTRY</code>) 또는
            NextAuth용 <code className={styles.code}>AUTH_GOOGLE_ID</code>,{" "}
            <code className={styles.code}>AUTH_GOOGLE_SECRET</code>, <code className={styles.code}>AUTH_SECRET</code>를
            설정해 주세요.
          </p>
        ) : null}

        {needsClientAuthShell && !authShellReady ? (
          <div className={styles.authShell} aria-busy="true" />
        ) : signedIn ? (
          <div className={styles.signed}>
            {showNextAuthProfile ? (
              <section className={styles.profileCard} aria-labelledby="login-profile-heading">
                <h2 id="login-profile-heading" className={styles.srOnly}>
                  연결된 계정 정보
                </h2>
                <div className={styles.profileHead}>
                  {imageUrl ? (
                    <img
                      src={imageUrl}
                      alt=""
                      width={64}
                      height={64}
                      className={styles.avatar}
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <div className={styles.avatarPlaceholder} aria-hidden>
                      <UserRound size={30} strokeWidth={1.5} />
                    </div>
                  )}
                  <div className={styles.profileHeadText}>
                    <p className={styles.displayName}>{displayName}</p>
                    <p className={styles.providerBadge}>Google · NextAuth</p>
                  </div>
                </div>

                <dl className={styles.infoList}>
                  {email ? (
                    <div className={styles.infoRow}>
                      <dt className={styles.infoDt}>
                        <Mail size={14} strokeWidth={2} aria-hidden className={styles.infoDtIcon} />
                        이메일
                      </dt>
                      <dd className={styles.infoDd}>{email}</dd>
                    </div>
                  ) : null}
                  {userId ? (
                    <div className={styles.infoRow}>
                      <dt className={styles.infoDt}>사용자 ID</dt>
                      <dd className={`${styles.infoDd} ${styles.mono}`}>{userId}</dd>
                    </div>
                  ) : null}
                  <div className={styles.infoRow}>
                    <dt className={styles.infoDt}>
                      <Music2 size={14} strokeWidth={2} aria-hidden className={styles.infoDtIcon} />
                      활동 포지션
                    </dt>
                    <dd className={styles.infoDd}>
                      {positionLabel === undefined
                        ? "불러오는 중…"
                        : positionLabel
                          ? positionLabel
                          : "아직 선택하지 않았어요"}
                    </dd>
                  </div>
                </dl>

                {positionLabel !== undefined ? (
                  <Link
                    href="/"
                    className={positionLabel ? styles.textLinkSubtle : styles.textLink}
                  >
                    {positionLabel ? "포지션 바꾸기" : "포지션 선택하기"}
                  </Link>
                ) : null}
              </section>
            ) : (
              <section className={styles.profileCardMuted} aria-label="백엔드 로그인 상태">
                <dl className={styles.infoList}>
                  {backendUserMeta?.email ? (
                    <div className={styles.infoRow}>
                      <dt className={styles.infoDt}>
                        <Mail size={14} strokeWidth={2} aria-hidden className={styles.infoDtIcon} />
                        이메일
                      </dt>
                      <dd className={styles.infoDd}>{backendUserMeta.email}</dd>
                    </div>
                  ) : null}
                  <div className={styles.infoRow}>
                    <dt className={styles.infoDt}>
                      <Music2 size={14} strokeWidth={2} aria-hidden className={styles.infoDtIcon} />
                      활동 포지션
                    </dt>
                    <dd className={styles.infoDd}>
                      {positionLabel === undefined
                        ? "불러오는 중…"
                        : positionLabel
                          ? positionLabel
                          : "아직 선택하지 않았어요"}
                    </dd>
                  </div>
                </dl>
                {positionLabel !== undefined ? (
                  <Link
                    href="/"
                    className={positionLabel ? styles.textLinkSubtle : styles.textLink}
                  >
                    {positionLabel ? "포지션 바꾸기" : "포지션 선택하기"}
                  </Link>
                ) : null}
              </section>
            )}

            <div className={styles.actions}>
              {showLogoutNextAuth ? (
                <button
                  type="button"
                  className={styles.outlineBtn}
                  onClick={() => signOut({ callbackUrl: "/login" })}
                >
                  <LogOut size={17} strokeWidth={2} aria-hidden className={styles.outlineBtnIcon} />
                  로그아웃
                </button>
              ) : showLogoutBackend ? (
                <button type="button" className={styles.outlineBtn} onClick={clearBackendClientAuth}>
                  <LogOut size={17} strokeWidth={2} aria-hidden className={styles.outlineBtnIcon} />
                  로그아웃
                </button>
              ) : null}
              <Link href="/" className={styles.primaryLink}>
                내 악보로 이동
              </Link>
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
              <button type="button" className={styles.googleBtn} onClick={signInWithGoogle}>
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
