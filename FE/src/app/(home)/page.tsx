import { getBasicUrl } from "@/shared/config/env";
import { MainPage } from "@/views/main-page";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const apiBaseUrl = getBasicUrl();
  return <MainPage apiBaseUrl={apiBaseUrl} />;
}
