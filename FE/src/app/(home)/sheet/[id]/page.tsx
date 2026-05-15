import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { getServerApiBaseUrl } from "@/shared/config/env";
import { RemoteSheetViewerPage } from "@/views/sheet-viewer/RemoteSheetViewerPage";

export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{ id: string }>;
};

export default async function SheetByIdPage({ params }: PageProps) {
  const { id } = await params;
  const decoded = decodeURIComponent(id);
  if (!/^\d+$/.test(decoded)) {
    notFound();
  }
  return <RemoteSheetViewerPage sheetId={decoded} apiBaseUrl={getServerApiBaseUrl()} />;
}

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: "악보",
  };
}
