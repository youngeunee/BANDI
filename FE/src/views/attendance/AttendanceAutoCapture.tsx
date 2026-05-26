"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import {
  ATTENDANCE_PATHS,
  ATTENDANCE_SESSION_PATHS,
  FACE_ENROLLED_STORAGE_KEY,
  PWA_INSTRUMENT_STORAGE_KEY,
  markPwaSessionRecognized,
  attendanceAfterCheckInPath,
  attendanceAfterEnrollPath,
} from "@/shared/config/attendance-routes";
import { resolveApiBaseUrl } from "@/shared/config/browser-api-base";
import { hasBackendAccessTokenInBrowserStorage } from "@/shared/constants/backend-auth";
import { signInBackendWithFaceImage } from "@/shared/lib/auth/face-login";

import { fetchLatestScoreForPartType } from "@/features/my-scores/model/fetchLatestScoreForPartType";

import type { CaptureMeta, FaceApiOk } from "./attendance-face-api";
import {
  INSTRUMENT_RECOGNITION_FAILED_MESSAGE,
  isInstrumentRecognitionFailure,
  postFaceEnroll,
  postFaceReEnroll,
  postPwaStart,
  postSessionCheckIn,
  postSessionPerformance,
} from "./attendance-face-api";
import bandiLogo from "@/mock/IMG_6740.png";

