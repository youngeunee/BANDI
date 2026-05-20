"use client";

import { ChevronDown, ChevronUp, ExternalLink } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

import styles from "./FolderYoutubePlayer.module.css";

type Props = {
  videoId: string;
  youtubeUrl: string;
  title?: string;
  children?: ReactNode;
};

/** 폴더 출처 YouTube — 접기/펼치기 임베드 + YouTube 새 탭 */
export function FolderYoutubePlayer({ videoId, youtubeUrl, title, children }: Props) {
  const [expanded, setExpanded] = useState(false);
  const panelId = useId();
  const embedSrc = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}?rel=0&modestbranding=1`;

  return (
    <section className={styles.section} aria-label="YouTube 미리보기">
      <div className={styles.topRow}>
        <div className={styles.toolbar}>
          <button
            type="button"
            className={styles.toggleBtn}
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
            aria-controls={panelId}
          >
            {expanded ? (
              <ChevronUp size={18} strokeWidth={2} aria-hidden />
            ) : (
              <ChevronDown size={18} strokeWidth={2} aria-hidden />
            )}
            <span>{expanded ? "영상 접기" : "영상 펼치기"}</span>
          </button>
          <a
            href={youtubeUrl}
            className={styles.openYoutubeBtn}
            target="_blank"
            rel="noopener noreferrer"
          >
            유튜브 바로 가기
            <ExternalLink size={14} strokeWidth={2} aria-hidden />
          </a>
        </div>
        {children}
      </div>
      {expanded ? (
        <div className={styles.playerArea}>
          <div id={panelId} className={styles.playerWrap}>
            <iframe
              className={styles.iframe}
              src={embedSrc}
              title={title ? `${title} YouTube` : "YouTube 영상"}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
              allowFullScreen
              loading="lazy"
              referrerPolicy="strict-origin-when-cross-origin"
            />
          </div>
        </div>
      ) : null}
    </section>
  );
}
