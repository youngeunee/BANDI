'use client';

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { FileText, Music2, MessageCircle } from "lucide-react";

import styles from "./MainPage.module.css";

const SESSION_KEY = 'bandi_music_url';
const SESSION_THUMBNAIL_KEY = 'bandi_music_thumbnail';

const FEATURES = [
  { icon: FileText,      label: '악보 제작', href: '/producing-music-sheet', resetSession: true },
  { icon: MessageCircle, label: '악보 뷰어', href: '/performance-feedback' },
  { icon: Music2,        label: '음악 편곡', href: '/arranged-for-a-band' },
];

const SCATTERED_ICONS = [
  { id: 1,  top: '4%',  left: '3%',  size: 38 },
  { id: 2,  top: '7%',  left: '36%', size: 34 },
  { id: 3,  top: '14%', left: '83%', size: 36 },
  { id: 4,  top: '27%', left: '4%',  size: 44 },
  { id: 5,  top: '33%', left: '91%', size: 38 },
  { id: 6,  top: '44%', left: '40%', size: 32 },
  { id: 7,  top: '54%', left: '7%',  size: 36 },
  { id: 8,  top: '61%', left: '80%', size: 40 },
  { id: 9,  top: '72%', left: '11%', size: 34 },
  { id: 10, top: '79%', left: '87%', size: 38 },
  { id: 11, top: '88%', left: '84%', size: 44 },
  { id: 3,  top: '5%',  left: '68%', size: 32 },
  { id: 7,  top: '19%', left: '55%', size: 30 },
  { id: 1,  top: '22%', left: '78%', size: 34 },
  { id: 5,  top: '38%', left: '15%', size: 36 },
  { id: 9,  top: '48%', left: '88%', size: 32 },
  { id: 2,  top: '58%', left: '55%', size: 34 },
  { id: 4,  top: '66%', left: '92%', size: 36 },
  { id: 6,  top: '75%', left: '32%', size: 30 },
  { id: 11, top: '83%', left: '6%',  size: 36 },
  { id: 8,  top: '92%', left: '45%', size: 32 },
];

function isValidYouTubeUrl(value: string) {
  try {
    const { hostname } = new URL(value);
    return hostname === 'www.youtube.com' || hostname === 'youtube.com' || hostname === 'music.youtube.com';
  } catch {
    return false;
  }
}

export function MainPage() {
  const router = useRouter();
  const [url, setUrl] = useState('');
  const [showWarning, setShowWarning] = useState(false);

  const handleSubmit = () => {
    if (!url.trim()) return;
    if (!isValidYouTubeUrl(url.trim())) {
      setShowWarning(true);
      return;
    }
    router.push(`/producing-music-sheet?url=${encodeURIComponent(url)}`);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') handleSubmit();
  };

  return (
    <div className={styles.root}>
      <div className={styles.headerGroup}>
        <p className={styles.subtitle}>
          취미를 위한 <strong>밴드 매니저</strong>
        </p>

        <Image
          src="/logo.png"
          alt="Bandi logo"
          width={400}
          height={120}
          className={styles.logo}
          loading="eager"
        />
      </div>

      <section className={styles.features} aria-label="기능 바로가기">
        {FEATURES.map(({ icon: Icon, label, href, resetSession }) => (
          <Link
            key={label}
            href={href}
            className={styles.featureCard}
            onClick={resetSession ? () => {
              sessionStorage.removeItem(SESSION_KEY);
              sessionStorage.removeItem(SESSION_THUMBNAIL_KEY);
            } : undefined}
          >
            <div className={styles.featureIconBox}>
              <Icon size={44} color="white" strokeWidth={1.5} />
            </div>
            <span className={styles.featureLabel}>{label}</span>
          </Link>
        ))}
      </section>

      {SCATTERED_ICONS.map((icon, index) => (
        <Image
          key={index}
          src={`/${icon.id}.png`}
          alt=""
          width={icon.size}
          height={icon.size}
          className={styles.scatteredIcon}
          style={{ top: icon.top, left: icon.left, width: icon.size, height: icon.size }}
          aria-hidden="true"
        />
      ))}

      <Image
        src="/highlight.png"
        alt=""
        width={800}
        height={900}
        className={styles.highlight}
        aria-hidden="true"
        loading="eager"
      />

      <div className={styles.bandSection}>
        <div className={styles.inputSection}>
          <div className={styles.urlInputContainer}>
            <input
              className={styles.urlInput}
              type="text"
              placeholder="YouTube 또는 YouTube Music URL을 입력해 주세요"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              onKeyDown={handleKeyDown}
            />
            <button
              className={styles.arrowBtn}
              onClick={handleSubmit}
              disabled={!url.trim()}
              aria-label="만들어보기"
            >
              →
            </button>
          </div>
        </div>

        <Image
          src="/band.png"
          alt="band"
          width={600}
          height={400}
          className={styles.bandImage}
        />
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
