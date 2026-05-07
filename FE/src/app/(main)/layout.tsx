import Image from "next/image";
import Link from "next/link";
import { MainHeader } from "@/shared/ui/main-header";
import { RecordMenu } from "@/widgets/record-menu";

import styles from "@/views/home-page/HomePage.module.css";

export default function MainRouteLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <div className={styles.root}>
      <Link href="/" className={styles.logoLink}>
        <Image src="/logo.png" alt="Bandi logo" width={180} height={60} />
      </Link>
      <MainHeader />

      <div className={styles.inner}>
        <div className={styles.recordSlot}>
          <RecordMenu />
        </div>

        <main className={styles.main}>{children}</main>
      </div>
    </div>
  );
}