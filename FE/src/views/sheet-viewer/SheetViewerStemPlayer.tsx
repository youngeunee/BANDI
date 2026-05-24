"use client";

import { Pause, Play } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { resolveApiBaseUrl } from "@/shared/config/browser-api-base";
import { getValidBackendAccessToken } from "@/shared/lib/auth/backend-access-token";

import styles from "./SheetViewerStemPlayer.module.css";

type LoadState = "idle" | "loading" | "ready" | "unavailable" | "error";
type Layout = "compact" | "bar";

type Props = {
  jobId: number;
  outputKey?: string | null;
  partType?: string | null;
  instrumentLabel?: string;
  layout?: Layout;
  /** 서버 `getBasicUrl()` — 없으면 same-origin `/api/v1/me/...` (Next dev 프록시) */
  apiBaseUrl?: string | null;
};

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) {
    return "0:00";
  }
  const total = Math.floor(seconds);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

export function SheetViewerStemPlayer({
  jobId,
  outputKey,
  partType,
  instrumentLabel,
  layout = "compact",
  apiBaseUrl,
}: Props) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const blobUrlRef = useRef<string | null>(null);
  const [loadState, setLoadState] = useState<LoadState>("idle");
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [accessToken, setAccessToken] = useState<string | null>(null);

  const label = instrumentLabel?.trim() || "이 파트";
  const hasPartKey = Boolean(outputKey?.trim() || partType?.trim());
  const isBar = layout === "bar";

  useEffect(() => {
    let cancelled = false;
    const base = resolveApiBaseUrl(apiBaseUrl);
    if (!base) {
      queueMicrotask(() => {
        setAccessToken(null);
      });
      return;
    }
    void getValidBackendAccessToken(base).then((token) => {
      if (!cancelled) {
        setAccessToken(token);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [apiBaseUrl]);

  const releaseAudio = useCallback(() => {
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audio.removeAttribute("src");
      try {
        audio.load();
      } catch {
        // ignore — element may already be detached
      }
    }
    if (blobUrlRef.current) {
      URL.revokeObjectURL(blobUrlRef.current);
      blobUrlRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!hasPartKey || !accessToken) {
      return;
    }

    const token = accessToken;
    const params = new URLSearchParams();
    if (outputKey?.trim()) {
      params.set("outputKey", outputKey.trim());
    }
    if (partType?.trim()) {
      params.set("partType", partType.trim());
    }

    const controller = new AbortController();
    let cancelled = false;

    void (async () => {
      if (cancelled) {
        return;
      }
      setLoadState("loading");
      setIsPlaying(false);
      setCurrentTime(0);
      setDuration(0);
      releaseAudio();

      try {
        const base = resolveApiBaseUrl(apiBaseUrl)?.replace(/\/$/, "") ?? "";
        const stemPath = `/api/v1/me/jobs/${jobId}/stem-audio?${params.toString()}`;
        const stemUrl = base ? `${base}${stemPath}` : stemPath;
        const res = await fetch(stemUrl, {
          method: "GET",
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
          cache: "no-store",
        });

        if (cancelled) {
          return;
        }

        if (res.status === 404) {
          if (!cancelled) {
            setLoadState("unavailable");
          }
          return;
        }

        if (!res.ok) {
          if (!cancelled) {
            setLoadState("error");
          }
          return;
        }

        const blob = await res.blob();
        if (cancelled) {
          return;
        }

        const blobUrl = URL.createObjectURL(blob);
        blobUrlRef.current = blobUrl;
        const audio = audioRef.current;
        if (audio && !cancelled) {
          audio.src = blobUrl;
          audio.load();
        }
        if (!cancelled) {
          setLoadState("ready");
        } else {
          URL.revokeObjectURL(blobUrl);
          blobUrlRef.current = null;
        }
      } catch {
        if (!cancelled) {
          setLoadState("error");
        }
      }
    })();

    return () => {
      cancelled = true;
      controller.abort();
      releaseAudio();
    };
  }, [jobId, outputKey, partType, hasPartKey, accessToken, apiBaseUrl, releaseAudio]);

  const togglePlay = useCallback(async () => {
    const audio = audioRef.current;
    if (!audio || loadState !== "ready") {
      return;
    }
    if (audio.paused) {
      try {
        await audio.play();
        setIsPlaying(true);
      } catch {
        setIsPlaying(false);
      }
    } else {
      audio.pause();
      setIsPlaying(false);
    }
  }, [loadState]);

  const seekToRatio = useCallback(
    (ratio: number) => {
      const audio = audioRef.current;
      if (!audio || loadState !== "ready" || !Number.isFinite(duration) || duration <= 0) {
        return;
      }
      const clamped = Math.min(1, Math.max(0, ratio));
      audio.currentTime = clamped * duration;
      setCurrentTime(audio.currentTime);
    },
    [duration, loadState],
  );

  const onProgressClick = useCallback(
    (event: React.MouseEvent<HTMLButtonElement>) => {
      const rect = event.currentTarget.getBoundingClientRect();
      if (rect.width <= 0) {
        return;
      }
      seekToRatio((event.clientX - rect.left) / rect.width);
    },
    [seekToRatio],
  );

  if (!hasPartKey || !accessToken) {
    return null;
  }

  const statusText =
    loadState === "loading"
      ? "불러오는 중…"
      : loadState === "unavailable"
        ? "스템 없음"
        : loadState === "error"
          ? "재생 불가"
          : `${formatTime(currentTime)} / ${formatTime(duration)}`;

  const progressRatio = duration > 0 ? Math.min(1, currentTime / duration) : 0;

  return (
    <div
      className={`${styles.root} ${isBar ? styles.rootBar : styles.rootCompact}`}
      aria-label={`${label} 스템 재생`}
    >
      <audio
        ref={audioRef}
        preload="metadata"
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={() => setIsPlaying(false)}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
      />
      <button
        type="button"
        className={styles.playButton}
        onClick={() => void togglePlay()}
        disabled={loadState !== "ready"}
        aria-label={isPlaying ? "일시정지" : "재생"}
        title={loadState === "ready" ? (isPlaying ? "일시정지" : "재생") : undefined}
      >
        {isPlaying ? (
          <Pause size={isBar ? 22 : 18} strokeWidth={2} aria-hidden />
        ) : (
          <Play size={isBar ? 22 : 18} strokeWidth={2} aria-hidden />
        )}
      </button>

      {isBar ? (
        <div className={styles.barMain}>
          <div className={styles.barTopRow}>
            <span className={styles.label}>{label} 스템</span>
            <span className={styles.status}>{statusText}</span>
          </div>
          <button
            type="button"
            className={styles.progressTrack}
            onClick={onProgressClick}
            disabled={loadState !== "ready"}
            aria-label="재생 위치"
          >
            <span className={styles.progressFill} style={{ width: `${progressRatio * 100}%` }} />
          </button>
        </div>
      ) : (
        <div className={styles.meta}>
          <span className={styles.label}>{label} 스템</span>
          <span className={styles.status}>{statusText}</span>
        </div>
      )}
    </div>
  );
}
