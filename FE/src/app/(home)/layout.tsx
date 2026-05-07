import { MainHeader } from "@/shared/ui/main-header";

import styles from "@/views/home-page/HomePage.module.css";

export default function HomeLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <div className={styles.root}>
      <MainHeader />
      {children}
    </div>
  );
}
