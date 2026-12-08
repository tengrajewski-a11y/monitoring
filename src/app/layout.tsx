import type { Metadata, Viewport } from "next";
import { Inter, Newsreader } from "next/font/google";
import "./globals.css";
import { getCurrentUser } from "@/lib/auth";
import { AppShell } from "@/components/shell/AppShell";
import { THEME_SCRIPT } from "@/components/shell/theme-script";
import { ToastProvider } from "@/components/ui/Toast";

const inter = Inter({
  subsets: ["latin", "latin-ext"],
  variable: "--font-inter",
  display: "swap",
});

const newsreader = Newsreader({
  subsets: ["latin", "latin-ext"],
  variable: "--font-newsreader",
  axes: ["opsz"],
  display: "swap",
});

/** Publiczny adres aplikacji (absolutne URL-e obrazu OG). Opcjonalny — APP_URL w .env. */
function resolveMetadataBase(): URL {
  const candidates = [
    process.env.APP_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL && `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`,
  ];
  for (const c of candidates) {
    if (!c) continue;
    try {
      return new URL(c);
    } catch {
      /* niepoprawny adres — próbujemy dalej */
    }
  }
  return new URL("http://127.0.0.1:3000");
}

export const metadata: Metadata = {
  metadataBase: resolveMetadataBase(),
  title: {
    template: "%s · Omnitoring",
    default: "Omnitoring — All Channels. One Intelligence.",
  },
  description:
    "Omnitoring — monitoring legislacji, komisji sejmowych, mediów i social mediów w jednym miejscu. Produkt Trinity Trust Corporate Counsel.",
  applicationName: "Omnitoring",
  authors: [{ name: "Trinity Trust Corporate Counsel" }],
  openGraph: {
    title: "Omnitoring — All Channels. One Intelligence.",
    description: "Legislacja, komisje sejmowe, media i social media — w jednym, inteligentnym monitoringu.",
    siteName: "Omnitoring",
    locale: "pl_PL",
    type: "website",
  },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f7f8fb" },
    { media: "(prefers-color-scheme: dark)", color: "#0a0c14" },
  ],
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const user = await getCurrentUser();

  return (
    <html
      lang="pl"
      className={`${inter.variable} ${newsreader.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-full bg-background text-foreground">
        <ToastProvider>
          {user ? (
            <AppShell user={{ name: user.name, email: user.email, role: user.role }}>{children}</AppShell>
          ) : (
            <main id="tresc">{children}</main>
          )}
        </ToastProvider>
      </body>
    </html>
  );
}
