import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { ReactQueryProvider } from "@/lib/react-query-provider";
import { PwaInstallProvider } from "@/lib/pwa-install-provider";
import { IosInstallBanner } from "@/components/ios-install-banner";
import { LooplySplashIntro } from "@/components/LooplySplashIntro";
import { UiProviders } from "@/components/providers";
import { AuthProvider } from "@/lib/auth-context";
import { AuthenticatedLayout } from "@/components/layout/authenticated-layout";
import { CelebrationProvider } from "@/lib/celebration-context";
import { AbortErrorGuard } from "@/components/abort-error-guard";
import { SunsetAmbientBg } from "@/components/sunset-ambient-bg";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Looply",
  description: "Premium Project & Issue Management System",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Looply",
  },
  icons: {
    icon: [
      { url: "/favicon.svg", type: "image/svg+xml" },
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  viewportFit: "cover",
  themeColor: "#060E11",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      data-scroll-behavior="smooth"
      className={`${geistSans.variable} ${geistMono.variable} antialiased`}
    >
      <body className="flex min-h-dvh flex-col">
        {/* Anti-flash: apply persisted theme before first paint */}
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var t=localStorage.getItem('looply-theme')||'light';if(t==='dark')document.documentElement.classList.add('dark');}catch(e){}})();`,
          }}
        />
        <SunsetAmbientBg />
        <PwaInstallProvider>
          <AuthProvider>
            <ReactQueryProvider>
              <UiProviders>
                <CelebrationProvider>
                  <AuthenticatedLayout>{children}</AuthenticatedLayout>
                  <IosInstallBanner />
                  <LooplySplashIntro />
                  <AbortErrorGuard />
                </CelebrationProvider>
              </UiProviders>
            </ReactQueryProvider>
          </AuthProvider>
        </PwaInstallProvider>
      </body>
    </html>
  );
}
