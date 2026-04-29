import { ProducingMusicSheetView } from '@/views/producing-music-sheet/ProducingMusicSheetView';

interface Props {
  searchParams: Promise<{ url?: string }>;
}

export default async function ProducingMusicSheetPage({ searchParams }: Props) {
  const { url = '' } = await searchParams;

  let title = '';
  let artist = '';
  let thumbnail = '';
  if (url) {
    try {
      const normalizedUrl = url.replace('music.youtube.com', 'www.youtube.com');
      const res = await fetch(
        `https://www.youtube.com/oembed?url=${encodeURIComponent(normalizedUrl)}&format=json`,
        { next: { revalidate: 3600 } },
      );
      if (res.ok) {
        const data = await res.json() as { title?: string; author_name?: string; thumbnail_url?: string };
        title = data.title ?? '';
        artist = data.author_name ?? '';
        thumbnail = data.thumbnail_url ?? '';
      }
    } catch {}
  }

  return <ProducingMusicSheetView url={url} title={title} artist={artist} thumbnail={thumbnail} />;
}
