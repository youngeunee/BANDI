import Link from "next/link";

import {
  ATTENDANCE_FACE_PATHS,
  ATTENDANCE_PATHS,
  ATTENDANCE_SESSION_PATHS,
} from "@/shared/config/attendance-routes";

import styles from "./AttendanceRouteScaffold.module.css";

type NavItem = { href: string; label: string; desc: string };

const FLOW: NavItem[] = [
  {
    href: ATTENDANCE_PATHS.hub,
    label: "허브",
    desc: "태블릿 홈 — 등록 여부·오늘 세션",
  },
  {
    href: ATTENDANCE_FACE_PATHS.enroll,
    label: "얼굴 등록 (1회)",
    desc: "최초 1회 enroll",
  },
  {
    href: ATTENDANCE_FACE_PATHS.reEnroll,
    label: "얼굴 재등록",
    desc: "조명·외모 변경 시",
  },
  {
    href: ATTENDANCE_SESSION_PATHS.list,
    label: "세션 목록",
    desc: "수업·연주 목록",
  },
  {
    href: ATTENDANCE_SESSION_PATHS.detail("demo-session"),
    label: "세션 상세 (예시)",
    desc: "출석·연주 버튼",
  },
  {
    href: ATTENDANCE_SESSION_PATHS.checkIn("demo-session"),
    label: "출석 확인",
    desc: "매 세션 verify → check-in API",
  },
  {
    href: ATTENDANCE_SESSION_PATHS.performance("demo-session"),
    label: "연주자 확인",
    desc: "연주 시작 시 verify",
  },
];

type AttendanceRouteScaffoldProps = {
  title: string;
  step?: string;
  sessionId?: string;
  children?: React.ReactNode;
};

export function AttendanceRouteScaffold({
  title,
  step,
  sessionId,
  children,
}: AttendanceRouteScaffoldProps) {
  return (
    <main className={styles.root}>
      <header className={styles.header}>
        <p className={styles.eyebrow}>출석 · 연주자 확인 (각자 태블릿)</p>
        <h1 className={styles.title}>{title}</h1>
        {step ? <p className={styles.step}>{step}</p> : null}
        {sessionId ? (
          <p className={styles.meta}>
            sessionId: <code>{sessionId}</code>
          </p>
        ) : null}
      </header>

      {children ? <section className={styles.body}>{children}</section> : null}

      <nav className={styles.nav} aria-label="출석 라우트 맵">
        <p className={styles.navTitle}>라우트 맵 (개발용)</p>
        <ul className={styles.navList}>
          {FLOW.map((item) => (
            <li key={item.href}>
              <Link href={item.href} className={styles.navLink}>
                {item.label}
              </Link>
              <span className={styles.navDesc}>{item.desc}</span>
            </li>
          ))}
        </ul>
      </nav>

      <footer className={styles.footer}>
        <Link href="/" className={styles.back}>
          BANDI 홈
        </Link>
      </footer>
    </main>
  );
}
