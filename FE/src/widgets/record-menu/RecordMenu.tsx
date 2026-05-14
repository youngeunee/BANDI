"use client";

import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  RECORD_MENU_ITEMS,
  RECORD_MENU_PATHS,
  recordMenuIndexFromPathname,
} from "./record-menu.constants";
import styles from "./RecordMenu.module.css";

const SEGMENT_DEG = 360 / RECORD_MENU_ITEMS.length;

/** Vertical spacing between menu item centers (rem) — `RecordMenu.module.css`의 transform과 맞춤 */
const MENU_STACK_STEP_REM = 2.85;

/** 휠 스크롤 → 회전: `deltaY`에 곱함 (클수록 민감) */
const WHEEL_SENSITIVITY = 0.42;
/** 한 번의 휠 이벤트로 더해질 각도 상한 */
const WHEEL_MAX_DEG = 88;
/** 아주 작은 deltaY에도 최소 이 각도만큼은 돌림 (트랙패드) */
const WHEEL_MIN_DEG = 14;
/** 각도 델타 정규화 기준 — 180° 초과 시 반대 방향으로 보정 */
const ANGLE_HALF_CIRCLE = 180;

function menuStackVar(stackOffsetRem: number): React.CSSProperties {
  return {
    ["--menu-stack-y" as string]: `${stackOffsetRem}rem`,
  } as React.CSSProperties;
}

function discRotationVar(deg: number): React.CSSProperties {
  return {
    ["--disc-rotation" as string]: `${deg}deg`,
  } as React.CSSProperties;
}

function getPointerAngleDeg(
  clientX: number,
  clientY: number,
  rect: DOMRect,
): number {
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  return (Math.atan2(clientY - cy, clientX - cx) * 180) / Math.PI;
}

function normalizeDeg(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

function rotationToActiveIndex(rotation: number): number {
  const normalized = normalizeDeg(rotation);
  return Math.floor(normalized / SEGMENT_DEG) % RECORD_MENU_ITEMS.length;
}

export type RecordMenuProps = {
  onActiveIndexChange?: (index: number) => void;
};

export function RecordMenu({ onActiveIndexChange }: RecordMenuProps) {
  const pathname = usePathname();
  /** `usePathname()`은 `string | null` — 라우팅 비교·인덱스 계산은 항상 문자열로 통일 */
  const pathForMenu = pathname ?? "/";
  const router = useRouter();
  const [rotation, setRotation] = useState(
    () => recordMenuIndexFromPathname(pathForMenu) * SEGMENT_DEG,
  );
  const [isDragging, setIsDragging] = useState(false);
  const lastAngleRef = useRef<number | null>(null);
  const areaRef = useRef<HTMLDivElement>(null);

  const activeIndex = useMemo(
    () => rotationToActiveIndex(rotation),
    [rotation],
  );

  useEffect(() => {
    const idx = recordMenuIndexFromPathname(pathForMenu);
    const id = requestAnimationFrame(() => {
      setRotation(idx * SEGMENT_DEG);
    });
    return () => cancelAnimationFrame(id);
  }, [pathForMenu]);

  useEffect(() => {
    if (isDragging) return;
    const isMenuPath = (RECORD_MENU_PATHS as readonly string[]).includes(pathForMenu);
    if (!isMenuPath) return;
    const idx = rotationToActiveIndex(rotation);
    const nextPath = RECORD_MENU_PATHS[idx];
    if (nextPath !== pathForMenu) {
      router.push(nextPath);
    }
  }, [rotation, isDragging, pathForMenu, router]);

  useEffect(() => {
    onActiveIndexChange?.(activeIndex);
  }, [activeIndex, onActiveIndexChange]);

  const applyDelta = useCallback((deltaDeg: number) => {
    setRotation((r) => r + deltaDeg);
  }, []);

  const handlePointerDown = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      const el = areaRef.current;
      if (!el) return;
      el.setPointerCapture(event.pointerId);
      setIsDragging(true);
      const rect = el.getBoundingClientRect();
      lastAngleRef.current = getPointerAngleDeg(
        event.clientX,
        event.clientY,
        rect,
      );
    },
    [],
  );

  const handlePointerMove = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      const el = areaRef.current;
      if (!el || lastAngleRef.current === null) return;
      const rect = el.getBoundingClientRect();
      const angle = getPointerAngleDeg(event.clientX, event.clientY, rect);
      let delta = angle - lastAngleRef.current;
      if (delta > ANGLE_HALF_CIRCLE) delta -= 360;
      if (delta < -ANGLE_HALF_CIRCLE) delta += 360;
      lastAngleRef.current = angle;
      applyDelta(delta);
    },
    [applyDelta],
  );

  const endDrag = useCallback(() => {
    lastAngleRef.current = null;
    setIsDragging(false);
  }, []);

  const handlePointerUp = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      try {
        event.currentTarget.releasePointerCapture(event.pointerId);
      } catch {
        /* ignore */
      }
      endDrag();
    },
    [endDrag],
  );

  const handleWheel = useCallback(
    (event: React.WheelEvent<HTMLDivElement>) => {
      event.preventDefault();
      const dy = event.deltaY;
      if (dy === 0) return;
      const sign = Math.sign(dy);
      const scaled = Math.min(
        Math.abs(dy) * WHEEL_SENSITIVITY,
        WHEEL_MAX_DEG,
      );
      const step = Math.max(scaled, WHEEL_MIN_DEG);
      applyDelta(sign * step);
    },
    [applyDelta],
  );

  const selectIndex = useCallback((index: number) => {
    setRotation((r) => {
      const current = rotationToActiveIndex(r);
      if (current === index) return r;
      const base = Math.floor(r / 360) * 360;
      return base + index * SEGMENT_DEG;
    });
  }, []);

  return (
    <div className={styles.root}>
      <div className={styles.discColumn}>
        <div
          ref={areaRef}
          role="group"
          aria-label="Main menu"
          className={styles.discInteractive}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onLostPointerCapture={endDrag}
          onWheel={handleWheel}
        >
          <div
            className={`${styles.discRotate} ${isDragging ? styles.discRotateDragging : styles.discRotateAnimating}`}
            style={discRotationVar(rotation)}
          >
            <Image
              src="/record.png"
              alt=""
              width={800}
              height={800}
              priority
              draggable={false}
              className={styles.discImage}
            />
          </div>
        </div>
      </div>

      <nav className={styles.nav} aria-label="Sections">
        {RECORD_MENU_ITEMS.map((label, index) => {
          const isActive = index === activeIndex;
          const stackOffset = (index - activeIndex) * MENU_STACK_STEP_REM;
          return (
            <button
              key={label}
              type="button"
              onClick={() => selectIndex(index)}
              style={menuStackVar(stackOffset)}
              className={[
                styles.menuItem,
                isActive ? styles.menuItemActive : styles.menuItemInactive,
                isActive
                  ? styles.menuItemOffsetActive
                  : styles.menuItemOffsetInactive,
              ].join(" ")}
            >
              {label}
            </button>
          );
        })}
      </nav>
    </div>
  );
}