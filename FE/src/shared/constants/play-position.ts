import type { LucideIcon } from "lucide-react";
import {
  AudioWaveform,
  Drum,
  Guitar,
  Mic2,
  Music2,
  PenLine,
  Piano,
  Sparkles,
  Wind,
} from "lucide-react";

export const PLAY_POSITION_STORAGE_KEY = "bandi_play_position_v1";

export type PlayPositionId =
  | "vocal"
  | "guitar"
  | "bass"
  | "drums"
  | "keys"
  | "composer"
  | "wind"
  | "strings"
  | "other";

export type PlayPositionOption = {
  id: PlayPositionId;
  label: string;
  hint: string;
  icon: LucideIcon;
  /** 카드 아이콘 배경 그라데이션 (시작, 끝) */
  accent: [string, string];
};

export const PLAY_POSITION_OPTIONS: PlayPositionOption[] = [
  { id: "vocal", label: "보컬", hint: "보이스 · 코러스", icon: Mic2, accent: ["#7c3aed", "#db2777"] },
  { id: "guitar", label: "기타", hint: "리듬 · 리드", icon: Guitar, accent: ["#ea580c", "#ca8a04"] },
  { id: "bass", label: "베이스", hint: "로우 엔드", icon: AudioWaveform, accent: ["#6366f1", "#7c3aed"] },
  { id: "drums", label: "드럼", hint: "퍼커션", icon: Drum, accent: ["#dc2626", "#ea580c"] },
  { id: "keys", label: "키보드", hint: "신스 · 피아노", icon: Piano, accent: ["#0891b2", "#2563eb"] },
  { id: "composer", label: "작곡·편곡", hint: "곡 작업", icon: PenLine, accent: ["#059669", "#0d9488"] },
  { id: "wind", label: "관악", hint: "색소폰 · 플룻 등", icon: Wind, accent: ["#0ea5e9", "#6366f1"] },
  { id: "strings", label: "현악", hint: "바이올린 · 첼로 등", icon: Music2, accent: ["#16a34a", "#15803d"] },
  { id: "other", label: "기타", hint: "다른 역할", icon: Sparkles, accent: ["#64748b", "#475569"] },
];
