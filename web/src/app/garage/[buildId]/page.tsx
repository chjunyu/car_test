"use client";

import { use, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Car,
  CheckCircle2,
  Crosshair,
  Eye,
  EyeOff,
  Gauge,
  Layers,
  RotateCcw,
  ShieldAlert,
  ShoppingBag,
  Sparkles,
  Star,
  Wind,
  Wrench,
} from "lucide-react";
import {
  BRAND_CAR_MODELS,
  computeAeroAndPrice,
  createOrderApi,
  fetchAnchors24Catalog,
  fetchDetachableParts,
  PART_CATALOG,
  rateBuildApi,
  redesignPartApi,
  type AnalyzeCreatureResponse,
  type DetachablePartMeta,
  type PartMaterialPreset,
  type PartOverride,
  type PartZone,
  type VehicleSkeleton24,
} from "@/lib/api";
import {
  sendToGodot,
  subscribeGodotMessages,
  type GodotMode,
  type SafetyTelemetry,
  type VehicleConfig,
} from "@/lib/godot-bridge";
import { Vehicle3DViewer } from "@/components/Vehicle3DViewer";
import { BespokePanel } from "@/components/BespokePanel";
import type { VehicleViewLayer } from "@/lib/vehicle-layers";
import {
  DEFAULT_BESPOKE_CONFIG,
  type BespokeConfig,
  type BespokeTab,
} from "@/lib/bespoke-config";

const DEFAULT_CONFIG: VehicleConfig = {
  chassis_id: "chassis_porsche_911",
  parts: {
    wheel: "wheel_turbine_01",
    spoiler: "spoiler_wing_sharp_02",
    headlight: "light_hawk_led_01",
    bodykit: "kit_aero_carbon_01",
    ornament_glb_url: null,
  },
  paint: {
    primary_hex: "#F1F5F9",
    secondary_hex: "#1C1C1C",
    metallic: 0.85,
    roughness: 0.18,
    wrap_texture_url: null,
  },
  suspension_offset: 0.0,
};

const ZONE_LABELS: Record<PartZone, string> = {
  front: "1. 车头部分 (Front)",
  side: "2. 车身侧面 (Side)",
  rear: "3. 车尾部分 (Rear)",
  roof_underbody: "4. 车顶与底部 (Roof & Floor)",
};

const MATERIAL_PRESETS: Array<{ id: PartMaterialPreset; label: string }> = [
  { id: "paint", label: "Body Paint" },
  { id: "carbon", label: "Carbon Fiber" },
  { id: "matte", label: "Matte Kevlar" },
  { id: "chrome", label: "Brushed Chrome" },
  { id: "emissive", label: "Neon Glow" },
];

