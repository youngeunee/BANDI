import Image from "next/image";
import Link from "next/link";
import { Nanum_Myeongjo } from "next/font/google";
import { FileText, Music2, MessageCircle } from "lucide-react";

import { MAIN_PAGE_COPY, MAIN_PAGE_FEATURES } from "./main-page.constants";
import styles from "./MainPage.module.css";

const nanumMyeongjo = Nanum_Myeongjo({
  weight: ["400"],
  subsets: ["latin"],
});

const FEATURE_ICONS = [FileText, Music2, MessageCircle];

export function MainPage() {
  return (
    <div className={styles.root}>
      <div className={styles.recordWrapper}>
        <Image
          src="/record.png"
          alt="vinyl record"
          width={514}
          height={514}
          priority
          draggable={false}
          className={styles.record}
        />
      </div>

      <p className={`${styles.subtitle} ${nanumMyeongjo.className}`}>
        {MAIN_PAGE_COPY.subtitle}
      </p>

      <Image
        src="/logo.png"
        alt="Bandi logo"
        width={400}
        height={120}
        className={styles.logo}
      />

      <section className={styles.features} aria-label="Features">
        {MAIN_PAGE_FEATURES.map((feature, index) => {
          const Icon = FEATURE_ICONS[index];
          return (
            <article key={feature.key} className={styles.card}>
              <div className={styles.cardIcon}>
                <Icon size={40} color="white" strokeWidth={1.5} />
              </div>
              <h2 className={styles.cardTitle}>{feature.title}</h2>
              <p className={styles.cardDesc}>{feature.desc}</p>
            </article>
          );
        })}
      </section>

      <div className={styles.ctaWrapper}>
        <Link href={MAIN_PAGE_COPY.ctaHref} className={styles.ctaButton}>
          {MAIN_PAGE_COPY.cta}
        </Link>
      </div>
    </div>
  );
}