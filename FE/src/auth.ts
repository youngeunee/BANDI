import NextAuth from "next-auth";
import Google from "next-auth/providers/google";

function resolveAuthSecret(): string {
  const fromEnv =
    process.env.AUTH_SECRET?.trim() ||
    process.env.NEXTAUTH_SECRET?.trim();
  if (fromEnv && fromEnv.length > 0) {
    return fromEnv;
  }
  if (process.env.NODE_ENV === "production") {
    console.warn(
      "[auth] AUTH_SECRET(또는 NEXTAUTH_SECRET)이 없습니다. 운영에서는 openssl rand -base64 32 로 생성해 설정하세요.",
    );
  }
  /** 로컬·임시 — 운영에서는 반드시 AUTH_SECRET을 두는 것을 권장합니다. */
  return "dev-only-nextauth-secret-min-32-characters-do-not-use-in-prod";
}

/**
 * NextAuth — `BASIC_URL`로 OAuth 진입 URL이 만들어지지 않을 때만 로그인 버튼에서 사용합니다.
 * @see 로컬(`localhost` 등)에서는 로그인 뷰가 `callbackUrl`을 `window.location.origin` 기준 절대 URL로 넘깁니다.
 * 운영에서 잘못된 호스트로 돌아가면 `AUTH_URL`을 실제 공개 URL과 맞추세요.
 */
export const { handlers, auth, signIn, signOut } = NextAuth({
  trustHost: true,
  /**
   * 로컬 `http://localhost`에서 `AUTH_URL`이 `https://…`로 잡히면 NextAuth가
   * Secure 세션 쿠키를 쓰게 되어 브라우저가 쿠키를 버립니다. 개발에서는 비활성화합니다.
   */
  useSecureCookies: process.env.NODE_ENV === "development" ? false : undefined,
  secret: resolveAuthSecret(),
  providers: [Google],
  pages: {
    signIn: "/login",
  },
});