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
 * @see `.env.example` — `AUTH_URL`은 가능하면 `BASIC_URL`과 같게 두세요.
 */
export const { handlers, auth, signIn, signOut } = NextAuth({
  trustHost: true,
  secret: resolveAuthSecret(),
  providers: [Google],
  pages: {
    signIn: "/login",
  },
});