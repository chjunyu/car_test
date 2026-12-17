"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, CheckCircle2, Image as ImageIcon, Loader2, Sparkles, UploadCloud } from "lucide-react";
import {
  analyzeCreatureApi,
  generateConceptApi,
  type AIJobResponse,
  type AnalyzeCreatureResponse,
} from "@/lib/api";

const QUICK_HINTS = ["fox (白狐)", "eagle", "shark", "rhino", "dragon", "lion"];

async function sampleImageDominantHex(file: File | null): Promise<string[]> {
  if (!file) return ["#F1F5F9", "#CBD5E1", "#334155"];
  try {
    const bmp = await createImageBitmap(file);
    const canvas = document.createElement("canvas");
    canvas.width = 48;
    canvas.height = 48;
    const ctx = canvas.getContext("2d");
    if (!ctx) return ["#F1F5F9", "#CBD5E1", "#334155"];
    ctx.drawImage(bmp, 0, 0, 48, 48);
    // Focus on center 60% where the creature usually is (reduces background bias)
    const imgData = ctx.getImageData(10, 10, 28, 28).data;
    let r = 0, g = 0, b = 0, count = 0;
    for (let i = 0; i < imgData.length; i += 4) {
      r += imgData[i];
      g += imgData[i + 1];
      b += imgData[i + 2];
      count++;
    }
    const toHex = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
    const primary = `#${toHex(r / count)}${toHex(g / count)}${toHex(b / count)}`.toUpperCase();
    return [primary, "#1E293B", "#94A3B8"];
  } catch {
    return ["#F1F5F9", "#1E293B", "#94A3B8"];
  }
}

