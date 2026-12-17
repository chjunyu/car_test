"use client";

import { use, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Car,
  CheckCircle2,
  Crosshair,
  Gauge,
  ShieldAlert,
  ShoppingBag,
  Star,
  Wind,
  Wrench,
} from "lucide-react";
import {
  BRAND_CAR_MODELS,
  computeAeroAndPrice,
  createOrderApi,
  fetchAnchors24Catalog,
  PART_CATALOG,
  rateBuildApi,
  type AnalyzeCreatureResponse,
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
    primary_hex: "#D4AF37",
    secondary_hex: "#1C1C1C",
    metallic: 0.85,
    roughness: 0.22,
    wrap_texture_url: null,
  },
  suspension_offset: 0.0,
};

export default function GaragePage({ params }: { params: Promise<{ buildId: string }> }) {
  const { buildId } = use(params);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  const [config, setConfig] = useState<VehicleConfig>(DEFAULT_CONFIG);
  const [traits, setTraits] = useState<string[]>(["winged", "high_speed", "predator"]);
  const [creatureName, setCreatureName] = useState<string>("Golden Eagle");
  const [mode, setMode] = useState<GodotMode>("garage");
  const [useGodotIframe, setUseGodotIframe] = useState(false);
  const [godotReady, setGodotReady] = useState(false);
  const [showSkeleton, setShowSkeleton] = useState(true);
  const [skeletonCatalog, setSkeletonCatalog] = useState<Record<string, VehicleSkeleton24>>({});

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
    sendToGodot(iframeRef.current, {
      type: "SET_MODE",
      payload: { mode, params: { bay_width: bayWidth, door_angle: doorAngle } },
    });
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

  const selectBrandCar = (brandId: string, defaultHex: string, bioMatch: string) => {
    const next: VehicleConfig = {
      ...config,
      chassis_id: brandId,
      paint: { ...config.paint, primary_hex: defaultHex },
    };
    setConfig(next);
    setCreatureName(bioMatch);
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
            Bio-Origin: {creatureName} • Build {buildId}
          </span>
          <h1 className="text-2xl font-bold text-white">3D BioMorph Garage & Telemetry</h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: "garage", label: "Garage", icon: Wrench },
              { id: "wind_tunnel", label: "Wind Tunnel", icon: Wind },
              { id: "door_safety", label: "Door Safety", icon: ShieldAlert },
              { id: "drive", label: "Drive Sim", icon: Car },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setMode(id)}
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
                <span
                  className={`h-2 w-2 rounded-full ${
                    useGodotIframe ? (godotReady ? "bg-emerald-400" : "bg-amber-400") : "bg-emerald-400"
                  }`}
                />
                <span className="text-slate-300">
                  {useGodotIframe
                    ? godotReady
                      ? "Godot 4 WebGL2 Engine Connected"
                      : "Loading /godot/index.html"
                    : "Real-Time WebGL 3D .glb + BioMorph-24 Anchors"}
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
                    24-Pt Skeleton (ApolloCar3D)
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setUseGodotIframe((v) => !v)}
                  className="rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-gold-500"
                >
                  {useGodotIframe ? "WebGL .glb Viewer" : "Godot 4 iframe"}
                </button>
              </div>
            </div>

            {useGodotIframe ? (
              <iframe
                ref={iframeRef}
                src="/godot/index.html"
                title="BioMorph Godot 4 3D Garage"
                className="h-[440px] w-full bg-black"
                allow="fullscreen"
              />
            ) : (
              <Vehicle3DViewer
                config={config}
                mode={mode}
                bayWidth={bayWidth}
                doorAngle={doorAngle}
                isColliding={safety.is_colliding}
                showSkeleton={showSkeleton}
                skeleton={activeSkeleton}
              />
            )}
          </div>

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

        {/* Right Customization & HITL Panel */}
        <div className="space-y-4 lg:col-span-4">
          {mode === "door_safety" ? (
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
          ) : (
            <div className="glass-panel space-y-4 rounded-2xl p-5">
              <h2 className="text-sm font-bold text-white">Modular Parts & Paint</h2>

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
          <div className="glass-panel space-y-3 rounded-2xl p-5">
            <button
              type="button"
              onClick={handleSubmitOrder}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-gold-500 py-3 text-sm font-semibold text-carbon-950 transition hover:bg-gold-400"
            >
              <ShoppingBag className="h-4 w-4" />
              Request Custom Quote (${price.toLocaleString()})
            </button>
            {orderMsg && <p className="text-xs text-cyan-300">{orderMsg}</p>}
          </div>
        </div>
      </div>
    </div>
  );
}