import { captureVideoFrame, waitMs } from "./capture-video-frame";
import { PwaRecentScorePrompt } from "./PwaRecentScorePrompt";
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
  /** SSR에서 넘기는 API 베이스 (`BASE_URL`) */
  apiBaseUrl?: string | null;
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
  apiBaseUrl,
  debug = false,
}: AttendanceAutoCaptureProps) {
  const router = useRouter();
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const shotUrlRef = useRef<string | null>(null);
  const mountedRef = useRef(true);
  /** 브라우저 `window.setTimeout` id (Node `Timeout` 타입과 구분) */
  const redirectTimerRef = useRef<number | null>(null);

  const [phase, setPhase] = useState<Phase>("starting");
  const [statusText, setStatusText] = useState("카메라를 준비하고 있습니다…");
  const [shotPreviewUrl, setShotPreviewUrl] = useState<string | null>(null);
  const [shotDownloadName, setShotDownloadName] = useState<string | null>(null);
  const [captureMeta, setCaptureMeta] = useState<CaptureMeta | null>(null);
  const [uploadLog, setUploadLog] = useState<string[]>([]);
  const [instrumentResult, setInstrumentResult] = useState<{
    partType: string;
    label: string;
    confidence?: number;
    user?: string;
  } | null>(null);
  const [scorePrompt, setScorePrompt] = useState<{
    sheetId: string;
    title: string;
    instrumentLabel: string;
    updatedAtLabel?: string;
    partType: string;
  } | null>(null);
  const [findingScore, setFindingScore] = useState(false);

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
      setShotDownloadName(`bandi-face-${mode}-${Date.now()}.jpg`);
      setCaptureMeta(meta);
    },
    [mode, revokeShotUrl],
  );

  const stopStream = useCallback(() => {
    const stream = streamRef.current;
    if (stream) {
      for (const track of stream.getTracks()) {
        try {
          track.stop();
        } catch {
          /* track already stopped */
        }
      }
      streamRef.current = null;
    }
    const video = videoRef.current;
    if (!video) return;
    try {
      video.pause();
    } catch {
      /* unmount race */
    }
    try {
      video.srcObject = null;
    } catch {
      /* unmount race */
    }
  }, []);

  const scheduleRedirect = useCallback(
    (href: string, delayMs: number) => {
      if (redirectTimerRef.current) {
        window.clearTimeout(redirectTimerRef.current);
      }
      redirectTimerRef.current = window.setTimeout(() => {
        redirectTimerRef.current = null;
        if (!mountedRef.current) return;
        stopStream();
        router.replace(href);
      }, delayMs);
    },
    [router, stopStream],
  );

  const goToMainWithInstrument = useCallback(
    (partType: string) => {
      if (redirectTimerRef.current) {
        window.clearTimeout(redirectTimerRef.current);
        redirectTimerRef.current = null;
      }
      stopStream();
      const q = new URLSearchParams({ instrument: partType });
      router.replace(`/?${q.toString()}`);
    },
    [router, stopStream],
  );

  const goToSheetViewer = useCallback(
    (sheetId: string) => {
      if (redirectTimerRef.current) {
        window.clearTimeout(redirectTimerRef.current);
        redirectTimerRef.current = null;
      }
      stopStream();
      router.replace(`/sheet/${encodeURIComponent(sheetId)}`);
    },
    [router, stopStream],
  );

  const failInstrumentRecognitionAndGoMain = useCallback(
    (message?: string) => {
      if (redirectTimerRef.current) {
        window.clearTimeout(redirectTimerRef.current);
        redirectTimerRef.current = null;
      }
      stopStream();
      window.alert(message?.trim() || INSTRUMENT_RECOGNITION_FAILED_MESSAGE);
      router.replace("/");
    },
    [router, stopStream],
  );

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

  const isPwaMinimal = mode === "pwa-start" && !debug;

  const runPipeline = useCallback(async () => {
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    stopStream();
    revokeShotUrl();
    setShotPreviewUrl(null);
    setShotDownloadName(null);
    setCaptureMeta(null);
    setUploadLog([]);
    setInstrumentResult(null);
    setScorePrompt(null);
    setFindingScore(false);
    setPhase("starting");
    setStatusText(isPwaMinimal ? "" : "카메라 권한을 요청합니다…");

    try {
      if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
        throw new Error("이 브라우저에서는 카메라를 사용할 수 없습니다.");
      }

      try {
        const perm = await navigator.permissions.query({
          name: "camera" as PermissionName,
        });
        if (perm.state === "denied") {
          if (!mountedRef.current) return;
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
      try {
        await video.play();
      } catch (playErr) {
        if (ac.signal.aborted) return;
        throw playErr;
      }
      if (!mountedRef.current || ac.signal.aborted) return;

      setPhase("preview");
      setStatusText(
        isPwaMinimal
          ? ""
          : mode === "pwa-start"
            ? "얼굴을 맞춰 주세요. 촬영 후 얼굴 인증·악기 인식을 진행합니다…"
            : "화면에 얼굴을 맞춰 주세요. 잠시 후 자동으로 촬영합니다…",
      );

      await waitForVideoReady(video, ac.signal);
      await waitMs(PREVIEW_STABLE_MS, ac.signal);

      setPhase("capturing");
      setStatusText(isPwaMinimal ? "" : "촬영 중…");
      const blob = await captureVideoFrame(video);
      if (!blob) throw new Error("촬영에 실패했습니다. 다시 시도해 주세요.");

      const meta: CaptureMeta = {
        width: video.videoWidth,
        height: video.videoHeight,
        sizeBytes: blob.size,
        mime: blob.type || "image/jpeg",
      };
      if (!isPwaMinimal) {
        setShotPreview(blob, meta);
        stopStream();
      }

      let pwaInstrument: {
        partType: string;
        label: string;
        confidence?: number;
        user?: string;
      } | null = null;

      if (mode === "pwa-start") {
        setPhase("uploading");
        setStatusText(isPwaMinimal ? "" : "얼굴 인증 · AI 악기 인식 중…");
        setUploadLog([]);
        if (!hasBackendAccessTokenInBrowserStorage()) {
          setStatusText(isPwaMinimal ? "" : "얼굴 로그인 중…");
          await signInBackendWithFaceImage(blob, resolveApiBaseUrl(apiBaseUrl));
          try {
            window.localStorage.setItem(FACE_ENROLLED_STORAGE_KEY, "1");
          } catch {
            /* storage unavailable */
          }
        }
        const result = await postPwaStart(blob, meta);
        if (result.enrolled) {
          appendUploadLog("POST /api/face/enroll", result.enrolled);
        }
        appendUploadLog("POST /api/face/verify", result.verify);
        appendUploadLog("POST /api/face/recognize-instrument", result.instrument);
        const aiUser = result.instrument.ai?.사용자 ?? result.instrument.사용자;
        pwaInstrument = {
          partType: result.instrument.partType!,
          label:
            result.instrument.instrumentLabel ??
            result.instrument.ai?.instrument ??
            result.instrument.instrument ??
            result.instrument.partType!,
          confidence: result.instrument.confidence,
          user: aiUser,
        };
        if (!isPwaMinimal) {
          setInstrumentResult(pwaInstrument);
        }
        if (isPwaMinimal) {
          stopStream();
        }
      } else {
        await uploadCapture(blob, meta);
      }

      if (!mountedRef.current || ac.signal.aborted) return;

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
        markPwaSessionRecognized();
      }

      if (pwaInstrument) {
        setPhase("uploading");
        setStatusText("최근 악보를 찾는 중…");
        setFindingScore(true);
        try {
          const latest = await fetchLatestScoreForPartType({
            apiBaseUrl,
            partType: pwaInstrument.partType,
          });
          if (!mountedRef.current || ac.signal.aborted) return;
          if (latest) {
            setScorePrompt({
              sheetId: latest.sheetId,
              title: latest.title,
              instrumentLabel: pwaInstrument.label,
              updatedAtLabel: latest.updatedAtLabel,
              partType: pwaInstrument.partType,
            });
            setPhase("success");
            return;
          }
        } catch {
          /* 저장 악보 조회 실패 — 메인으로 폴백 */
        } finally {
          if (mountedRef.current) {
            setFindingScore(false);
          }
        }

        if (!debug) {
          const q = new URLSearchParams({ instrument: pwaInstrument.partType });
          scheduleRedirect(`/?${q.toString()}`, isPwaMinimal ? 500 : 1200);
          return;
        }

        setPhase("success");
        setStatusText(
          `인식된 악기: ${pwaInstrument.label} — 저장된 ${pwaInstrument.label} 악보가 없습니다.`,
        );
        return;
      }

      if (!debug) {
        scheduleRedirect(
          mode === "enroll" || mode === "re-enroll"
            ? attendanceAfterEnrollPath(returnTo)
            : sessionId && mode === "check-in"
              ? attendanceAfterCheckInPath(sessionId)
              : sessionId
                ? ATTENDANCE_SESSION_PATHS.detail(sessionId)
                : ATTENDANCE_PATHS.hub,
          2500,
        );
        return;
      }

      setPhase("success");
      setStatusText(
        debug
          ? "전송 완료. 아래 촬영본·악기 인식 결과를 확인하세요."
          : mode === "enroll" || mode === "re-enroll"
            ? "등록이 완료되었습니다."
            : mode === "check-in"
              ? "출석이 확인되었습니다."
              : "연주자 확인이 완료되었습니다.",
      );
    } catch (e) {
      stopStream();
      if (!mountedRef.current) return;
      const err = e instanceof Error ? e : new Error(String(e));
      if (mode === "pwa-start" && isInstrumentRecognitionFailure(err)) {
        failInstrumentRecognitionAndGoMain(err.message);
        return;
      }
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
    apiBaseUrl,
    appendUploadLog,
    debug,
    isPwaMinimal,
    mode,
    returnTo,
    revokeShotUrl,
    failInstrumentRecognitionAndGoMain,
    scheduleRedirect,
    sessionId,
    setShotPreview,
    stopStream,
    uploadCapture,
  ]);

  useEffect(() => {
    mountedRef.current = true;
    const id = window.setTimeout(() => void runPipeline(), 0);
    return () => {
      mountedRef.current = false;
      window.clearTimeout(id);
      if (redirectTimerRef.current) {
        window.clearTimeout(redirectTimerRef.current);
        redirectTimerRef.current = null;
      }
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

  const minimalStatusText = findingScore
    ? "최근 악보를 찾는 중입니다."
    : phase === "uploading"
      ? "악기를 인식중입니다."
      : phase === "capturing"
        ? "촬영중입니다."
        : "사용자를 인식중입니다.";

  const showMinimalLoadingRing =
    !scorePrompt &&
    (phase === "starting" || phase === "preview" || phase === "uploading");

  const scorePromptModal = scorePrompt ? (
    <PwaRecentScorePrompt
      sheetId={scorePrompt.sheetId}
      title={scorePrompt.title}
      instrumentLabel={scorePrompt.instrumentLabel}
      updatedAtLabel={scorePrompt.updatedAtLabel}
      autoOpen={!debug}
      onCancel={() => goToMainWithInstrument(scorePrompt.partType)}
      onOpen={goToSheetViewer}
    />
  ) : null;

  if (isPwaMinimal) {
    return (
      <>
        <div className={styles.rootMinimal}>
        <div className={styles.minimalStack}>
          <header className={styles.minimalHeader}>
            <Image
              src={bandiLogo}
              alt="BANDI"
              priority
              className={styles.minimalLogo}
            />
          </header>

          <div className={styles.cameraShell}>
          <video
            ref={videoRef}
            className={styles.shellVideo}
            playsInline
            muted
            autoPlay
            aria-label="사용자 인식 카메라"
          />
          <div className={styles.cameraFrame}>
            <p className={styles.cameraStatus}>{minimalStatusText}</p>
            {showMinimalLoadingRing ? (
              <span className={styles.loadingRing} aria-label="인식 중" />
            ) : null}
          </div>
          </div>
        </div>

        {phase === "error" || phase === "permission-denied" ? (
          <div className={styles.minimalError} role="alert">
            <p className={styles.minimalErrorText}>{statusText}</p>
            <button
              type="button"
              className={styles.minimalRetry}
              onClick={() => void runPipeline()}
            >
              다시 시도
            </button>
          </div>
        ) : null}
      </div>
        {scorePromptModal}
      </>
    );
  }

  return (
    <>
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
            download={shotDownloadName ?? `bandi-face-${mode}.jpg`}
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
            {instrumentResult.user ? ` · ${instrumentResult.user}` : ""}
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
      {scorePromptModal}
    </>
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
