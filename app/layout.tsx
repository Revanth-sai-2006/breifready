import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "BriefReady: turn a vague request into a clear project brief",
  description: "Paste a client's project request. Get Confirmed, Unclear and Missing items with quotes, an editable brief, a deliverables checklist and the questions to ask. No quote, no confirmation.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen font-sans">{children}</body>
    </html>
  );
}
