import type { Metadata } from "next";

import { getBasicUrl } from "@/shared/config/env";
import { ProducingMusicSheetView } from "@/views/producing-music-sheet";

export const dynamic = "force-dynamic";

type PageProps = {
  searchParams: Promise<{ url?: string; title?: string }>;
};

export default async function ProducingMusicSheetPage({ searchParams }: PageProps) {
  const sp = await searchParams;
  const rawUrl = typeof sp.url === "string" ? sp.url : "";
  const rawTitle = typeof sp.title === "string" ? sp.title : "";
  return (
    <ProducingMusicSheetView
      apiBaseUrl={getBasicUrl()}
      initialSourceUrl={rawUrl}
      initialTitle={rawTitle}
    />
  );
}

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: "악보 생성 중",
  };
}
