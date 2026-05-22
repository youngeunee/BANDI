"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import {
  ATTENDANCE_PATHS,
  ATTENDANCE_SESSION_PATHS,
  FACE_ENROLLED_STORAGE_KEY,
  PWA_INSTRUMENT_STORAGE_KEY,
  attendanceAfterCheckInPath,
  attendanceAfterEnrollPath,
} from "@/shared/config/attendance-routes";

import type { CaptureMeta, FaceApiOk } from "./attendance-face-api";
import {
  postFaceEnroll,
  postFaceReEnroll,
  postPwaStart,
  postSessionCheckIn,
  postSessionPerformance,
} from "./attendance-face-api";
import { captureVideoFrame, waitMs } from "./capture-video-frame";
import styles from "./AttendanceAutoCapture.module.css";

const PREVIEW_STABLE_MS = 1400;

export type AttendanceCaptureMode =
  | "enroll"
  | "re-enroll"
  | "check-in"
  | "performance"
  | "pwa-start";

type Phase =
  | "starting"
  | "preview"
  | "capturing"
  | "uploading"
  | "success"
  | "permission-denied"
  | "error";

type AttendanceAutoCaptureProps = {
  mode: AttendanceCaptureMode;
  sessionId?: string;
  returnTo?: string | null;
  title: string;
  /** URL에 ?debug=1 — 촬영본 확인·자동 이동 없음 */
  debug?: boolean;
};

