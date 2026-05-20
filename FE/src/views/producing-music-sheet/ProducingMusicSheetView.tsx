"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { runMusicJobPipeline } from "@/features/music-job/model/runMusicJobPipeline";
import { BANDI_MY_SCORES_REFRESH_EVENT } from "@/features/my-scores/constants";
import { BACKEND_ACCESS_TOKEN_STORAGE_KEY } from "@/shared/constants/backend-auth";
import { resolveApiBaseUrl } from "@/shared/config/browser-api-base";
import { isHttpError } from "@/shared/lib/http/error";

import styles from "./ProducingMusicSheetView.module.css";

export type ProducingMusicSheetViewProps = {
  apiBaseUrl?: string | null;
  initialSourceUrl: string;
  initialTitle?: string;
};

type Phase = "idle" | "running" | "success" | "error";

function jobStatusMessage(status: string): string {
  switch (status) {
    case "PENDING":
      return "작업이 대기 중입니다.";
    case "DOWNLOADING":
      return "원본을 받는 중입니다.";
    case "PROCESSING":
      return "악보를 생성하는 중입니다.";
    case "DONE":
      return "생성이 완료되었습니다. PDF를 준비합니다.";
    case "FAILED":
      return "작업이 실패했습니다.";
    default:
      return `상태: ${status}`;
  }
}

function readAccessToken(): string | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    const t = localStorage.getItem(BACKEND_ACCESS_TOKEN_STORAGE_KEY)?.trim();
    return t && t.length > 0 ? t : null;
  } catch {
    return null;
  }
}

export function ProducingMusicSheetView({
  apiBaseUrl,
  initialSourceUrl,
  initialTitle = "",
}: ProducingMusicSheetViewProps) {
  const router = useRouter();
  const abortRef = useRef<AbortController | null>(null);
  const userRequestedAbortRef = useRef(false);

  const normalizedUrl = useMemo(() => {
    const t = initialSourceUrl.trim();
    if (!t || !URL.canParse(t)) {
      return null;
    }
    return new URL(t).href;
  }, [initialSourceUrl]);

  const normalizedTitle = useMemo(() => initialTitle.trim(), [initialTitle]);

  const base = resolveApiBaseUrl(apiBaseUrl ?? undefined);

  const [phase, setPhase] = useState<Phase>(() => (normalizedUrl ? "idle" : "error"));
  const [statusMessage, setStatusMessage] = useState<string>(
    normalizedUrl ? "작업을 준비하고 있습니다." : "유효한 주소가 아닙니다.",
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(
    normalizedUrl ? null : "홈에서 다시 링크를 입력해 주세요.",
  );
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);

  const missingApiBase = Boolean(normalizedUrl && !base);

  const runPipeline = useCallback(async () => {
    if (!normalizedUrl) {
      setPhase("error");
      setErrorMessage("유효한 주소가 아닙니다.");
      return;
    }
    if (!base) {
      setPhase("error");
      setErrorMessage("API 주소가 설정되지 않았습니다. 환경 변수 BASE_URL을 확인해 주세요.");
      return;
    }

    userRequestedAbortRef.current = false;
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;

    setPhase("running");
    setErrorMessage(null);
    setDownloadUrl(null);
    setStatusMessage("작업을 시작했습니다.");

    const token = readAccessToken();

    try {
      const result = await runMusicJobPipeline({
        baseUrl: base,
        sourceUrl: normalizedUrl,
        title: normalizedTitle || null,
        accessToken: token,
        signal: ac.signal,
        onJobUpdate: (job) => {
          setStatusMessage(jobStatusMessage(job.status));
        },
      });
      if (ac.signal.aborted) {
        return;
      }
      setDownloadUrl(result.downloadUrl);
      setPhase("success");
      setStatusMessage("악보 PDF를 받을 수 있습니다.");
      window.dispatchEvent(new Event(BANDI_MY_SCORES_REFRESH_EVENT));
    } catch (e: unknown) {
      if (e instanceof DOMException && e.name === "AbortError") {
        if (userRequestedAbortRef.current) {
          userRequestedAbortRef.current = false;
          setPhase("idle");
          setStatusMessage("중단되었습니다.");
        }
        return;
      }
      setPhase("error");
      if (isHttpError(e)) {
        setErrorMessage(e.message);
      } else if (e instanceof Error) {
        setErrorMessage(e.message);
      } else {
        setErrorMessage("요청 처리 중 오류가 발생했습니다.");
      }
    }
  }, [base, normalizedTitle, normalizedUrl]);

  useEffect(() => {
    if (!normalizedUrl || !base) {
      return;
    }
    queueMicrotask(() => {
      void runPipeline();
    });
    return () => {
      abortRef.current?.abort();
    };
  }, [base, normalizedUrl, runPipeline]);

  const openPdf = useCallback(() => {
    if (!downloadUrl) {
      return;
    }
    const opened = window.open(downloadUrl, "_blank", "noopener,noreferrer");
    if (!opened) {
      window.location.assign(downloadUrl);
    }
  }, [downloadUrl]);

  const goHome = useCallback(() => {
    router.push("/");
    router.refresh();
  }, [router]);

  return (
    <div className={styles.root}>
      <Link href="/" className={styles.backLink}>
        ← 홈으로
      </Link>
      <h1 className={styles.title}>{normalizedTitle || "악보 생성"}</h1>
      {normalizedUrl ? <p className={styles.urlLine}>{normalizedUrl}</p> : null}

      <div className={styles.statusBox} aria-live="polite">
        <p className={styles.statusLabel}>상태</p>
        <p className={styles.statusText}>{statusMessage}</p>
      </div>

      <p className={styles.hint}>
        로그인한 상태에서 완료하면 내 악보 목록에 자동으로 저장됩니다. 비로그인이면 PDF만 받을 수 있습니다.
      </p>

      {missingApiBase ? (
        <p className={styles.error} role="alert">
          API 주소가 설정되지 않았습니다. 환경 변수 BASE_URL을 확인해 주세요.
        </p>
      ) : null}

      {errorMessage ? (
        <p className={styles.error} role="alert">
          {errorMessage}
        </p>
      ) : null}

      <div className={styles.actions}>
        {phase === "running" ? (
          <button
            type="button"
            className={`${styles.btn} ${styles.btnGhost}`}
            onClick={() => {
              userRequestedAbortRef.current = true;
              abortRef.current?.abort();
            }}
          >
            중단
          </button>
        ) : null}
        {phase === "success" && downloadUrl ? (
          <>
            <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} onClick={openPdf}>
              PDF 열기
            </button>
            <button type="button" className={`${styles.btn} ${styles.btnGhost}`} onClick={goHome}>
              홈으로
            </button>
          </>
        ) : null}
        {phase === "error" && normalizedUrl && base ? (
          <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} onClick={() => void runPipeline()}>
            다시 시도
          </button>
        ) : null}
      </div>
    </div>
  );
}
