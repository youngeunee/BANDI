import type { NextConfig } from "next";
import withPWAInit from "@ducanh2912/next-pwa";

const baseConfig: NextConfig = {
  output: "standalone",
  /** `BASE_URL` 하나로 서버·클라이언트 공통 (NEXT_PUBLIC_* 불필요) */
  env: {
    BASE_URL: process.env.BASE_URL ?? "",
  },
};

/**
 * next-pwa는 webpack 훅을 씁니다. Next.js 16 기본 dev는 Turbopack이라 충돌하므로
 * `npm run dev`는 `next dev --webpack`으로 실행해야 합니다.
 */
export default withPWAInit({
  dest: "public",
  register: true,
  /** 개발에서도 설치·SW 테스트 가능 */
  disable: false,
  workboxOptions: {
    skipWaiting: true,
    clientsClaim: true,
  },
})(baseConfig);