export default function CreatePage() {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [hint, setHint] = useState<string>("");
  const [loading, setLoading] = useState(false);
  const [genLoading, setGenLoading] = useState(false);
  const [result, setResult] = useState<AnalyzeCreatureResponse | null>(null);
  const [conceptJob, setConceptJob] = useState<AIJobResponse | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const handleFileChange = (selected: File | null) => {
    setFile(selected);
    setResult(null);
    setConceptJob(null);
    if (selected) {
      setPreviewUrl(URL.createObjectURL(selected));
    } else {
      setPreviewUrl(null);
    }
  };

  const runAnalysis = async () => {
    setLoading(true);
    setNotice(null);
    const activeHint = hint.trim() || (file ? file.name : "fox");
    try {
      let uploadFile = file;
      if (!uploadFile) {
        const canvas = document.createElement("canvas");
        canvas.width = 64;
        canvas.height = 64;
        const ctx = canvas.getContext("2d");
        if (ctx) {
          const lower = activeHint.toLowerCase();
          ctx.fillStyle =
            lower.includes("fox") || lower.includes("白")
              ? "#F1F5F9"
              : lower.includes("shark")
                ? "#38bdf8"
                : lower.includes("dragon")
                  ? "#f43f5e"
                  : "#d4af37";
          ctx.fillRect(0, 0, 64, 64);
        }
        const blob = await new Promise<Blob>((resolve) =>
          canvas.toBlob((b) => resolve(b || new Blob()), "image/png")
        );
        uploadFile = new File([blob], `${activeHint}.png`, { type: "image/png" });
      }

      const data = await analyzeCreatureApi(uploadFile, activeHint);
      setResult(data);
    } catch {
      const lower = activeHint.toLowerCase();
      const sampledPalette = file
        ? await sampleImageDominantHex(file)
        : lower.includes("fox") || lower.includes("白")
          ? ["#F1F5F9", "#CBD5E1", "#1E293B"]
          : lower.includes("shark")
            ? ["#38BDF8", "#0F172A", "#94A3B8"]
            : lower.includes("dragon")
              ? ["#F43F5E", "#18181B", "#F59E0B"]
              : ["#D4AF37", "#1C1C1C", "#5C4033"];

      const isFox = lower.includes("fox") || lower.includes("狐") || lower.includes("白");
      const fallback: AnalyzeCreatureResponse = {
        upload_id: `upl_local_${Date.now().toString(36)}`,
        creature: {
          name: isFox
            ? "Arctic White Fox"
            : lower.includes("shark")
              ? "Great White Shark"
              : lower.includes("rhino")
                ? "Armored Rhino"
                : lower.includes("dragon")
                  ? "Crimson Dragon"
                  : "Golden Eagle",
          category: lower.includes("shark") ? "fish" : lower.includes("dragon") ? "fantasy" : isFox || lower.includes("rhino") ? "mammal" : "bird",
          confidence: 0.94,
          traits: isFox
            ? ["agile", "high_speed", "predator"]
            : lower.includes("shark")
              ? ["aquatic", "high_speed", "predator"]
              : lower.includes("rhino")
                ? ["armored", "heavy"]
                : lower.includes("dragon")
                  ? ["mythical", "winged", "predator"]
                  : ["winged", "high_speed", "predator"],
          palette: sampledPalette,
          texture_style: isFox ? "pearl_frost_metallic" : "metallic_bio",
        },
        vehicle_config: {
          chassis_id: isFox
            ? "chassis_porsche_911"
            : lower.includes("shark")
              ? "chassis_tesla_cybertruck"
              : lower.includes("rhino")
                ? "chassis_mercedes_g63"
                : lower.includes("dragon")
                  ? "chassis_ferrari_sf90"
                  : "chassis_lamborghini_aventador",
          parts: {
            wheel: lower.includes("rhino") ? "wheel_offroad_01" : lower.includes("shark") ? "wheel_blade_02" : "wheel_turbine_01",
            spoiler: lower.includes("shark") ? "spoiler_fin_dorsal" : "spoiler_wing_sharp_02",
            headlight: lower.includes("dragon") ? "light_plasma_fang" : "light_hawk_led_01",
            bodykit: lower.includes("rhino") ? "kit_heavy_plates_01" : "kit_aero_carbon_01",
            ornament_glb_url: null,
          },
          paint: {
            primary_hex: sampledPalette[0],
            secondary_hex: sampledPalette[1],
            metallic: 0.82,
            roughness: 0.22,
            wrap_texture_url: null,
          },
          suspension_offset: lower.includes("rhino") ? 0.02 : -0.02,
        },
        aero_metrics: {
          drag_coefficient: lower.includes("rhino") ? 0.44 : 0.25,
          downforce_newtons: lower.includes("rhino") ? 130 : 385,
          aero_grade: lower.includes("rhino") ? "C" : "S",
        },
        generation_prompt: `futuristic bio-vehicle inspired by ${activeHint}, primary paint ${sampledPalette[0]}, automotive studio lighting, 8k`,
        estimated_price: 30700,
      };
      setResult(fallback);
      setNotice("FastAPI backend offline — sampled real color from your uploaded image in local demo mode.");
    } finally {
      setLoading(false);
    }
  };

  const runConceptGen = async () => {
    if (!result) return;
    setGenLoading(true);
    try {
      const job = await generateConceptApi(result.creature.name, result.generation_prompt, "concept_image");
      setConceptJob(job);
    } catch {
      setConceptJob({
        id: `job_local_${Date.now().toString(36)}`,
        job_type: "concept_image",
        status: "failed_fallback",
        result_url: `/concept-art/fallback/${hint || "eagle"}.webp`,
        fallback_used: true,
        route_used: "fallback_cache",
        created_at: new Date().toISOString(),
      });
    } finally {
      setGenLoading(false);
    }
  };

  const openInGarage = () => {
    if (!result) return;
    const buildId = `bld_${result.upload_id}`;
    sessionStorage.setItem(`biomorph_build_${buildId}`, JSON.stringify(result));
    router.push(`/garage/${buildId}`);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white">Bio-AI Lab — Creature-to-Vehicle Analysis</h1>
        <p className="mt-1 text-sm text-slate-400">
          Upload any real or mythical creature image to extract biological traits, color palette, and AI-weighted 3D
          chassis configuration.
        </p>
      </div>

      {notice && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-300">
          {notice}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Left: Upload & Controls */}
        <div className="glass-panel space-y-5 rounded-2xl p-6">
          <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-700 bg-carbon-900/60 p-8 text-center transition hover:border-gold-500/60">
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => handleFileChange(e.target.files?.[0] ?? null)}
            />
            {previewUrl ? (
              <img src={previewUrl} alt="Creature preview" className="max-h-52 rounded-lg object-contain" />
            ) : (
              <>
                <UploadCloud className="mb-3 h-10 w-10 text-gold-400" />
                <p className="text-sm font-medium text-slate-200">Click to upload creature image (PNG / JPG / WebP)</p>
                <p className="mt-1 text-xs text-slate-500">Or pick a quick preset below to test immediately</p>
              </>
            )}
          </label>

          <div className="space-y-2">
            <label className="text-xs font-medium uppercase tracking-wider text-slate-400">
              Creature Hint / Quick Preset
            </label>
            <div className="flex flex-wrap gap-2">
              {QUICK_HINTS.map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => setHint(item)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium capitalize transition ${
                    hint === item
                      ? "bg-gold-500 text-carbon-950"
                      : "bg-slate-800 text-slate-300 hover:bg-slate-700"
                  }`}
                >
                  {item}
                </button>
              ))}
            </div>
            <input
              type="text"
              value={hint}
              onChange={(e) => setHint(e.target.value)}
              placeholder="e.g. Golden Eagle, Cyber Dragon, Great White Shark..."
              className="mt-2 w-full rounded-lg border border-slate-700 bg-carbon-900 px-3 py-2 text-sm text-white focus:border-gold-500 focus:outline-none"
            />
          </div>

          <button
            type="button"
            onClick={runAnalysis}
            disabled={loading}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-gold-500 py-3 text-sm font-semibold text-carbon-950 transition hover:bg-gold-400 disabled:opacity-50"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            {loading ? "Analyzing Biological Features..." : "Analyze Creature & Map 3D Vehicle"}
          </button>
        </div>

        {/* Right: AI Result */}
        <div className="glass-panel flex flex-col justify-between rounded-2xl p-6">
          {!result ? (
            <div className="flex h-full min-h-[320px] flex-col items-center justify-center text-center text-slate-500">
              <ImageIcon className="mb-3 h-10 w-10 opacity-40" />
              <p className="text-sm">Run AI analysis to inspect traits, palette, and recommended chassis JSON.</p>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="flex items-start justify-between border-b border-slate-800 pb-4">
                <div>
                  <span className="text-xs uppercase tracking-wider text-gold-400">
                    {result.creature.category} • {Math.round(result.creature.confidence * 100)}% confidence
                  </span>
                  <h2 className="text-xl font-bold text-white">{result.creature.name}</h2>
                </div>
                <span className="rounded-lg bg-cyan-500/15 px-2.5 py-1 text-xs font-bold text-cyan-300 ring-1 ring-cyan-500/30">
                  Aero Grade {result.aero_metrics.aero_grade}
                </span>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-medium text-slate-400">Extracted Traits & Dominant Palette</p>
                <div className="flex flex-wrap items-center gap-2">
                  {result.creature.traits.map((t) => (
                    <span key={t} className="rounded-md bg-slate-800 px-2.5 py-1 text-xs text-slate-200">
                      #{t}
                    </span>
                  ))}
                  <div className="ml-auto flex items-center gap-1.5">
                    {result.creature.palette.map((hex) => (
                      <span
                        key={hex}
                        title={hex}
                        className="h-5 w-5 rounded-full border border-white/20"
                        style={{ backgroundColor: hex }}
                      />
                    ))}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 rounded-xl bg-carbon-900/90 p-4 text-xs">
                <div>
                  <span className="text-slate-500">Recommended Chassis</span>
                  <p className="mt-0.5 font-semibold text-white">{result.vehicle_config.chassis_id}</p>
                </div>
                <div>
                  <span className="text-slate-500">Estimated Base Price</span>
                  <p className="mt-0.5 font-semibold text-gold-400">${result.estimated_price.toLocaleString()}</p>
                </div>
                <div>
                  <span className="text-slate-500">Drag / Downforce</span>
                  <p className="mt-0.5 font-semibold text-cyan-300">
                    {result.aero_metrics.drag_coefficient} Cd / {result.aero_metrics.downforce_newtons} N
                  </p>
                </div>
                <div>
                  <span className="text-slate-500">Spoiler & Kit</span>
                  <p className="mt-0.5 font-semibold text-slate-200">{result.vehicle_config.parts.spoiler}</p>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-slate-400">Colab / SD Concept Generation</span>
                  <button
                    type="button"
                    onClick={runConceptGen}
                    disabled={genLoading}
                    className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1 text-xs font-medium text-slate-200 hover:border-gold-500"
                  >
                    {genLoading ? "Dispatching..." : "Generate Concept Art"}
                  </button>
                </div>
                {conceptJob && (
                  <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-carbon-950 px-3 py-2 text-xs">
                    <span className="flex items-center gap-1.5 text-emerald-400">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Route: <strong>{conceptJob.route_used}</strong> ({conceptJob.status})
                    </span>
                    <span className="truncate text-slate-400">{conceptJob.result_url || "Queued on Colab GPU"}</span>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={openInGarage}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 py-3 text-sm font-semibold text-carbon-950 transition hover:bg-emerald-400"
              >
                Launch in Godot 4 3D Garage
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