function modeLabel(mode: AttendanceCaptureMode): string {
  switch (mode) {
    case "enroll":
      return "얼굴 등록";
    case "re-enroll":
      return "얼굴 재등록";
    case "check-in":
      return "출석 확인";
    case "performance":
      return "연주자 확인";
    case "pwa-start":
      return "PWA 시작 · 얼굴·악기 인식";
  }
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

export function AttendanceAutoCapture({
  mode,
  sessionId,
  returnTo,
  title,
  debug = false,
}: AttendanceAutoCaptureProps) {
  const router = useRouter();
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const shotUrlRef = useRef<string | null>(null);

  const [phase, setPhase] = useState<Phase>("starting");
  const [statusText, setStatusText] = useState("카메라를 준비하고 있습니다…");
  const [shotPreviewUrl, setShotPreviewUrl] = useState<string | null>(null);
  const [captureMeta, setCaptureMeta] = useState<CaptureMeta | null>(null);
  const [uploadLog, setUploadLog] = useState<string[]>([]);
  const [instrumentResult, setInstrumentResult] = useState<{
    partType: string;
    label: string;
    confidence?: number;
  } | null>(null);

  const revokeShotUrl = useCallback(() => {
    if (shotUrlRef.current) {
      URL.revokeObjectURL(shotUrlRef.current);
      shotUrlRef.current = null;
    }
  }, []);

  const setShotPreview = useCallback(
    (blob: Blob, meta: CaptureMeta) => {
      revokeShotUrl();
      const url = URL.createObjectURL(blob);
      shotUrlRef.current = url;
      setShotPreviewUrl(url);
      setCaptureMeta(meta);
    },
    [revokeShotUrl],
  );

  const stopStream = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const appendUploadLog = useCallback((label: string, res: FaceApiOk) => {
    const bytes =
      res.receivedBytes != null ? formatBytes(res.receivedBytes) : "—";
    setUploadLog((prev) => [
      ...prev,
      `${label}: ${res.message ?? "ok"} (${bytes}, stub=${res.stub ?? false})`,
    ]);
  }, []);

  const uploadCapture = useCallback(
    async (blob: Blob, meta: CaptureMeta) => {
      setPhase("uploading");
      setStatusText("서버로 전송 중… (Next.js /api 스텁)");
      setUploadLog([]);
      setInstrumentResult(null);

      if (mode === "enroll") {
        const res = await postFaceEnroll(blob, meta);
        appendUploadLog("POST /api/face/enroll", res);
      } else if (mode === "re-enroll") {
        const res = await postFaceReEnroll(blob, meta);
        appendUploadLog("POST /api/face/re-enroll", res);
      } else if (mode === "check-in") {
        if (!sessionId) throw new Error("sessionId가 없습니다.");
        const { verify, checkIn } = await postSessionCheckIn(sessionId, blob, meta);
        appendUploadLog("POST /api/face/verify", verify);
        appendUploadLog(`POST .../check-in`, checkIn);
      } else {
        if (!sessionId) throw new Error("sessionId가 없습니다.");
        const { verify, performance } = await postSessionPerformance(
          sessionId,
          blob,
          meta,
        );
        appendUploadLog("POST /api/face/verify", verify);
        appendUploadLog(`POST .../performance`, performance);
      }
    },
    [appendUploadLog, mode, sessionId],
  );

  const runPipeline = useCallback(async () => {
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    stopStream();
    revokeShotUrl();
    setShotPreviewUrl(null);
    setCaptureMeta(null);
    setUploadLog([]);
    setInstrumentResult(null);
    setPhase("starting");
    setStatusText("카메라 권한을 요청합니다…");

    try {
      if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
        throw new Error("이 브라우저에서는 카메라를 사용할 수 없습니다.");
      }

      try {
        const perm = await navigator.permissions.query({
          name: "camera" as PermissionName,
        });
        if (perm.state === "denied") {
          setPhase("permission-denied");
          setStatusText("카메라 권한이 차단되어 있습니다. 브라우저 설정에서 허용해 주세요.");
          return;
        }
      } catch {
        /* Permissions API 미지원 */
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: "user",
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });
      if (ac.signal.aborted) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) throw new Error("비디오 요소를 찾을 수 없습니다.");

      video.srcObject = stream;
      await video.play();

      setPhase("preview");
      setStatusText(
        mode === "pwa-start"
          ? "얼굴을 맞춰 주세요. 촬영 후 얼굴 인증·악기 인식을 진행합니다…"
          : "화면에 얼굴을 맞춰 주세요. 잠시 후 자동으로 촬영합니다…",
      );

      await waitForVideoReady(video, ac.signal);
      await waitMs(PREVIEW_STABLE_MS, ac.signal);

      setPhase("capturing");
      setStatusText("촬영 중…");
      const blob = await captureVideoFrame(video);
      if (!blob) throw new Error("촬영에 실패했습니다. 다시 시도해 주세요.");

      const meta: CaptureMeta = {
        width: video.videoWidth,
        height: video.videoHeight,
        sizeBytes: blob.size,
        mime: blob.type || "image/jpeg",
      };
      setShotPreview(blob, meta);
      stopStream();

      let pwaInstrument: { partType: string; label: string; confidence?: number } | null =
        null;

      if (mode === "pwa-start") {
        setPhase("uploading");
        setStatusText("얼굴 인증 · AI 악기 인식 중…");
        setUploadLog([]);
        const result = await postPwaStart(blob, meta);
        if (result.enrolled) {
          appendUploadLog("POST /api/face/enroll", result.enrolled);
        }
        appendUploadLog("POST /api/face/verify", result.verify);
        appendUploadLog("POST /api/face/recognize-instrument", result.instrument);
        pwaInstrument = {
          partType: result.instrument.partType!,
          label: result.instrument.instrumentLabel ?? result.instrument.partType!,
          confidence: result.instrument.confidence,
        };
        setInstrumentResult(pwaInstrument);
      } else {
        await uploadCapture(blob, meta);
      }

      if (mode === "enroll" || mode === "re-enroll" || mode === "pwa-start") {
        try {
          window.localStorage.setItem(FACE_ENROLLED_STORAGE_KEY, "1");
        } catch {
          /* storage unavailable */
        }
      }

      if (pwaInstrument) {
        try {
          window.localStorage.setItem(PWA_INSTRUMENT_STORAGE_KEY, pwaInstrument.partType);
        } catch {
          /* ignore */
        }
      }

      setPhase("success");
      setStatusText(
        debug
          ? "전송 완료. 아래 촬영본·악기 인식 결과를 확인하세요."
          : pwaInstrument
            ? `인식된 악기: ${pwaInstrument.label} — 메인으로 이동합니다.`
            : mode === "enroll" || mode === "re-enroll"
              ? "등록이 완료되었습니다."
              : mode === "check-in"
                ? "출석이 확인되었습니다."
                : "연주자 확인이 완료되었습니다.",
      );

      if (!debug) {
        window.setTimeout(() => {
          if (pwaInstrument) {
            const q = new URLSearchParams({ instrument: pwaInstrument.partType });
            router.replace(`/?${q.toString()}`);
          } else if (mode === "enroll" || mode === "re-enroll") {
            router.replace(attendanceAfterEnrollPath(returnTo));
          } else if (sessionId && mode === "check-in") {
            router.replace(attendanceAfterCheckInPath(sessionId));
          } else if (sessionId) {
            router.replace(ATTENDANCE_SESSION_PATHS.detail(sessionId));
          } else {
            router.replace(ATTENDANCE_PATHS.hub);
          }
        }, mode === "pwa-start" ? 2200 : 2500);
      }
    } catch (e) {
      stopStream();
      const err = e instanceof Error ? e : new Error(String(e));
      if (err.name === "NotAllowedError" || err.name === "PermissionDeniedError") {
        setPhase("permission-denied");
        setStatusText(
          "카메라를 사용할 수 없습니다. Chrome·Safari에서 이 사이트의 카메라를 허용해 주세요.",
        );
        return;
      }
      if (err.name === "AbortError") return;
      setPhase("error");
      setStatusText(err.message || "오류가 발생했습니다.");
    }
  }, [
    debug,
    mode,
    returnTo,
    revokeShotUrl,
    router,
    sessionId,
    setShotPreview,
    stopStream,
    uploadCapture,
  ]);

  useEffect(() => {
    const id = window.setTimeout(() => void runPipeline(), 0);
    return () => {
      window.clearTimeout(id);
      abortRef.current?.abort();
      stopStream();
      revokeShotUrl();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const statusClass =
    phase === "success"
      ? styles["status--ok"]
      : phase === "error" || phase === "permission-denied"
        ? styles["status--err"]
        : "";

  const showLivePreview =
    phase === "starting" ||
    phase === "preview" ||
    phase === "capturing" ||
    phase === "uploading";

  return (
    <div className={styles.root}>
      <p className={styles.hint}>
        {modeLabel(mode)} · 페이지를 열면 카메라 권한 요청 후 자동 촬영됩니다.
        {debug ? " · 디버그 모드" : ""}
      </p>
      <p className={styles.stubNote}>
        현재 사진은 <strong>Bandi 백엔드가 아닌</strong> 이 Next 서버의{" "}
        <code>/api/face/*</code>, <code>/api/attendance/*</code> 스텁으로 전송됩니다.
        확인: 화면 촬영본 · Network 탭 · 터미널 <code>[face-stub]</code> 로그
      </p>

      {showLivePreview ? (
        <div className={styles.previewWrap}>
          <video
            ref={videoRef}
            className={styles.video}
            playsInline
            muted
            autoPlay
            aria-label={`${title} 카메라 프리뷰`}
          />
          <div className={styles.overlay} aria-hidden />
          <span className={styles.previewBadge}>라이브</span>
        </div>
      ) : null}

      {shotPreviewUrl ? (
        <section className={styles.shotPanel} aria-label="전송된 촬영본">
          <h2 className={styles.shotTitle}>서버로 보낸 사진</h2>
          {/* eslint-disable-next-line @next/next/no-img-element -- blob URL 미리보기 */}
          <img
            src={shotPreviewUrl}
            alt="촬영된 얼굴 프레임"
            className={styles.shotImg}
          />
          {captureMeta ? (
            <p className={styles.shotMeta}>
              {captureMeta.width}×{captureMeta.height} · {formatBytes(captureMeta.sizeBytes)} ·{" "}
              {captureMeta.mime}
            </p>
          ) : null}
          <a
            href={shotPreviewUrl}
            download={`bandi-face-${mode}-${Date.now()}.jpg`}
            className={styles.downloadLink}
          >
            이 JPEG 파일 다운로드
          </a>
        </section>
      ) : null}

      <p className={`${styles.status} ${statusClass}`}>{statusText}</p>

      {instrumentResult ? (
        <div className={styles.instrumentResult} role="status">
          <span className={styles.instrumentResultLabel}>AI 악기 인식</span>
          <strong className={styles.instrumentResultValue}>{instrumentResult.label}</strong>
          <span className={styles.instrumentResultMeta}>
            {instrumentResult.partType}
            {instrumentResult.confidence != null
              ? ` · ${Math.round(instrumentResult.confidence * 100)}%`
              : ""}
          </span>
        </div>
      ) : null}

      {uploadLog.length > 0 ? (
        <ul className={styles.uploadLog}>
          {uploadLog.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      ) : null}

      {(phase === "error" || phase === "permission-denied" || debug) && (
        <div className={styles.actions}>
          <button type="button" className={styles.btn} onClick={() => void runPipeline()}>
            다시 촬영·전송
          </button>
          <button
            type="button"
            className={`${styles.btn} ${styles.btnSecondary}`}
            onClick={() => router.push(ATTENDANCE_PATHS.hub)}
          >
            출석 홈
          </button>
        </div>
      )}

      <div className={styles.footerLinks}>
        <Link href={ATTENDANCE_PATHS.hub}>출석 홈</Link>
        {sessionId ? (
          <Link href={ATTENDANCE_SESSION_PATHS.detail(sessionId)}>세션 상세</Link>
        ) : null}
      </div>
    </div>
  );
}

async function waitForVideoReady(
  video: HTMLVideoElement,
  signal: AbortSignal,
  timeoutMs = 12000,
): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (signal.aborted) throw new DOMException("Aborted", "AbortError");
    if (video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
      return;
    }
    await waitMs(80, signal);
  }
  throw new Error("카메라 영상을 불러오지 못했습니다.");
}
