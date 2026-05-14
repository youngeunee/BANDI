import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { getMockSheetByFilename } from "@/mock/list-mock-sheets";
import { SheetViewerPage } from "@/views/sheet-viewer";

export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{ id: string }>;
};

export default async function SheetByIdPage({ params }: PageProps) {
  const { id } = await params;
  const sheet = await getMockSheetByFilename(id);
  if (!sheet) {
    notFound();
  }
  return <SheetViewerPage sheet={sheet} />;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { id } = await params;
  const sheet = await getMockSheetByFilename(id);
  return {
    title: sheet ? `${sheet.title} · 악보` : "악보",
  };
}
