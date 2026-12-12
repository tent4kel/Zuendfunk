import type { Metadata, Viewport } from "next";
import { Outfit } from "next/font/google";
import "./globals.css";

const outfit = Outfit({
  subsets: ["latin"],
  variable: "--font-outfit"
});

export const metadata: Metadata = {
  title: "Zündfunk Direkt",
  description: "Die neuesten Zündfunk-Sendungen direkt abspielen."
};

// Extend to the screen edges so that the player pill can be placed relative
// to the home indicator via env(safe-area-inset-bottom).
export const viewport: Viewport = {
  viewportFit: "cover"
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="de">
      <body className={outfit.variable}>{children}</body>
    </html>
  );
}
