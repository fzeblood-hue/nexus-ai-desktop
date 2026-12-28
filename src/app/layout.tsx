import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono, Space_Grotesk } from "next/font/google";
import { SITE_URL, SITE_NAME, SITE_DESCRIPTION } from "@/lib/site";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-sans", display: "swap" });
const jetbrains = JetBrains_Mono({ subsets: ["latin"], variable: "--font-mono", display: "swap" });
const display = Space_Grotesk({ subsets: ["latin"], variable: "--font-display", display: "swap" });

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  applicationName: SITE_NAME,
  title: {
    default: "Nexus AI — One workspace, every model",
    template: "%s · Nexus AI"
  },
  description: SITE_DESCRIPTION,
  keywords: [
    "Nexus AI",
    "AI chat",
    "multi-model AI",
    "GPT-4o",
    "Gemini",
    "Claude",
    "Grok",
    "DeepSeek",
    "Mistral",
    "Llama",
    "AI image generator",
    "AI desktop app",
    "computer control AI"
  ],
  alternates: { canonical: "/" },
  manifest: "/manifest.webmanifest",
  robots: {
    index: true,
    follow: true,
    googleBot: { index: true, follow: true }
  },
  openGraph: {
    type: "website",
    url: SITE_URL,
    siteName: SITE_NAME,
    title: "Nexus AI — Every AI model. One clean workspace.",
    description: SITE_DESCRIPTION,
    locale: "en_US"
  },
  twitter: {
    card: "summary_large_image",
    title: "Nexus AI — Every AI model. One clean workspace.",
    description: SITE_DESCRIPTION
  },
  category: "technology"
};

export const viewport: Viewport = {
  themeColor: "#07060b",
  width: "device-width",
  initialScale: 1
};

const themeScript = `
(function(){
  try {
    var t = localStorage.getItem('nexus-theme') || 'dark';
    var resolved = t === 'system'
      ? (window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark')
      : t;
    if (resolved === 'light') document.documentElement.classList.add('light');
    document.documentElement.dataset.theme = resolved;
    var ui = JSON.parse(localStorage.getItem('nexus-ui-prefs') || '{}');
    if (ui.buttonFinish) document.documentElement.dataset.finish = ui.buttonFinish;
    if (ui.dockPlacement) document.documentElement.dataset.dock = ui.dockPlacement;
    if (ui.accent) document.documentElement.dataset.accent = ui.accent;
    if (ui.font) document.documentElement.dataset.font = ui.font;
    // Custom theme palette (accent + whole page colours) applied before first paint.
    var vars = JSON.parse(localStorage.getItem('nexus-theme-vars') || '{}');
    for (var k in vars) {
      if (Object.prototype.hasOwnProperty.call(vars, k)) {
        document.documentElement.style.setProperty(k, vars[k]);
      }
    }
    // A light custom background switches the whole app to light mode even if
    // the preset theme was dark.
    if (ui.customTheme && ui.customBg) {
      var hex = String(ui.customBg).replace('#', '');
      if (hex.length === 3) hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
      if (hex.length === 6) {
        var lum =
          0.2126 * (parseInt(hex.slice(0, 2), 16) / 255) +
          0.7152 * (parseInt(hex.slice(2, 4), 16) / 255) +
          0.0722 * (parseInt(hex.slice(4, 6), 16) / 255);
        var isLight = lum > 0.55;
        document.documentElement.classList.toggle('light', isLight);
        document.documentElement.dataset.theme = isLight ? 'light' : 'dark';
        document.documentElement.style.colorScheme = isLight ? 'light' : 'dark';
      }
    }
  } catch (e) {}
})();
`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className={`${inter.variable} ${jetbrains.variable} ${display.variable} font-sans antialiased`}>
        <a href="#main-content" className="skip-link">
          Skip to content
        </a>
        {children}
      </body>
    </html>
  );
}
