import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { WalletProviders } from "@/components/WalletProviders";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "ThesisGuard",
  description: "Deterministic evidence, sizing, and an adversarial memo for a Solana thesis.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <WalletProviders>
          <div className="flex min-h-full flex-1 flex-col">
            {children}
            <footer className="border-t border-[var(--line)] px-6 py-4 text-center font-mono text-[11px] tracking-[0.18em] text-[var(--muted)] uppercase">
              Data provided by CoinGecko
            </footer>
          </div>
        </WalletProviders>
      </body>
    </html>
  );
}
