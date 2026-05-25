"use client";

import { useEffect, useState } from "react";

import { isPwaStandalone } from "@/shared/lib/pwa/is-pwa-standalone";

/** PWA(standalone) + 세로(높이 > 너비) */
export function usePwaPortraitLayout(): boolean {
  const [active, setActive] = useState(false);

  useEffect(() => {
    const update = () => {
      const portrait =
        window.matchMedia("(orientation: portrait)").matches ||
        window.innerHeight > window.innerWidth;
      setActive(isPwaStandalone() && portrait);
    };

    update();
    const mq = window.matchMedia("(orientation: portrait)");
    mq.addEventListener("change", update);
    window.addEventListener("resize", update);
    return () => {
      mq.removeEventListener("change", update);
      window.removeEventListener("resize", update);
    };
  }, []);

  return active;
}
