"use client";

import { use, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Car,
  CheckCircle2,
  Gauge,
  ShieldAlert,
  ShoppingBag,
  Star,
  Wind,
  Wrench,
} from "lucide-react";
import {
  computeAeroAndPrice,
  createOrderApi,
  PART_CATALOG,
  rateBuildApi,
  type AnalyzeCreatureResponse,
} from "@/lib/api";
import {
  sendToGodot,
  subscribeGodotMessages,
  type GodotMode,
  type SafetyTelemetry,
  type VehicleConfig,
} from "@/lib/godot-bridge";

const DEFAULT_CONFIG: VehicleConfig = {
  chassis_id: "chassis_fighter_jet",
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
    metallic: 0.82,
    roughness: 0.25,
    wrap_texture_url: null,
  },
  suspension_offset: -0.02,
};

const VEHICLE_WIDTH_M = 1.92;
const DOOR_LENGTH_M = 1.05;

export default function GaragePage({ params }: { params: Promise<{ buildId: string }> }) {
  const { buildId } = use(params);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  const [config, setConfig] = useState<VehicleConfig>(DEFAULT_CONFIG);
  const [traits, setTraits] = useState<string[]>(["winged", "high_speed", "predator"]);
  const [creatureName, setCreatureName] = useState<string>("Golden Eagle");
  const [mode, setMode] = useState<GodotMode>("garage");
  const [useGodotIframe, setUseGodotIframe] = useState(false);
  const [godotReady, setGodotReady] = useState(false);

  // Door safety simulation controls
  const [bayWidth, setBayWidth] = useState<number>(2.4);
  const [doorAngle, setDoorAngle] = useState<number>(35);
  const [remoteTelemetry, setRemoteTelemetry] = useState<SafetyTelemetry | null>(null);

  // Rating & Order status
  const [rating, setRating] = useState<number>(0);
  const [ratingMsg, setRatingMsg] = useState<string | null>(null);
  const [orderMsg, setOrderMsg] = useState<string | null>(null);

  // Load handoff data from /create or preset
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
    if (buildId === "demo-shark") {
      setCreatureName("Great White Shark");
      setTraits(["aquatic", "high_speed", "predator"]);
      setConfig({
        ...DEFAULT_CONFIG,
        chassis_id: "chassis_aero_coupe",
        parts: { ...DEFAULT_CONFIG.parts, wheel: "wheel_blade_02", spoiler: "spoiler_fin_dorsal" },
        paint: { ...DEFAULT_CONFIG.paint, primary_hex: "#38BDF8" },
      });
    } else if (buildId === "demo-rhino") {
      setCreatureName("Armored Rhino");
      setTraits(["armored", "heavy"]);
      setConfig({
        ...DEFAULT_CONFIG,
        chassis_id: "chassis_armored_suv",
        parts: { ...DEFAULT_CONFIG.parts, wheel: "wheel_offroad_01", bodykit: "kit_heavy_plates_01" },
        paint: { ...DEFAULT_CONFIG.paint, primary_hex: "#94A3B8" },
        suspension_offset: 0.03,
      });
    } else if (buildId === "demo-dragon") {
      setCreatureName("Crimson Dragon");
      setTraits(["mythical", "winged", "predator"]);
      setConfig({
        ...DEFAULT_CONFIG,
        chassis_id: "chassis_cyber_flyer",
        parts: { ...DEFAULT_CONFIG.parts, headlight: "light_plasma_fang" },
        paint: { ...DEFAULT_CONFIG.paint, primary_hex: "#F43F5E" },
      });
    }
  }, [buildId]);

  // Subscribe to Godot WebBridge messages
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

  // Sync mode & door params to Godot iframe whenever changed
  useEffect(() => {
    sendToGodot(iframeRef.current, {
      type: "SET_MODE",
      payload: { mode, params: { bay_width: bayWidth, door_angle: doorAngle } },
    });
  }, [mode, bayWidth, doorAngle]);

  const { aero, price } = useMemo(() => computeAeroAndPrice(config), [config]);

  // Mirror Godot's exact door-clearance math for instant HUD telemetry
  const localTelemetry: SafetyTelemetry = useMemo(() => {
    const sideClearance = Math.max(0, (bayWidth - VEHICLE_WIDTH_M) * 0.5);
    const doorProtrusion = DOOR_LENGTH_M * Math.sin((doorAngle * Math.PI) / 180);
    const gapCm = Math.max(0, Number(((sideClearance - doorProtrusion) * 100).toFixed(1)));
    const maxSafeAngle = Math.floor((Math.asin(Math.min(1, sideClearance / DOOR_LENGTH_M)) * 180) / Math.PI);
    return {
      left_gap_cm: gapCm,
      is_colliding: sideClearance - doorProtrusion <= 0,
      max_safe_angle: maxSafeAngle,
      bay_width_m: bayWidth,
    };
  }, [bayWidth, doorAngle]);

  const safety = remoteTelemetry && useGodotIframe ? remoteTelemetry : localTelemetry;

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

      {/* Main Grid: Viewport + Controls */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left/Center 3D Viewport */}
        <div className="space-y-4 lg:col-span-8">
          <div className="glass-panel relative overflow-hidden rounded-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 px-4 py-2.5 text-xs">
              <div className="flex items-center gap-2">
                <span
                  className={`h-2 w-2 rounded-full ${
                    useGodotIframe && godotReady ? "bg-emerald-400" : "bg-amber-400"
                  }`}
                />
                <span className="text-slate-300">
                  {useGodotIframe
                    ? godotReady
                      ? "Godot 4 WebGL2 Engine Connected"
                      : "Loading /godot/index.html (Export Godot Web preset first)"
                    : "Interactive HUD Simulator (Switch to Godot iframe once exported)"}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setUseGodotIframe((v) => !v)}
                className="rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-gold-500"
              >
                {useGodotIframe ? "Switch to HUD Simulator" : "Mount Godot 4 Web iframe"}
              </button>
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
              <div className="relative flex h-[440px] flex-col items-center justify-center bg-gradient-to-b from-carbon-900 via-carbon-950 to-black p-6">
                {/* Dynamic Mode Visualization */}
                {mode === "door_safety" ? (
                  <div className="flex w-full max-w-lg flex-col items-center space-y-5">
                    <div className="flex items-center gap-6">
                      {/* Left Parked Reference Car */}
                      <div className="flex h-44 w-20 items-center justify-center rounded-xl border border-slate-700 bg-slate-800/60 text-[10px] text-slate-400">
                        Parked Car L
                      </div>

                      {/* Target BioMorph Vehicle with swinging doors */}
                      <div className="relative flex h-48 w-24 items-center justify-center rounded-2xl border-2 shadow-xl transition"
                        style={{
                          borderColor: safety.is_colliding ? "#ef4444" : config.paint.primary_hex,
                          backgroundColor: `${config.paint.primary_hex}25`,
                        }}
                      >
                        {/* Left swinging door */}
                        <div
                          className="absolute -left-1 top-10 h-16 w-1.5 origin-top rounded bg-white transition-transform"
                          style={{
                            transform: `rotate(${doorAngle}deg)`,
                            backgroundColor: safety.is_colliding ? "#ef4444" : "#34d399",
                          }}
                        />
                        {/* Right swinging door */}
                        <div
                          className="absolute -right-1 top-10 h-16 w-1.5 origin-top rounded bg-white transition-transform"
                          style={{
                            transform: `rotate(-${doorAngle}deg)`,
                            backgroundColor: safety.is_colliding ? "#ef4444" : "#34d399",
                          }}
                        />
                        <span className="text-center text-[10px] font-bold text-white">
                          Your Build
                          <br />
                          {doorAngle}°
                        </span>
                      </div>

                      {/* Right Parked Reference Car */}
                      <div className="flex h-44 w-20 items-center justify-center rounded-xl border border-slate-700 bg-slate-800/60 text-[10px] text-slate-400">
                        Parked Car R
                      </div>
                    </div>

                    <div
                      className={`flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold ${
                        safety.is_colliding
                          ? "bg-red-500/20 text-red-300 ring-1 ring-red-500/50"
                          : "bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/40"
                      }`}
                    >
                      {safety.is_colliding ? (
                        <AlertTriangle className="h-4 w-4" />
                      ) : (
                        <CheckCircle2 className="h-4 w-4" />
                      )}
                      {safety.is_colliding
                        ? `COLLISION DETECTED! Max safe door angle is ${safety.max_safe_angle}°`
                        : `Clearance: ${safety.left_gap_cm} cm (Max Safe Angle: ${safety.max_safe_angle}°)`}
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col items-center space-y-4 text-center">
                    <div
                      className="relative flex h-40 w-72 items-center justify-center rounded-3xl border-2 shadow-2xl transition-all"
                      style={{
                        borderColor: config.paint.primary_hex,
                        background: `radial-gradient(circle at 30% 30%, ${config.paint.primary_hex}55, #0d1118 75%)`,
                        transform: `translateY(${-config.suspension_offset * 350}px)`,
                      }}
                    >
                      {mode === "wind_tunnel" && (
                        <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-3xl">
                          <div className="h-full w-full animate-pulse bg-gradient-to-r from-cyan-500/20 via-transparent to-red-500/20" />
                        </div>
                      )}
                      <div className="z-10">
                        <p className="text-xs uppercase tracking-widest text-slate-300">{mode.replace("_", " ")}</p>
                        <p className="mt-1 text-lg font-extrabold text-white">
                          {PART_CATALOG.find((p) => p.id === config.chassis_id)?.name}
                        </p>
                        <p className="mt-1 text-[11px] text-slate-300">
                          {PART_CATALOG.find((p) => p.id === config.parts.spoiler)?.name} •{" "}
                          {PART_CATALOG.find((p) => p.id === config.parts.wheel)?.name}
                        </p>
                      </div>
                    </div>
                    <p className="max-w-md text-xs text-slate-400">
                      {mode === "wind_tunnel"
                        ? `Simulated Airflow Active — Total Drag ${aero.drag_coefficient} Cd, Downforce ${aero.downforce_newtons} N (Grade ${aero.aero_grade}).`
                        : mode === "drive"
                          ? "Drive Sim Mode Ready — Export godot-garage/ Web preset to drive VehicleBody3D with WASD."
                          : "All part/paint changes broadcast live JSON via postMessage to Godot 4 WebBridge."}
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>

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
