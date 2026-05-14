import styles from "./layout.module.css";

export default function HomeLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return <div className={styles.shell}>{children}</div>;
}
