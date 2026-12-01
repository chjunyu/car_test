import type { Metadata } from "next";
import { Navbar } from "@/components/Navbar";
import "./globals.css";

export const metadata: Metadata = {
  title: "BioMorph Garage — AI Bio-Vehicle Customization Simulator",
  description:
    "Creature-to-Vehicle AI customization platform powered by Next.js, Godot 4 Web, FastAPI, Supabase, and Google Colab.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-carbon-950 text-slate-100 antialiased">
        <Navbar />
        <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">{children}</main>
      </body>
    </html>
  );
}
