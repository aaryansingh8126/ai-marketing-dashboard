import "./globals.css";
import type { Metadata, Viewport } from "next";
export const metadata: Metadata = { title: { default: "Marketing Command Center", template: "%s | Marketing Command Center" }, description: "Ads, store and creative performance in one place." };
export const viewport: Viewport = { width: "device-width", initialScale: 1 };
export default function Root({ children }: { children: React.ReactNode }) { return <html lang="en"><body>{children}</body></html>; }
