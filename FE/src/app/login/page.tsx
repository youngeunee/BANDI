import { cookies } from "next/headers";

import { auth } from "@/auth";
import { resolveGoogleOAuthLoginEntry } from "@/shared/config/auth-public";
import { getBasicUrl } from "@/shared/config/env";

import { LoginView } from "./login-view";

type LoginPageProps = {
  searchParams: Promise<{ callbackUrl?: string }>;
};

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const session = await auth();
  const params = await searchParams;
  const raw = params.callbackUrl;
  const callbackUrl =
    typeof raw === "string" && raw.startsWith("/") && !raw.startsWith("//") ? raw : "/";

  const backendOAuthStartUrl = resolveGoogleOAuthLoginEntry();

  const basic = getBasicUrl();
  const oauthPostLoginRedirectDefault =
    process.env.NEXT_PUBLIC_OAUTH_REDIRECT_URI?.trim() || (basic ? `${basic}/` : undefined);

  const nextAuthConfigured = Boolean(
    process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET && process.env.AUTH_SECRET,
  );

  const cookieName = process.env.BACKEND_SESSION_COOKIE_NAME?.trim();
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
