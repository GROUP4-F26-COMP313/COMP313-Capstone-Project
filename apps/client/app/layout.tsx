import { Suspense } from "react";
import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import LeaveGroupsPrompt from "@/components/LeaveGroupsPrompt";
import ReportNotices from "@/components/ReportNotices";
import PresenceProvider from "@/components/PresenceProvider";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "HolaThere",
  description: "Practice a language with one partner.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <Suspense fallback={null}>
          <PresenceProvider />
        </Suspense>
        <ReportNotices />
        <LeaveGroupsPrompt />
        {children}
      </body>
    </html>
  );
}
