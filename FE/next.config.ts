import type { NextConfig } from "next";
import { createRequire } from "node:module";

type PwaInit = (options: {
  dest: string;
  register: boolean;
  disable: boolean;
  workboxOptions: {
    skipWaiting: boolean;
    clientsClaim: boolean;
  };
}) => (config: NextConfig) => NextConfig;

const require = createRequire(import.meta.url);

function optionalWithPWA(): PwaInit {
  try {
    const mod = require("@ducanh2912/next-pwa") as { default?: PwaInit } | PwaInit;
    return typeof mod === "function" ? mod : mod.default!;
  } catch {
    return () => (config) => config;
  }
}

const baseConfig: NextConfig = {
  output: "standalone",
  /**
   * `BASE_URL`은 빌드 시점에 번들에 박지 않습니다.
   * (과거 `env: { BASE_URL }` 는 docker build 시 값이 비어 운영에서 apiBaseUrl 이 사라지는 원인이었음)
   * 런타임: compose `BASE_URL`, 로컬: `FE/.env`
   */
};

/**
 * next-pwa는 webpack 훅을 씁니다. Next.js 16 기본 dev는 Turbopack이라 충돌하므로
 * `npm run dev`는 `next dev --webpack`으로 실행해야 합니다.
 */
export default optionalWithPWA()({
  dest: "public",
  register: true,
  /** 개발에서도 설치·SW 테스트 가능 */
  disable: false,
  workboxOptions: {
    skipWaiting: true,
    clientsClaim: true,
  },
})(baseConfig);
