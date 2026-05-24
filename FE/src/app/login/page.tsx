import { cookies, headers } from "next/headers";

import { auth } from "@/auth";
import { resolveGoogleOAuthLoginEntry } from "@/shared/config/auth-public";
import { getBasicUrl } from "@/shared/config/env";
import { BACKEND_LOGIN_MARKER_COOKIE_NAME } from "@/shared/constants/backend-auth";
import { resolveLocalPublicOriginFromHeaders } from "@/shared/lib/auth/resolve-local-public-origin";

import { LoginView } from "./login-view";

export const dynamic = "force-dynamic";

type LoginPageProps = {
  searchParams: Promise<{ callbackUrl?: string }>;
};

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const session = await auth();
  const params = await searchParams;
  const raw = params.callbackUrl;
  const callbackUrl =
    typeof raw === "string" && raw.startsWith("/") && !raw.startsWith("//") ? raw : "/";

  const basic = getBasicUrl();
  const headerList = await headers();
  const localPublicOrigin = resolveLocalPublicOriginFromHeaders(headerList);
  const oauthPostLoginRedirectDefault =
    localPublicOrigin != null
      ? `${localPublicOrigin}/`
      : process.env.NEXT_PUBLIC_OAUTH_REDIRECT_URI?.trim() || (basic ? `${basic}/` : undefined);

  const hasGoogleCreds = Boolean(
    process.env.AUTH_GOOGLE_ID?.trim() && process.env.AUTH_GOOGLE_SECRET?.trim(),
  );
  const hasExplicitAuthSecret = Boolean(
    process.env.AUTH_SECRET?.trim() || process.env.NEXTAUTH_SECRET?.trim(),
  );
  /** `@/auth`와 동일: 개발에서는 `AUTH_SECRET` 없어도 폴백 시크릿으로 동작 */
  const nextAuthConfigured =
    hasGoogleCreds && (hasExplicitAuthSecret || process.env.NODE_ENV === "development");

  const backendOAuthStartUrl = resolveGoogleOAuthLoginEntry();

  const cookieName = process.env.BACKEND_SESSION_COOKIE_NAME?.trim() || BACKEND_LOGIN_MARKER_COOKIE_NAME;
  const jar = await cookies();
  const backendLoggedIn = !!(cookieName && jar.get(cookieName)?.value);

  return (
    <LoginView
      session={session}
      callbackUrl={callbackUrl}
      backendOAuthStartUrl={backendOAuthStartUrl}
      oauthPostLoginRedirectDefault={oauthPostLoginRedirectDefault}
      nextAuthConfigured={nextAuthConfigured}
      backendLoggedIn={backendLoggedIn}
    />
  );
}
