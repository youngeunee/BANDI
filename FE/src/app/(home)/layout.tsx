import { PwaStandaloneEntryRedirect } from "@/views/attendance/PwaStandaloneEntryRedirect";

import styles from "./layout.module.css";

export default function HomeLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <div className={styles.shell}>
      <PwaStandaloneEntryRedirect />
      {children}
    </div>
  );
}
