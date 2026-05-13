import { listMockSheetsFromDisk } from "@/mock/list-mock-sheets";
import { MainPage } from "@/views/main-page";

/** `src/mock`에 PDF를 추가해도 재빌드 없이 목록이 반영되도록 */
export const dynamic = "force-dynamic";

export default async function HomePage() {
  const sheets = await listMockSheetsFromDisk();
  return <MainPage sheets={sheets} />;
}
