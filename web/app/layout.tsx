import type { Metadata } from "next";
import localFont from "next/font/local";
import { AmbientLayer } from "@/components/AmbientLayer";
import { ThemeProvider } from "@/components/ThemeProvider";
import "./globals.css";

export const metadata: Metadata = {
  title: "Character Vault",
  description: "A small multi-session D&D character sheet and table.",
};

const sans = localFont({
  src: [
    { path: "./fonts/Inter-latin-400.woff2", weight: "400", style: "normal" },
    { path: "./fonts/Inter-latin-600.woff2", weight: "600", style: "normal" },
  ],
  variable: "--font-sans",
  display: "swap",
});

const display = localFont({
  src: [{ path: "./fonts/Newsreader-latin-500.woff2", weight: "500", style: "normal" }],
  variable: "--font-newsreader",
  display: "swap",
});

const garamond = localFont({
  src: [
    { path: "./fonts/EBGaramond-latin-400.woff2", weight: "400", style: "normal" },
    { path: "./fonts/EBGaramond-latin-500.woff2", weight: "500", style: "normal" },
    { path: "./fonts/EBGaramond-latin-600.woff2", weight: "600", style: "normal" },
    { path: "./fonts/EBGaramond-latin-400-italic.woff2", weight: "400", style: "italic" },
    { path: "./fonts/EBGaramond-latin-500-italic.woff2", weight: "500", style: "italic" },
    { path: "./fonts/EBGaramond-latin-600-italic.woff2", weight: "600", style: "italic" },
  ],
  variable: "--font-garamond",
  display: "swap",
});

const mono = localFont({
  src: [
    { path: "./fonts/JetBrainsMono-latin-400.woff2", weight: "400", style: "normal" },
    { path: "./fonts/JetBrainsMono-latin-500.woff2", weight: "500", style: "normal" },
    { path: "./fonts/JetBrainsMono-latin-600.woff2", weight: "600", style: "normal" },
  ],
  variable: "--font-mono",
  display: "swap",
});

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${display.variable} ${garamond.variable} ${mono.variable}`}>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var t=localStorage.getItem('theme');if(t==='vellum')document.documentElement.setAttribute('data-theme','vellum');else localStorage.removeItem('theme');}catch(e){}})();`,
          }}
        />
      </head>
      <body>
        <ThemeProvider>
          <AmbientLayer />
          <div className="page-shell">{children}</div>
        </ThemeProvider>
      </body>
    </html>
  );
}
