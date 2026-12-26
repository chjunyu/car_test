"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Car, Cpu, Database, ShieldCheck, Sparkles, Wrench } from "lucide-react";

const NAV_ITEMS = [
  { href: "/", label: "Overview", icon: Car },
  { href: "/create", label: "Bio-AI Lab", icon: Sparkles },
  { href: "/dataset", label: "Dataset 建档", icon: Database },
  { href: "/garage/demo-eagle", label: "3D Garage", icon: Wrench },
  { href: "/staff/dashboard", label: "Staff Sell", icon: ShieldCheck },
  { href: "/admin", label: "Admin AI", icon: Cpu },
];

export function Navbar() {
  const pathname = usePathname();

  return (
    <header className="sticky top-0 z-50 border-b border-slate-800/80 bg-carbon-950/90 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6">
        <Link href="/" className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-gradient-to-br from-gold-400 to-amber-600 text-carbon-950 font-black shadow-lg shadow-amber-500/20">
            BM
          </div>
          <div>
            <span className="text-base font-bold tracking-wide text-slate-100">BioMorph Garage</span>
            <span className="ml-2 hidden rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wider text-gold-400 sm:inline">
              Godot 4 + AI
            </span>
          </div>
        </Link>

        <nav className="flex items-center gap-1 sm:gap-2">
          {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
            const active =
              href === "/"
                ? pathname === "/"
                : pathname.startsWith(href.split("/").slice(0, 2).join("/"));
            return (
              <Link
                key={href}
                href={href}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition sm:text-sm ${
                  active
                    ? "bg-gold-500/15 text-gold-400 ring-1 ring-gold-500/40"
                    : "text-slate-400 hover:bg-slate-800/70 hover:text-slate-100"
                }`}
              >
                <Icon className="h-4 w-4" />
                <span className="hidden md:inline">{label}</span>
              </Link>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
