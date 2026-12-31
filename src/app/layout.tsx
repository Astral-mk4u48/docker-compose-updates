import type { Metadata, Viewport } from "next";
import "@fontsource/plus-jakarta-sans/500.css";
import "@fontsource/plus-jakarta-sans/600.css";
import "@fontsource/plus-jakarta-sans/700.css";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/500.css";
import "@fontsource/jetbrains-mono/600.css";
import { getEnv } from "@/lib/env";
import "./globals.css";

const appUrl = getEnv().NEXT_PUBLIC_APP_URL;

export const metadata: Metadata = {
  metadataBase: new URL(appUrl),
  title: {
    default: "Git-Driven Docker Compose Updates",
    template: "%s | Git-Driven Docker Compose Updates",
  },
  description:
    "Analyze Docker Compose files from Git repositories, identify container image tag updates, generate pull requests with unified git patches, export Keep a Changelog release notes, and scaffold Renovate rules.",
  alternates: {
    canonical: "/",
  },
  openGraph: {
    type: "website",
    url: "/",
    title: "Git-Driven Docker Compose Updates",
    description:
      "Parse Docker Compose manifests, detect outdated or floating container tags, and generate pull requests, unified diffs, changelogs, and Renovate configurations.",
    siteName: "Git-Driven Docker Compose Updates",
  },
  twitter: {
    card: "summary_large_image",
    title: "Git-Driven Docker Compose Updates",
    description:
      "Automate Docker Compose image update pull requests, unified git diffs, and Keep a Changelog exports.",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#F7F9FB",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="bg-canvas text-ink font-sans antialiased">
        {children}
      </body>
    </html>
  );
}
