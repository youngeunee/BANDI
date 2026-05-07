export const MAIN_PAGE_COPY = {
  subtitle: "합주를 위한 우리의 밴드 매니저",
  title: "BANDI",
  cta: "지금 만들어보기 →",
  ctaHref: "/producing-music-sheet",
} as const;

export const MAIN_PAGE_FEATURES = [
  {
    key: "upload",
    title: "음악 업로드",
    desc: "음악을 업로드하면\n자동으로 악보를 만들어요.",
  },
  {
    key: "arrange",
    title: "음악 편곡",
    desc: "밴드 파트별 악보를\n자동으로 편곡해요.",
  },
  {
    key: "feedback",
    title: "합주 피드백",
    desc: "연주 녹음을 분석해\n합주 피드백을 제공해요.",
  },
] as const;