import Link from "next/link";
import { ArrowRight, Cpu, Gauge, ShieldAlert, Sparkles, Wind, Wrench } from "lucide-react";

const BRAND_SHOWCASE = [
  {
    id: "demo-porsche",
    brand: "Porsche",
    vehicle: "911 GT3 RS",
    creature: "Golden Eagle",
    accent: "#D4AF37",
    traits: ["Winged", "Fastback", "GT3 Wing"],
    cd: "0.27 Cd (S-Grade)",
  },
  {
    id: "demo-lamborghini",
    brand: "Lamborghini",
    vehicle: "Aventador SVJ",
    creature: "Savanna Lion",
    accent: "#F59E0B",
    traits: ["Predator", "Wedge V12", "Low Stance"],
    cd: "0.25 Cd (S-Grade)",
  },
  {
    id: "demo-ferrari",
    brand: "Ferrari",
    vehicle: "SF90 Stradale",
    creature: "Crimson Dragon",
    accent: "#DC2626",
    traits: ["Mythical", "Mid-Engine", "Aero Ducts"],
    cd: "0.24 Cd (S-Grade)",
  },
  {
    id: "demo-mercedes",
    brand: "Mercedes-AMG",
    vehicle: "G63 G-Wagon",
    creature: "Armored Rhino",
    accent: "#64748B",
    traits: ["Armored", "Boxy SUV", "Rear Spare"],
    cd: "0.44 Cd (C-Grade)",
  },
  {
    id: "demo-tesla",
    brand: "Tesla",
    vehicle: "Cybertruck",
    creature: "Great White Shark",
    accent: "#CBD5E1",
    traits: ["Exoskeleton", "Full Lightbar", "Polygonal"],
    cd: "0.34 Cd (B-Grade)",
  },
];

export default function HomePage() {
  return (
    <div className="space-y-12 pb-12">
      <section className="relative overflow-hidden rounded-2xl border border-slate-800 bg-gradient-to-br from-carbon-900 via-carbon-950 to-slate-950 p-8 sm:p-12">
        <div className="max-w-3xl space-y-5">
          <div className="inline-flex items-center gap-2 rounded-full border border-gold-500/30 bg-gold-500/10 px-3 py-1 text-xs font-medium text-gold-400">
            <Sparkles className="h-3.5 w-3.5" />
            Next.js + 5 Real 3D .glb Brands + Godot 4 + FastAPI + Supabase + Colab TripoSR
          </div>
          <h1 className="text-3xl font-extrabold tracking-tight text-white sm:text-5xl">
            From Creature DNA to <span className="text-gold-400">Custom 3D Vehicle</span>
          </h1>
          <p className="text-sm leading-relaxed text-slate-300 sm:text-base">
            Upload any real or mythical creature. Our Human-in-the-Loop AI extracts biological traits and maps them into
            a real-time 3D garage with 5 brand silhouettes (Porsche, Lamborghini, Ferrari, Mercedes-AMG, Tesla), wind
            tunnel airflow, door-clearance collision testing, and Staff custom quoting.
          </p>
          <div className="flex flex-wrap gap-3 pt-2">
            <Link
              href="/create"
              className="inline-flex items-center gap-2 rounded-xl bg-gold-500 px-5 py-3 text-sm font-semibold text-carbon-950 shadow-lg shadow-amber-500/20 transition hover:bg-gold-400"
            >
              Start Bio-Vehicle Creation
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/garage/demo-porsche"
              className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-carbon-800 px-5 py-3 text-sm font-semibold text-slate-100 transition hover:border-slate-500"
            >
              <Wrench className="h-4 w-4 text-gold-400" />
              Inspect 5 Brand 3D Cars
            </Link>
          </div>
        </div>
      </section>

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          {
            icon: Sparkles,
            title: "1. Bio-AI & TripoSR",
            desc: "VLM + OpenCLIP extracts traits & palette; Colab TripoSR (Triplane-NeRF) generates 3D ornaments.",
          },
          {
            icon: Wind,
            title: "2. 3D Wind Tunnel",
            desc: "Real-time Cd & downforce calculation paired with animated 3D airflow streamlines.",
          },
          {
            icon: ShieldAlert,
            title: "3. 3D Door Safety",
            desc: "Simulate 0–70° 3D door swing between two adjacent parked cars with cm clearance alerts.",
          },
          {
            icon: Cpu,
            title: "4. HITL Weight Loop",
            desc: "User 1–5★ ratings optimize AI trait weights live; Admins can audit or lock parameters.",
          },
        ].map(({ icon: Icon, title, desc }) => (
          <div key={title} className="glass-panel rounded-xl p-5">
            <Icon className="mb-3 h-5 w-5 text-gold-400" />
            <h3 className="text-sm font-semibold text-white">{title}</h3>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-400">{desc}</p>
          </div>
        ))}
      </section>

      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-white">5 Real 3D Brand Vehicle Models (.glb)</h2>
          <Link href="/create" className="text-xs font-medium text-gold-400 hover:underline">
            Upload your own creature →
          </Link>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {BRAND_SHOWCASE.map((p) => (
            <Link
              key={p.id}
              href={`/garage/${p.id}`}
              className="glass-panel group flex flex-col justify-between rounded-xl p-5 transition hover:border-gold-500/50"
            >
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-gold-400">{p.brand}</span>
                  <span
                    className="h-3 w-3 rounded-full ring-2 ring-white/20"
                    style={{ backgroundColor: p.accent }}
                  />
                </div>
                <h3 className="mt-1 text-base font-bold text-white group-hover:text-gold-400">{p.vehicle}</h3>
                <p className="mt-0.5 text-[11px] text-slate-400">Bio-Match: {p.creature}</p>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {p.traits.map((t) => (
                    <span key={t} className="rounded bg-slate-800/90 px-2 py-0.5 text-[11px] text-slate-300">
                      {t}
                    </span>
                  ))}
                </div>
              </div>
              <div className="mt-4 flex items-center justify-between border-t border-slate-800 pt-3 text-xs text-slate-400">
                <span className="flex items-center gap-1">
                  <Gauge className="h-3.5 w-3.5 text-cyan-400" />
                  {p.cd}
                </span>
                <span className="text-gold-400">3D →</span>
              </div>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
