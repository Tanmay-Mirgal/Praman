import "./globals.css";
import type { ReactNode } from "react";
import { Fraunces, Instrument_Sans } from "next/font/google";
import { Providers } from "@/components/providers";

const display = Fraunces({ subsets: ["latin"], variable: "--font-display", display: "swap" });
const body = Instrument_Sans({ subsets: ["latin"], variable: "--font-body", display: "swap" });

export const metadata = {
  title: "Praman - verified skill proof for placements",
  description: "Every skill sits on an evidence ladder. Every eligibility decision is explainable, replayable and appealable.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${body.variable}`}>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
