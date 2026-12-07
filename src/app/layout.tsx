import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Sidebar } from "@/components/sidebar";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: {
    default: "FoodLoop AI",
    template: "%s · FoodLoop AI",
  },
  description:
    "FoodLoop AI membantu usaha makanan kecil dan komunitas mengelola persediaan dan memahami surplus makanan.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="id"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col font-sans md:flex-row">
        <Sidebar />
        <main className="flex-1 px-6 py-8 md:px-10">{children}</main>
      </body>
    </html>
  );
}
