import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";

import { AuthProviders } from "./providers";
import "./globals.css";
import styles from "./layout.module.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Music Sheet",
  description: "Upload audio and create sheet music",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="ko"
      className={`${geistSans.variable} ${geistMono.variable} ${styles.html}`}
    >
      <body className={styles.body}>
        <AuthProviders>{children}</AuthProviders>
      </body>
    </html>
  );
}
