'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import styles from './ProducingMusicSheetView.module.css';

const SESSION_KEY = 'bandi_music_url';
const SESSION_THUMBNAIL_KEY = 'bandi_music_thumbnail';

function extractVideoId(url: string): string | null {
  try {
    return new URL(url).searchParams.get('v');
  } catch {
    return null;
  }
}

function isValidYouTubeUrl(value: string): boolean {
  try {
    const { hostname } = new URL(value);
    return hostname === 'www.youtube.com' || hostname === 'youtube.com' || hostname === 'music.youtube.com';
  } catch {
    return false;
  }
}

function isYouTubeMusicUrl(url: string): boolean {
  try {
    return new URL(url).hostname === 'music.youtube.com';
  } catch {
    return false;
  }
}


interface Props {
  url: string;
  title: string;
  artist: string;
  thumbnail: string;
}

export function ProducingMusicSheetView({ url: urlProp, title: titleProp, artist: artistProp, thumbnail: thumbnailProp }: Props) {
  const router = useRouter();
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [artist, setArtist] = useState('');
  const [thumbnail, setThumbnail] = useState('');
  const [mounted, setMounted] = useState(false);
  const [inputUrl, setInputUrl] = useState('');
  const [showWarning, setShowWarning] = useState(false);

  const handleSubmit = () => {
    if (!inputUrl.trim()) return;
    if (!isValidYouTubeUrl(inputUrl.trim())) {
      setShowWarning(true);
      return;
    }
    router.push(`/producing-music-sheet?url=${encodeURIComponent(inputUrl.trim())}`);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') handleSubmit();
  };

  useEffect(() => {
    setMounted(true);

    if (urlProp) {
      sessionStorage.setItem(SESSION_KEY, urlProp);
      sessionStorage.setItem(SESSION_THUMBNAIL_KEY, thumbnailProp);
      setUrl(urlProp);
      setTitle(titleProp);
      setArtist(artistProp);
      setThumbnail(thumbnailProp);
    } else {
      const saved = sessionStorage.getItem(SESSION_KEY) ?? '';
      const savedThumbnail = sessionStorage.getItem(SESSION_THUMBNAIL_KEY) ?? '';
      setUrl(saved);
      setThumbnail(savedThumbnail);
    }
  }, [urlProp, titleProp, artistProp, thumbnailProp]);

  if (!mounted) return <div className={styles.root} />;

  if (!url) {
    return (
      <div className={styles.root}>
        <p className={styles.urlPrompt}><strong>원하는 음악</strong>을 입력하고 <strong>악보</strong>를 만들어보세요</p>
        <div className={styles.urlInputContainer}>
          <input
            className={styles.urlInput}
            type="text"
            placeholder="YouTube 또는 YouTube Music URL을 입력해 주세요"
            value={inputUrl}
            onChange={(e) => setInputUrl(e.target.value)}
            onKeyDown={handleKeyDown}
          />
          <button
            className={styles.arrowBtn}
            onClick={handleSubmit}
            disabled={!inputUrl.trim()}
            aria-label="만들어보기"
          >
            →
          </button>
        </div>
        {showWarning && (
          <div className={styles.modalOverlay} onClick={() => setShowWarning(false)}>
            <div className={styles.modalCard} onClick={(e) => e.stopPropagation()}>
              <p className={styles.modalTitle}>올바른 URL이 아닙니다</p>
              <p className={styles.modalDesc}>
                YouTube 또는 YouTube Music 링크를<br />입력해 주세요.
              </p>
              <button className={styles.modalBtn} onClick={() => setShowWarning(false)}>
                확인
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  const isMusic = isYouTubeMusicUrl(url);
  const videoId = extractVideoId(url);
  const embedUrl = videoId ? `https://www.youtube.com/embed/${videoId}` : null;

  return (
    <div className={styles.root}>
      {isMusic ? (
        <div className={styles.musicCard}>
          <div className={styles.circleOne} />
          <div className={styles.circleTwo} />
          <div className={styles.musicOverlay}>
            <span className={styles.musicLabel}>MUSIC</span>
            <div className={styles.albumArt}>
              {thumbnail ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={thumbnail} alt={title} className={styles.albumImg} />
              ) : (
                <svg xmlns="http://www.w3.org/2000/svg" width="56" height="56" fill="rgba(82,79,79,0.8)" viewBox="0 0 16 16">
                  <path d="M9 13c0 1.105-1.12 2-2.5 2S4 14.105 4 13s1.12-2 2.5-2 2.5.895 2.5 2z"/>
                  <path fillRule="evenodd" d="M9 3v10H8V3h1z"/>
                  <path d="M8 2.82a1 1 0 0 1 .804-.98l3-.6A1 1 0 0 1 13 2.22V4L8 5V2.82z"/>
                </svg>
              )}
            </div>
            <span className={styles.songName}>{title || '제목 없음'}</span>
            <span className={styles.artistName}>{artist || '아티스트 없음'}</span>
            <div className={styles.controls}>
              <svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" fill="rgba(82,79,79,0.8)" viewBox="0 0 16 16">
                <path d="M.5 3.5A.5.5 0 0 1 1 4v3.248l6.267-3.636c.52-.302 1.233.043 1.233.696v2.94l6.267-3.636c.52-.302 1.233.043 1.233.696v7.384c0 .653-.713.998-1.233.696L8.5 8.752v2.94c0 .653-.713.998-1.233.696L1 8.752V12a.5.5 0 0 1-1 0V4a.5.5 0 0 1 .5-.5z"/>
              </svg>
              <svg xmlns="http://www.w3.org/2000/svg" width="44" height="44" fill="rgba(29,28,28,0.8)" viewBox="0 0 16 16">
                <path d="m11.596 8.697-6.363 3.692c-.54.313-1.233-.066-1.233-.697V4.308c0-.63.692-1.01 1.233-.696l6.363 3.692a.802.802 0 0 1 0 1.393z"/>
              </svg>
              <svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" fill="rgba(82,79,79,0.8)" viewBox="0 0 16 16">
                <path d="M15.5 3.5a.5.5 0 0 1 .5.5v8a.5.5 0 0 1-1 0V8.752l-6.267 3.636c-.52.302-1.233-.043-1.233-.696v-2.94l-6.267 3.636C.713 12.698 0 12.353 0 11.7V4.308c0-.653.713-.998 1.233-.696L7.5 7.248v-2.94c0-.653.713-.998 1.233-.696L15 7.248V4a.5.5 0 0 1 .5-.5z"/>
              </svg>
            </div>
            <div className={styles.progressBar}>
              <div className={styles.progressTrack} />
            </div>
          </div>
        </div>
      ) : embedUrl ? (
        <div className={styles.card}>
          <iframe
            className={styles.videoFrame}
            src={embedUrl}
            title={title || 'YouTube video'}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
          />
        </div>
      ) : (
        <p className={styles.error}>유효한 YouTube URL이 아닙니다.</p>
      )}

      {title && <p className={styles.videoTitle}>{title}</p>}

      <button className={styles.generateBtn} onClick={() => {}}>
        악보 생성하기
      </button>
    </div>
  );
}
