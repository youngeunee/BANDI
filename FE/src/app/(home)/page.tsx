import { getServerApiBaseUrl } from "@/shared/config/env";
import { MainPage } from "@/views/main-page";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const apiBaseUrl = getServerApiBaseUrl();
  return <MainPage apiBaseUrl={apiBaseUrl} />;
}