export default function GaragePage({ params }: { params: Promise<{ buildId: string }> }) {
  const { buildId } = use(params);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  const [config, setConfig] = useState<VehicleConfig>(DEFAULT_CONFIG);
  const [bespoke, setBespoke] = useState<BespokeConfig>(DEFAULT_BESPOKE_CONFIG);
  const [bespokeTab, setBespokeTab] = useState<BespokeTab>("exterior");
  const [traits, setTraits] = useState<string[]>(["winged", "high_speed", "predator"]);
  const [creatureName, setCreatureName] = useState<string>("Golden Eagle");
  const [mode, setMode] = useState<GodotMode | "detach" | "bespoke">("bespoke");
  const [viewLayer, setViewLayer] = useState<VehicleViewLayer>("exterior");
  const [useGodotIframe, setUseGodotIframe] = useState(false);
  const [godotReady, setGodotReady] = useState(false);
  const [showSkeleton, setShowSkeleton] = useState(false);
  const [skeletonCatalog, setSkeletonCatalog] = useState<Record<string, VehicleSkeleton24>>({});

  // Detachable 47-Part Redesign Studio state
  const [detachableParts, setDetachableParts] = useState<DetachablePartMeta[]>([]);
  const [availablePartIds, setAvailablePartIds] = useState<string[]>([]);
  const [activeZone, setActiveZone] = useState<PartZone>("front");
  const [explodeAmount, setExplodeAmount] = useState<number>(0);
  const [selectedPartId, setSelectedPartId] = useState<string | null>("part_hood");
  const [popSelectedPart, setPopSelectedPart] = useState<boolean>(true);
  const [isolateSelected, setIsolateSelected] = useState<boolean>(false);
  const [partOverrides, setPartOverrides] = useState<Record<string, PartOverride>>({});
  const [redesignPrompt, setRedesignPrompt] = useState<string>("");
  const [redesignLoading, setRedesignLoading] = useState<boolean>(false);
  const [redesignMsg, setRedesignMsg] = useState<string | null>(null);

  // Door safety simulation controls
  const [bayWidth, setBayWidth] = useState<number>(2.4);
  const [doorAngle, setDoorAngle] = useState<number>(35);
  const [remoteTelemetry, setRemoteTelemetry] = useState<SafetyTelemetry | null>(null);

  // Rating & Order status
  const [rating, setRating] = useState<number>(0);
  const [ratingMsg, setRatingMsg] = useState<string | null>(null);
  const [orderMsg, setOrderMsg] = useState<string | null>(null);

  useEffect(() => {
    fetchAnchors24Catalog().then(setSkeletonCatalog).catch(() => {});
    fetchDetachableParts().then(setDetachableParts).catch(() => {});
  }, []);

  useEffect(() => {
    const saved = sessionStorage.getItem(`biomorph_build_${buildId}`);
    if (saved) {
      try {
        const parsed = JSON.parse(saved) as AnalyzeCreatureResponse;
        setConfig(parsed.vehicle_config);
        setTraits(parsed.creature.traits);
        setCreatureName(parsed.creature.name);
        return;
      } catch {
        // fallback to preset below
      }
    }

    const brandPresetMap: Record<string, { chassis: string; hex: string; bio: string; traits: string[] }> = {
      "demo-porsche": { chassis: "chassis_porsche_911", hex: "#D4AF37", bio: "Golden Eagle", traits: ["winged", "high_speed", "predator"] },
      "demo-eagle": { chassis: "chassis_porsche_911", hex: "#D4AF37", bio: "Golden Eagle", traits: ["winged", "high_speed", "predator"] },
      "demo-lamborghini": { chassis: "chassis_lamborghini_aventador", hex: "#F59E0B", bio: "Savanna Lion", traits: ["predator", "agile", "high_speed"] },
      "demo-ferrari": { chassis: "chassis_ferrari_sf90", hex: "#DC2626", bio: "Crimson Dragon", traits: ["mythical", "winged", "predator"] },
      "demo-dragon": { chassis: "chassis_ferrari_sf90", hex: "#DC2626", bio: "Crimson Dragon", traits: ["mythical", "winged", "predator"] },
      "demo-mercedes": { chassis: "chassis_mercedes_g63", hex: "#334155", bio: "Armored Rhino", traits: ["armored", "heavy"] },
      "demo-rhino": { chassis: "chassis_mercedes_g63", hex: "#334155", bio: "Armored Rhino", traits: ["armored", "heavy"] },
      "demo-tesla": { chassis: "chassis_tesla_cybertruck", hex: "#CBD5E1", bio: "Great White Shark", traits: ["aquatic", "high_speed", "predator"] },
      "demo-shark": { chassis: "chassis_tesla_cybertruck", hex: "#CBD5E1", bio: "Great White Shark", traits: ["aquatic", "high_speed", "predator"] },
    };

    const preset = brandPresetMap[buildId];
    if (preset) {
      setCreatureName(preset.bio);
      setTraits(preset.traits);
      setConfig({
        ...DEFAULT_CONFIG,
        chassis_id: preset.chassis,
        paint: { ...DEFAULT_CONFIG.paint, primary_hex: preset.hex },
      });
    }
  }, [buildId]);

  useEffect(() => {
    return subscribeGodotMessages((msg) => {
      if (msg.type === "GODOT_READY") {
        setGodotReady(true);
        sendToGodot(iframeRef.current, { type: "LOAD_BUILD", payload: { vehicle_config: config } });
      } else if (msg.type === "SAFETY_TELEMETRY") {
        setRemoteTelemetry(msg.payload);
      }
    });
  }, [config]);

  useEffect(() => {
    if (mode !== "detach" && mode !== "bespoke") {
      sendToGodot(iframeRef.current, {
        type: "SET_MODE",
        payload: { mode, params: { bay_width: bayWidth, door_angle: doorAngle } },
      });
    }
  }, [mode, bayWidth, doorAngle]);

  const activeSkeleton: VehicleSkeleton24 | null = useMemo(() => {
    if (skeletonCatalog[config.chassis_id]) return skeletonCatalog[config.chassis_id];
    if (config.chassis_id === "chassis_armored_suv") return skeletonCatalog["chassis_mercedes_g63"] ?? null;
    if (config.chassis_id === "chassis_aero_coupe") return skeletonCatalog["chassis_tesla_cybertruck"] ?? null;
    if (config.chassis_id === "chassis_cyber_flyer") return skeletonCatalog["chassis_ferrari_sf90"] ?? null;
    return skeletonCatalog["chassis_porsche_911"] ?? null;
  }, [skeletonCatalog, config.chassis_id]);

  const { aero, price } = useMemo(() => computeAeroAndPrice(config), [config]);

  const localTelemetry: SafetyTelemetry = useMemo(() => {
    const vehicleWidth = activeSkeleton?.metrics.body_width_m ?? 1.92;
    const doorLen = activeSkeleton?.metrics.door_length_m ?? 1.05;
    const sideClearance = Math.max(0, (bayWidth - vehicleWidth) * 0.5);
    const doorProtrusion = doorLen * Math.sin((doorAngle * Math.PI) / 180);
    const gapCm = Math.max(0, Number(((sideClearance - doorProtrusion) * 100).toFixed(1)));
    const maxSafeAngle = Math.floor((Math.asin(Math.min(1, sideClearance / doorLen)) * 180) / Math.PI);
    return {
      left_gap_cm: gapCm,
      is_colliding: sideClearance - doorProtrusion <= 0,
      max_safe_angle: maxSafeAngle,
      bay_width_m: bayWidth,
    };
  }, [bayWidth, doorAngle, activeSkeleton]);

  const safety = remoteTelemetry && useGodotIframe ? remoteTelemetry : localTelemetry;
  const activePartCount = availablePartIds.length || detachableParts.length || 47;
  const selectedPartMeta = detachableParts.find((p) => p.id === selectedPartId) ?? null;
  const selectedOverride = selectedPartId ? partOverrides[selectedPartId] ?? {} : {};
  const zoneParts = detachableParts.filter(
    (p) => p.zone === activeZone && (availablePartIds.length === 0 || availablePartIds.includes(p.id))
  );

  const handleSelectPartFrom3D = (partId: string) => {
    setSelectedPartId(partId);
    const meta = detachableParts.find((p) => p.id === partId);
    if (meta) setActiveZone(meta.zone);
    setMode("detach");
  };

  const patchPartOverride = (partId: string, patch: Partial<PartOverride>) => {
    setPartOverrides((prev) => ({
      ...prev,
      [partId]: { ...prev[partId], ...patch },
    }));
  };

  const handleAiRedesignPart = async (customPrompt?: string) => {
    const promptText = (customPrompt ?? redesignPrompt).trim();
    if (!selectedPartId) return;
    if (!promptText) {
      setRedesignMsg("请先输入修改需求（例如：碳纤维散热开孔 / 红色发光灯条 / 加宽龙鳞装甲），或点击下方快捷二次加工指令。");
      return;
    }

    const prev = partOverrides[selectedPartId] ?? {};
    const prevHistory = prev.history ?? [];
    setRedesignLoading(true);
    setRedesignMsg(null);
    try {
      const res = await redesignPartApi(config.chassis_id, selectedPartId, promptText, creatureName, prev);
      patchPartOverride(selectedPartId, {
        color: res.suggested_hex,
        material: res.suggested_material,
        pattern: res.suggested_pattern,
        scale: res.scale_xyz,
        addons: res.addons,
        detached: false,
        aiNote: res.design_summary,
        history: [...prevHistory, `v${res.iteration}: ${promptText}`],
      });
      setRedesignMsg(`${res.design_summary} (Job ${res.ai_job_id})`);
      setRedesignPrompt("");
    } catch {
      // Full local iterative secondary-processing engine (works even when FastAPI is offline)
      const lower = promptText.toLowerCase();
      let mat: PartMaterialPreset = prev.material ?? "paint";
      let hex = prev.color ?? config.paint.primary_hex;
      let pattern = prev.pattern ?? "none";
      const [psx, psy, psz] = prev.scale ?? [1, 1, 1];
      let sx = psx, sy = psy, sz = psz;
      const addons = [...(prev.addons ?? [])];

      if (lower.includes("carbon") || lower.includes("碳")) {
        mat = "carbon";
        pattern = "carbon_weave";
        if (!prev.color) hex = "#1E293B";
      } else if (lower.includes("neon") || lower.includes("glow") || lower.includes("发光") || lower.includes("灯条")) {
        mat = "emissive";
        if (!addons.includes("neon_strip")) addons.push("neon_strip");
      } else if (lower.includes("chrome") || lower.includes("镀铬") || lower.includes("钛")) {
        mat = "chrome";
      } else if (lower.includes("matte") || lower.includes("哑光") || lower.includes("磨砂")) {
        mat = "matte";
      }

      if (lower.includes("白") || lower.includes("white")) hex = "#F8FAFC";
      else if (lower.includes("黑") || lower.includes("black")) hex = "#111827";
      else if (lower.includes("红") || lower.includes("red")) hex = "#DC2626";
      else if (lower.includes("蓝") || lower.includes("blue")) hex = "#0EA5E9";
      else if (lower.includes("青") || lower.includes("cyan")) hex = "#22D3EE";
      else if (lower.includes("绿") || lower.includes("green")) hex = "#10B981";
      else if (lower.includes("紫") || lower.includes("purple")) hex = "#A855F7";
      else if (lower.includes("金") || lower.includes("gold")) hex = "#D4AF37";
      else if (lower.includes("橙") || lower.includes("orange")) hex = "#F97316";

      if (lower.includes("龙鳞") || lower.includes("鳞") || lower.includes("scale")) pattern = "dragon_scales";
      else if (lower.includes("蜂窝") || lower.includes("网格") || lower.includes("hex")) pattern = "hex_mesh";
      else if (lower.includes("拉花") || lower.includes("条纹") || lower.includes("stripe")) pattern = "racing_stripes";

      if ((lower.includes("散热") || lower.includes("开孔") || lower.includes("vent")) && !addons.includes("vents")) addons.push("vents");
      if ((lower.includes("鳍") || lower.includes("导流") || lower.includes("fin")) && !addons.includes("aero_fins")) addons.push("aero_fins");
      if ((lower.includes("装甲") || lower.includes("护甲") || lower.includes("armor")) && !addons.includes("armor_ribs")) addons.push("armor_ribs");

      if (lower.includes("加宽") || lower.includes("宽体") || lower.includes("wide")) sx = Math.min(1.45, Number((sx * 1.15).toFixed(2)));
      if (lower.includes("加高") || lower.includes("立体") || lower.includes("隆起") || lower.includes("tall")) sy = Math.min(1.6, Number((sy * 1.22).toFixed(2)));
      if (lower.includes("加长") || lower.includes("夸张") || lower.includes("long")) sz = Math.min(1.4, Number((sz * 1.15).toFixed(2)));

      const iter = prevHistory.length + 1;
      patchPartOverride(selectedPartId, {
        color: hex,
        material: mat,
        pattern,
        scale: [sx, sy, sz],
        addons,
        detached: false,
        history: [...prevHistory, `v${iter}: ${promptText}`],
      });
      setRedesignMsg(
        `v${iter} 已完成二次加工 ${selectedPartMeta?.label_zh || selectedPartId}：${mat} / ${hex} / 纹理:${pattern}${addons.length ? ` / 3D结构:[${addons.join(",")}]` : ""}`
      );
      setRedesignPrompt("");
    } finally {
      setRedesignLoading(false);
    }
  };

  const selectBrandCar = (brandId: string, defaultHex: string, bioMatch: string) => {
    const next: VehicleConfig = {
      ...config,
      chassis_id: brandId,
      paint: { ...config.paint, primary_hex: defaultHex },
    };
    setConfig(next);
    setCreatureName(bioMatch);
    setPartOverrides({});
    sendToGodot(iframeRef.current, { type: "LOAD_BUILD", payload: { vehicle_config: next } });
  };

  const updatePart = (slot: "chassis" | "wheel" | "spoiler" | "headlight" | "bodykit", partId: string) => {
    const next: VehicleConfig =
      slot === "chassis"
        ? { ...config, chassis_id: partId }
        : { ...config, parts: { ...config.parts, [slot]: partId } };
    setConfig(next);
    sendToGodot(iframeRef.current, { type: "UPDATE_PART", payload: { slot, part_id: partId } });
  };

  const updatePaint = (hex: string) => {
    const next = { ...config, paint: { ...config.paint, primary_hex: hex } };
    setConfig(next);
    sendToGodot(iframeRef.current, { type: "UPDATE_PART", payload: { slot: "paint_primary", part_id: hex } });
  };

  const handleRate = async (stars: number) => {
    setRating(stars);
    try {
      const updated = await rateBuildApi(
        buildId,
        traits,
        [config.chassis_id, config.parts.wheel, config.parts.spoiler, config.parts.headlight, config.parts.bodykit],
        stars
      );
      setRatingMsg(`Rated ${stars}★ — Updated ${updated.length} unlocked AI weights in HITL matrix.`);
    } catch {
      setRatingMsg(`Rated ${stars}★ (Demo mode — start FastAPI on :8000 to persist weight updates).`);
    }
  };

  const handleSubmitOrder = async () => {
    try {
      const order = await createOrderApi(buildId, price);
      setOrderMsg(`Order ${order.order_no} submitted! Pending Staff quote in /staff/dashboard.`);
    } catch {
      setOrderMsg(`Order queued locally ($${price.toLocaleString()}). Start FastAPI to sync with Staff Dashboard.`);
    }
  };

  return (
    <div className="space-y-5">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="text-xs font-medium uppercase tracking-wider text-gold-400">
            Bio-Origin: {creatureName} • {activePartCount} Detachable Parts • Build {buildId}
          </span>
          <h1 className="text-2xl font-bold text-white">3D BioMorph Garage & Part Studio</h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: "bespoke", label: "Bespoke 高定", icon: Sparkles },
              { id: "detach", label: `${activePartCount}件拆装 & 单件弹出`, icon: Layers },
              { id: "wind_tunnel", label: "Wind Tunnel", icon: Wind },
              { id: "door_safety", label: "Door Safety", icon: ShieldAlert },
              { id: "drive", label: "Drive Sim", icon: Car },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setMode(id);
                if (id === "drive") {
                  setViewLayer("exterior");
                  setExplodeAmount(0);
                  setIsolateSelected(false);
                }
              }}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                mode === id
                  ? "bg-gold-500 text-carbon-950"
                  : "border border-slate-800 bg-carbon-900 text-slate-300 hover:border-slate-600"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* 5-Brand Instant Switcher */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-1 text-xs font-semibold uppercase tracking-wider text-slate-400">5 Brand Models:</span>
        {BRAND_CAR_MODELS.map((brand) => {
          const active = config.chassis_id === brand.id;
          return (
            <button
              key={brand.id}
              type="button"
              onClick={() => selectBrandCar(brand.id, brand.default_hex, brand.bio_match)}
              className={`flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                active
                  ? "bg-gold-500/20 text-gold-400 ring-1 ring-gold-500"
                  : "border border-slate-800 bg-carbon-900 text-slate-300 hover:border-slate-600"
              }`}
            >
              <span
                className="h-2.5 w-2.5 rounded-full border border-white/30"
                style={{ backgroundColor: brand.default_hex }}
              />
              {brand.brand} {brand.model}
            </button>
          );
        })}
      </div>

      {/* Main Grid: Viewport + Controls */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left/Center 3D Viewport */}
        <div className="space-y-4 lg:col-span-8">
          <div className="glass-panel relative overflow-hidden rounded-2xl">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-4 py-2.5 text-xs">
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-emerald-400" />
                <span className="text-slate-300">
                  {useGodotIframe
                    ? godotReady
                      ? "Godot 4 WebGL2 Engine Connected"
                      : "Loading /godot/index.html"
                    : `${activePartCount}-Part Detachable WebGL 3D Engine`}
                </span>
              </div>
              <div className="flex items-center gap-2">
                {!useGodotIframe && (
                  <button
                    type="button"
                    onClick={() => setShowSkeleton((v) => !v)}
                    className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                      showSkeleton
                        ? "bg-cyan-500/20 text-cyan-300 ring-1 ring-cyan-500/50"
                        : "border border-slate-700 bg-slate-800 text-slate-300"
                    }`}
                  >
                    <Crosshair className="h-3.5 w-3.5" />
                    24-Pt Skeleton
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setUseGodotIframe((v) => !v)}
                  className="rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-gold-500"
                >
                  {useGodotIframe ? "WebGL 3D Viewer" : "Godot 4 iframe"}
                </button>
              </div>
            </div>

            {/* 4-Layer Visual Switcher (Exterior / Interior Cutaway / BIW Chassis / Indexed+RBF Shader) */}
            {!useGodotIframe && (
              <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-800/80 bg-carbon-900/70 px-4 py-2 text-[11px]">
                <span className="mr-1 font-semibold text-slate-400">展示层级:</span>
                {(
                  [
                    { id: "exterior", label: "1. 完整外观 (Exterior Showroom)" },
                    { id: "interior", label: "2. 透视内饰 (Interior Cutaway)" },
                    { id: "biw_chassis", label: "3. 金属骨架 (BIW Frame)" },
                    { id: "indexed_shader", label: "4. 零贴图锚点 Shader (Indexed+RBF)" },
                  ] as const
                ).map((layer) => (
                  <button
                    key={layer.id}
                    type="button"
                    onClick={() => setViewLayer(layer.id)}
                    className={`rounded-md px-2.5 py-1 font-semibold transition ${
                      viewLayer === layer.id
                        ? "bg-gold-500 text-carbon-950"
                        : "bg-slate-800/90 text-slate-300 hover:bg-slate-700"
                    }`}
                  >
                    {layer.label}
                  </button>
                ))}
              </div>
            )}

            {useGodotIframe ? (
              <iframe
                ref={iframeRef}
                src="/godot/index.html"
                title="BioMorph Godot 4 3D Garage"
                className="h-[460px] w-full bg-black"
                allow="fullscreen"
              />
            ) : (
              <Vehicle3DViewer
                config={config}
                bespoke={bespoke}
                mode={mode}
                viewLayer={viewLayer}
                bayWidth={bayWidth}
                doorAngle={doorAngle}
                isColliding={safety.is_colliding}
                showSkeleton={showSkeleton}
                skeleton={activeSkeleton}
                detachableParts={detachableParts}
                explodeAmount={explodeAmount}
                selectedPartId={selectedPartId}
                popSelectedPart={mode === "detach" && popSelectedPart}
                isolateSelected={isolateSelected}
                partOverrides={partOverrides}
                onSelectPart={handleSelectPartFrom3D}
                onAvailablePartsLoaded={setAvailablePartIds}
              />
            )}
          </div>

          {/* Exploded View & Isolation Controls Bar */}
          {!useGodotIframe && (
            <div className="glass-panel flex flex-wrap items-center justify-between gap-4 rounded-xl px-4 py-3 text-xs">
              <div className="flex flex-1 items-center gap-3">
                <span className="whitespace-nowrap font-semibold text-gold-400">Exploded View (拆卸爆炸图)</span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.02}
                  value={explodeAmount}
                  onChange={(e) => setExplodeAmount(parseFloat(e.target.value))}
                  className="w-full max-w-xs accent-gold-500"
                />
                <span className="w-10 font-mono text-slate-300">{Math.round(explodeAmount * 100)}%</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setPopSelectedPart((v) => !v);
                    if (mode !== "detach") setMode("detach");
                  }}
                  className={`rounded-lg px-3 py-1.5 font-semibold transition ${
                    popSelectedPart && mode === "detach"
                      ? "bg-cyan-500 text-carbon-950"
                      : "border border-slate-700 bg-slate-800 text-slate-300"
                  }`}
                >
                  {popSelectedPart && mode === "detach" ? "单件弹出: 开 (Pop Out)" : "单件弹出 (Pop Out)"}
                </button>
                <button
                  type="button"
                  onClick={() => setIsolateSelected((v) => !v)}
                  className={`rounded-lg px-3 py-1.5 font-semibold transition ${
                    isolateSelected
                      ? "bg-gold-500 text-carbon-950"
                      : "border border-slate-700 bg-slate-800 text-slate-300"
                  }`}
                >
                  {isolateSelected ? "Showing Isolated Part" : "Isolate Selected"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setExplodeAmount(0);
                    setIsolateSelected(false);
                    setPartOverrides({});
                    setBespoke(DEFAULT_BESPOKE_CONFIG);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-slate-300 hover:text-white"
                >
                  <RotateCcw className="h-3.5 w-3.5" /> Reset
                </button>
              </div>
            </div>
          )}

          {/* BioMorph-24 Metric Telemetry Bar */}
          {activeSkeleton && (
            <div className="glass-panel grid grid-cols-3 gap-2 rounded-xl px-4 py-3 text-xs sm:grid-cols-6">
              <div>
                <span className="text-[10px] uppercase text-slate-500">Wheelbase</span>
                <p className="font-mono font-bold text-cyan-300">{activeSkeleton.metrics.wheelbase_m}m</p>
              </div>
              <div>
                <span className="text-[10px] uppercase text-slate-500">Body Width</span>
                <p className="font-mono font-bold text-white">{activeSkeleton.metrics.body_width_m}m</p>
              </div>
              <div>
                <span className="text-[10px] uppercase text-slate-500">Mirror Span</span>
                <p className="font-mono font-bold text-purple-300">{activeSkeleton.metrics.mirror_width_m}m</p>
              </div>
              <div>
                <span className="text-[10px] uppercase text-slate-500">Roof Height</span>
                <p className="font-mono font-bold text-yellow-300">{activeSkeleton.metrics.roof_height_m}m</p>
              </div>
              <div>
                <span className="text-[10px] uppercase text-slate-500">Door Length</span>
                <p className="font-mono font-bold text-emerald-300">{activeSkeleton.metrics.door_length_m}m</p>
              </div>
              <div>
                <span className="text-[10px] uppercase text-slate-500">Aspect Ratio</span>
                <p className="font-mono font-bold text-gold-400">{activeSkeleton.metrics.aspect_ratio}</p>
              </div>
            </div>
          )}

          {mode === "door_safety" && (
            <div
              className={`flex items-center justify-between rounded-xl px-4 py-3 text-xs font-semibold ${
                safety.is_colliding
                  ? "bg-red-500/20 text-red-300 ring-1 ring-red-500/50"
                  : "bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/40"
              }`}
            >
              <span className="flex items-center gap-2">
                {safety.is_colliding ? <AlertTriangle className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" />}
                {safety.is_colliding
                  ? `COLLISION DETECTED! Max safe door angle is ${safety.max_safe_angle}°`
                  : `Safe Clearance: ${safety.left_gap_cm} cm (Max Safe Angle: ${safety.max_safe_angle}°)`}
              </span>
              <span className="font-mono">Bay: {bayWidth.toFixed(2)}m • Door: {doorAngle}°</span>
            </div>
          )}

          {/* Telemetry Strip */}
          <div className="grid grid-cols-3 gap-3">
            <div className="glass-panel rounded-xl p-4">
              <span className="flex items-center gap-1.5 text-xs text-slate-400">
                <Gauge className="h-3.5 w-3.5 text-cyan-400" /> Drag Coefficient
              </span>
              <p className="mt-1 text-xl font-bold text-white">{aero.drag_coefficient} Cd</p>
            </div>
            <div className="glass-panel rounded-xl p-4">
              <span className="flex items-center gap-1.5 text-xs text-slate-400">
                <Wind className="h-3.5 w-3.5 text-cyan-400" /> Downforce / Grade
              </span>
              <p className="mt-1 text-xl font-bold text-cyan-300">
                {aero.downforce_newtons} N <span className="text-sm text-gold-400">({aero.aero_grade})</span>
              </p>
            </div>
            <div className="glass-panel rounded-xl p-4">
              <span className="text-xs text-slate-400">Estimated Build Price</span>
              <p className="mt-1 text-xl font-bold text-gold-400">${price.toLocaleString()}</p>
            </div>
          </div>
        </div>

        {/* Right Panel: Rolls-Royce Bespoke Configurator / 31-Part Detach Studio / Door Safety */}
        <div className="space-y-4 lg:col-span-4">
          {mode === "bespoke" ? (
            <BespokePanel
              activeTab={bespokeTab}
              onTabChange={(tab) => {
                setBespokeTab(tab);
                if (tab === "interior_style" || tab === "interior_options") {
                  setViewLayer("interior");
                } else {
                  setViewLayer("exterior");
                }
              }}
              bespoke={bespoke}
              onChange={(patch) => setBespoke((prev) => ({ ...prev, ...patch }))}
              primaryPaintHex={config.paint.primary_hex}
              onPrimaryPaintChange={updatePaint}
              onOpenDetachStudio={() => setMode("detach")}
            />
          ) : mode === "detach" ? (
            <div className="glass-panel space-y-4 rounded-2xl p-5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-white">4大区域可拆卸配件 ({activePartCount} Parts)</h2>
                <span className="rounded bg-cyan-500/20 px-2 py-0.5 text-[10px] text-cyan-300">点击即单独弹出</span>
              </div>

              {/* 4 Zone Tabs */}
              <div className="grid grid-cols-2 gap-1.5">
                {(Object.keys(ZONE_LABELS) as PartZone[]).map((z) => (
                  <button
                    key={z}
                    type="button"
                    onClick={() => setActiveZone(z)}
                    className={`rounded-lg px-2 py-1.5 text-left text-[11px] font-semibold transition ${
                      activeZone === z
                        ? "bg-gold-500 text-carbon-950"
                        : "bg-carbon-900 text-slate-400 hover:text-white"
                    }`}
                  >
                    {ZONE_LABELS[z]}
                  </button>
                ))}
              </div>

              {/* Zone Parts List */}
              <div className="max-h-44 space-y-1 overflow-y-auto pr-1">
                {zoneParts.map((part) => {
                  const ov = partOverrides[part.id];
                  const isSel = selectedPartId === part.id;
                  return (
                    <button
                      key={part.id}
                      type="button"
                      onClick={() => setSelectedPartId(part.id)}
                      className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs transition ${
                        isSel
                          ? "bg-gold-500/20 text-gold-300 ring-1 ring-gold-500/60"
                          : "bg-carbon-900/70 text-slate-300 hover:bg-slate-800"
                      }`}
                    >
                      <span>
                        <strong>{part.label_zh}</strong>{" "}
                        <span className="text-[10px] text-slate-500">{part.label_en}</span>
                      </span>
                      <span className="flex items-center gap-1.5">
                        {ov?.detached && <span className="rounded bg-red-500/20 px-1.5 text-[10px] text-red-300">拆下</span>}
                        {ov?.material && !ov?.detached && (
                          <span className="rounded bg-cyan-500/20 px-1.5 text-[10px] text-cyan-300">{ov.material}</span>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Selected Part Individual Redesign Controls */}
              {selectedPartMeta && (
                <div className="space-y-3 border-t border-slate-800 pt-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-xs font-bold text-white">{selectedPartMeta.label_zh}</p>
                      <p className="text-[10px] text-slate-400">
                        {selectedPartMeta.label_en} • Anchor {selectedPartMeta.anchor_kp}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        patchPartOverride(selectedPartMeta.id, { detached: !selectedOverride.detached })
                      }
                      className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold ${
                        selectedOverride.detached
                          ? "bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40"
                          : "bg-red-500/20 text-red-300 ring-1 ring-red-500/40"
                      }`}
                    >
                      {selectedOverride.detached ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                      {selectedOverride.detached ? "装回配件" : "拆下配件"}
                    </button>
                  </div>

                  {/* Independent Color & Material */}
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-slate-400">单件独立配色</span>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={selectedOverride.color || config.paint.primary_hex}
                        onChange={(e) => patchPartOverride(selectedPartMeta.id, { color: e.target.value })}
                        className="h-7 w-10 cursor-pointer rounded border border-slate-700 bg-transparent"
                      />
                      <span className="font-mono text-[11px] text-slate-300">
                        {selectedOverride.color || config.paint.primary_hex}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {MATERIAL_PRESETS.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => patchPartOverride(selectedPartMeta.id, { material: m.id })}
                        className={`rounded-md px-2 py-1 text-[11px] font-medium transition ${
                          selectedOverride.material === m.id
                            ? "bg-cyan-500 text-carbon-950 font-semibold"
                            : "bg-slate-800 text-slate-300 hover:bg-slate-700"
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>

                  {/* AI Redesign Prompt for this single part (supports multi-turn secondary processing) */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="text-[11px] font-medium text-slate-400">
                        AI 单独重新设计 / 二次加工 (支持多轮叠加)
                      </label>
                      {selectedOverride.history && selectedOverride.history.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setPartOverrides((prev) => {
                              const copy = { ...prev };
                              delete copy[selectedPartMeta.id];
                              return copy;
                            });
                            setRedesignMsg(`已重置 ${selectedPartMeta.label_zh} 回到原始形态。`);
                          }}
                          className="text-[10px] text-rose-400 hover:underline"
                        >
                          重置此配件
                        </button>
                      )}
                    </div>
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={redesignPrompt}
                        onChange={(e) => setRedesignPrompt(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") handleAiRedesignPart();
                        }}
                        placeholder="输入需求如：加宽碳纤维散热开孔 / 加青色发光灯条..."
                        className="w-full rounded-lg border border-slate-700 bg-carbon-900 px-2.5 py-1.5 text-xs text-white focus:border-gold-500 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => handleAiRedesignPart()}
                        disabled={redesignLoading}
                        className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg bg-gold-500 px-3 py-1.5 text-xs font-semibold text-carbon-950 hover:bg-gold-400 disabled:opacity-50"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        {redesignLoading ? "..." : "重绘"}
                      </button>
                    </div>

                    {/* Quick 1-click Secondary Processing Chips */}
                    <div className="flex flex-wrap gap-1">
                      {[
                        "+ 散热开孔",
                        "+ 碳纤维龙鳞",
                        "+ 青色发光灯条",
                        "+ 导流鳍片",
                        "+ 机甲装甲",
                        "+ 宽体加宽",
                        "+ 立体加高",
                      ].map((chip) => (
                        <button
                          key={chip}
                          type="button"
                          onClick={() => handleAiRedesignPart(chip.replace("+ ", ""))}
                          className="rounded border border-slate-700/80 bg-carbon-900 px-2 py-0.5 text-[10px] text-slate-300 transition hover:border-gold-500 hover:text-gold-300"
                        >
                          {chip}
                        </button>
                      ))}
                    </div>

                    {redesignMsg && <p className="text-[11px] text-emerald-400">{redesignMsg}</p>}

                    {selectedOverride.history && selectedOverride.history.length > 0 && (
                      <div className="space-y-1 rounded-lg bg-carbon-950/80 p-2 text-[10px] text-slate-400">
                        <p className="font-semibold text-slate-300">二次加工迭代记录：</p>
                        {selectedOverride.history.map((item, idx) => (
                          <p key={idx} className="truncate text-cyan-300">
                            • {item}
                          </p>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          ) : mode === "door_safety" ? (
            <div className="glass-panel space-y-4 rounded-2xl p-5">
              <h2 className="text-sm font-bold text-white">Door Collision Simulator Controls</h2>
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-400">Parking Bay Width</span>
                  <span className="font-semibold text-white">{bayWidth.toFixed(2)} m</span>
                </div>
                <input
                  type="range"
                  min={2.1}
                  max={2.8}
                  step={0.05}
                  value={bayWidth}
                  onChange={(e) => setBayWidth(parseFloat(e.target.value))}
                  className="w-full accent-gold-500"
                />
              </div>
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-400">Door Swing Angle</span>
                  <span className="font-semibold text-white">{doorAngle}°</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={70}
                  step={1}
                  value={doorAngle}
                  onChange={(e) => setDoorAngle(parseInt(e.target.value, 10))}
                  className="w-full accent-gold-500"
                />
              </div>
            </div>
          ) : mode === "drive" ? (
            <div className="glass-panel space-y-4 rounded-2xl p-5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-white">标准汽车试车跑道 (Drive Sim)</h2>
                <span className="rounded bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                  Live Track
                </span>
              </div>
              <p className="text-xs text-slate-400">
                标准环形试车场：双直道 + 弯道 FIA 红白路肩、起终点龙门架、观赛看台、防撞护栏、刹车距离牌与赛道照明灯。
              </p>

              <div className="grid grid-cols-2 gap-2 rounded-xl bg-carbon-950/80 p-3 text-[11px]">
                <div>
                  <span className="text-slate-500">加速 / 刹车倒车</span>
                  <p className="font-mono font-semibold text-gold-400">W / S 或 ↑ / ↓</p>
                </div>
                <div>
                  <span className="text-slate-500">左右转向</span>
                  <p className="font-mono font-semibold text-gold-400">A / D 或 ← / →</p>
                </div>
                <div>
                  <span className="text-slate-500">手刹急停</span>
                  <p className="font-mono font-semibold text-cyan-300">Space</p>
                </div>
                <div>
                  <span className="text-slate-500">切换视角 / 复位</span>
                  <p className="font-mono font-semibold text-cyan-300">C / R</p>
                </div>
              </div>

              <div className="space-y-2 border-t border-slate-800 pt-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-slate-400">试车实时改漆</span>
                  <input
                    type="color"
                    value={config.paint.primary_hex}
                    onChange={(e) => updatePaint(e.target.value)}
                    className="h-7 w-10 cursor-pointer rounded border border-slate-700 bg-transparent"
                  />
                </div>
                <div className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-400">悬架高度 (Ride Height)</span>
                    <span className="font-mono text-slate-200">{config.suspension_offset.toFixed(2)} m</span>
                  </div>
                  <input
                    type="range"
                    min={-0.06}
                    max={0.06}
                    step={0.01}
                    value={config.suspension_offset}
                    onChange={(e) => setConfig({ ...config, suspension_offset: parseFloat(e.target.value) })}
                    className="w-full accent-gold-500"
                  />
                </div>
              </div>
            </div>
          ) : (
            <div className="glass-panel space-y-4 rounded-2xl p-5">
              <h2 className="text-sm font-bold text-white">Whole-Car Parts & Paint</h2>

              <div className="flex items-center justify-between">
                <span className="text-xs text-slate-400">Primary Bio-Paint</span>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={config.paint.primary_hex}
                    onChange={(e) => updatePaint(e.target.value)}
                    className="h-7 w-10 cursor-pointer rounded border border-slate-700 bg-transparent"
                  />
                  <span className="font-mono text-xs text-slate-300">{config.paint.primary_hex}</span>
                </div>
              </div>

              {(["chassis", "wheel", "spoiler", "headlight", "bodykit"] as const).map((slot) => {
                const options = PART_CATALOG.filter((p) => p.part_type === slot);
                const currentVal = slot === "chassis" ? config.chassis_id : config.parts[slot];
                return (
                  <div key={slot} className="space-y-1">
                    <label className="text-xs capitalize text-slate-400">{slot}</label>
                    <select
                      value={currentVal}
                      onChange={(e) => updatePart(slot, e.target.value)}
                      className="w-full rounded-lg border border-slate-700 bg-carbon-900 px-3 py-2 text-xs text-white focus:border-gold-500 focus:outline-none"
                    >
                      {options.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.name} (${opt.price.toLocaleString()})
                        </option>
                      ))}
                    </select>
                  </div>
                );
              })}

              <div className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-400">Suspension Height</span>
                  <span className="font-mono text-slate-200">{config.suspension_offset.toFixed(2)} m</span>
                </div>
                <input
                  type="range"
                  min={-0.06}
                  max={0.06}
                  step={0.01}
                  value={config.suspension_offset}
                  onChange={(e) => setConfig({ ...config, suspension_offset: parseFloat(e.target.value) })}
                  className="w-full accent-gold-500"
                />
              </div>
            </div>
          )}

          {/* HITL AI Rating */}
          <div className="glass-panel space-y-3 rounded-2xl p-5">
            <h3 className="text-sm font-bold text-white">Rate AI Recommendation (HITL)</h3>
            <p className="text-xs text-slate-400">Your 1–5★ score updates unlocked trait weights in real time.</p>
            <div className="flex gap-1.5">
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  onClick={() => handleRate(star)}
                  className={`rounded-lg p-2 transition ${
                    rating >= star ? "bg-gold-500/20 text-gold-400" : "bg-slate-800 text-slate-500 hover:text-slate-300"
                  }`}
                >
                  <Star className="h-4 w-4 fill-current" />
                </button>
              ))}
            </div>
            {ratingMsg && <p className="text-xs text-emerald-400">{ratingMsg}</p>}
          </div>

          {/* Order CTA */}
          <div className="glass-panel space-y-2 rounded-2xl p-5">
            <button
              type="button"
              onClick={handleSubmitOrder}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-gold-500 py-3 text-sm font-semibold text-carbon-950 transition hover:bg-gold-400"
            >
              <ShoppingBag className="h-4 w-4" />
              Request Custom Quote (Est. ${price.toLocaleString()})
            </button>
            <p className="text-center text-[11px] text-slate-500">
              * 模拟改装预估价（用于测试 Staff 报价流程，非真实扣款）
            </p>
            {orderMsg && <p className="text-xs text-cyan-300">{orderMsg}</p>}
          </div>
        </div>
      </div>
    </div>
  );
}
