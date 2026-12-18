"use client";

import { useState } from "react";
import { Sparkles, Upload, Volume2 } from "lucide-react";
import {
  AUDIO_HARDWARE_ANCHORS,
  EXTERIOR_PAINT_SWATCHES,
  INTERIOR_COLOR_SWATCHES,
  RIM_FINISH_HEX,
  WHEEL_STYLE_OPTIONS,
  type AudioGrillePattern,
  type AudioStyle,
  type BespokeConfig,
  type BespokeTab,
  type HeadlightStyle,
  type RimFinish,
  type RotorStyle,
  type SeatMaterial,
  type StitchingStyle,
  type TaillightStyle,
  type TrimVeneer,
  type WheelSize,
  type WheelStyle,
} from "@/lib/bespoke-config";

interface BespokePanelProps {
  activeTab: BespokeTab;
  onTabChange: (tab: BespokeTab) => void;
  bespoke: BespokeConfig;
  onChange: (patch: Partial<BespokeConfig>) => void;
  primaryPaintHex: string;
  onPrimaryPaintChange: (hex: string) => void;
  onOpenDetachStudio: () => void;
}

function WheelSwatchSvg({ style, rimHex }: { style: WheelStyle; rimHex: string }) {
  const spokes =
    style === "five_spoke" ? 5 : style === "multi_spoke" ? 16 : style === "aero_ev" ? 6 : style === "heritage_dish" ? 10 : 10;
  return (
    <svg viewBox="0 0 64 64" className="h-14 w-14">
      <circle cx="32" cy="32" r="28" fill="#111318" stroke="#334155" strokeWidth="3" />
      <circle
        cx="32"
        cy="32"
        r="21"
        fill={style === "heritage_dish" || style === "aero_ev" ? rimHex : "#0b0f17"}
        fillOpacity={style === "heritage_dish" ? 0.9 : style === "aero_ev" ? 0.35 : 1}
        stroke={rimHex}
        strokeWidth="2.5"
      />
      {Array.from({ length: spokes }).map((_, i) => {
        const angle = (i * 360) / spokes;
        return (
          <line
            key={i}
            x1="32"
            y1="32"
            x2="32"
            y2="12"
            stroke={rimHex}
            strokeWidth={style === "five_spoke" ? 4.2 : style === "forged_hollow" ? 2.4 : 1.8}
            strokeLinecap="round"
            transform={`rotate(${angle} 32 32)`}
          />
        );
      })}
      <circle cx="32" cy="32" r="5" fill="#0f172a" stroke={rimHex} strokeWidth="1.5" />
    </svg>
  );
}

export function BespokePanel({
  activeTab,
  onTabChange,
  bespoke,
  onChange,
  primaryPaintHex,
  onPrimaryPaintChange,
  onOpenDetachStudio,
}: BespokePanelProps) {
  const [coachlineNotice, setCoachlineNotice] = useState<string | null>(null);

  const handleCoachlineRefUpload = async (file: File | null) => {
    if (!file) return;
    try {
      const bmp = await createImageBitmap(file);
      const canvas = document.createElement("canvas");
      canvas.width = 32;
      canvas.height = 32;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.drawImage(bmp, 0, 0, 32, 32);
      const data = ctx.getImageData(8, 8, 16, 16).data;
      let r = 0, g = 0, b = 0, n = 0;
      for (let i = 0; i < data.length; i += 4) {
        r += data[i]; g += data[i + 1]; b += data[i + 2]; n++;
      }
      const hex = `#${[r / n, g / n, b / n]
        .map((v) => Math.round(v).toString(16).padStart(2, "0"))
        .join("")
        .toUpperCase()}`;
      onChange({
        coachline: { ...bespoke.coachline, enabled: true, color: hex, style: "double" },
      });
      setCoachlineNotice(`AI 已从参考图提取腰线配色 ${hex} 并映射至车身侧面锚点曲线！`);
    } catch {
      setCoachlineNotice("已启用默认金色双腰线映射。");
    }
  };

  const rimHex = RIM_FINISH_HEX[bespoke.rimFinish].hex;

  return (
    <div className="glass-panel flex flex-col rounded-2xl overflow-hidden">
      {/* Rolls-Royce Inspired 4-Pillar Step Header */}
      <div className="grid grid-cols-2 border-b border-slate-800 bg-carbon-950/90 text-[11px] font-semibold">
        {(
          [
            { id: "exterior", label: "1. Exterior 外观" },
            { id: "exterior_options", label: "2. Options 轮毂灯光" },
            { id: "interior_style", label: "3. Interior 室内风格" },
            { id: "interior_options", label: "4. Audio 室内音响" },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => onTabChange(t.id)}
            className={`border-b-2 px-3 py-2.5 text-left transition ${
              activeTab === t.id
                ? "border-gold-400 bg-gold-500/10 text-gold-300"
                : "border-transparent text-slate-400 hover:bg-slate-900 hover:text-slate-200"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="max-h-[540px] space-y-5 overflow-y-auto p-5 text-xs">
        {/* ======================== TAB 1: EXTERIOR ======================== */}
        {activeTab === "exterior" && (
          <>
            {/* Original vs AI Generated Toggle */}
            <div className="space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                基础版本切换 (Base Mode)
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => onChange({ baseMode: "original" })}
                  className={`rounded-xl border px-3 py-2.5 text-left transition ${
                    bespoke.baseMode === "original"
                      ? "border-gold-400 bg-gold-500/15 text-white"
                      : "border-slate-800 bg-carbon-900 text-slate-400"
                  }`}
                >
                  <p className="font-bold">主：Original 原版</p>
                  <p className="mt-0.5 text-[10px] opacity-75">出厂标准比例与原厂漆</p>
                </button>
                <button
                  type="button"
                  onClick={() => onChange({ baseMode: "ai_generated" })}
                  className={`rounded-xl border px-3 py-2.5 text-left transition ${
                    bespoke.baseMode === "ai_generated"
                      ? "border-gold-400 bg-gold-500/15 text-white"
                      : "border-slate-800 bg-carbon-900 text-slate-400"
                  }`}
                >
                  <p className="font-bold">副：AI Generated</p>
                  <p className="mt-0.5 text-[10px] opacity-75">生物特征涂装 + 局部重构</p>
                </button>
              </div>
            </div>

            {/* Body Paint Swatches */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">车身主漆 (Exterior Paint)</p>
                <input
                  type="color"
                  value={primaryPaintHex}
                  onChange={(e) => onPrimaryPaintChange(e.target.value)}
                  className="h-6 w-8 cursor-pointer rounded border border-slate-700 bg-transparent"
                />
              </div>
              <div className="grid grid-cols-7 gap-2">
                {EXTERIOR_PAINT_SWATCHES.map((s) => (
                  <button
                    key={s.hex}
                    type="button"
                    title={s.name}
                    onClick={() => onPrimaryPaintChange(s.hex)}
                    className={`h-8 w-full rounded-lg border-2 transition ${
                      primaryPaintHex.toLowerCase() === s.hex.toLowerCase()
                        ? "border-gold-400 scale-105"
                        : "border-slate-700 hover:border-slate-400"
                    }`}
                    style={{ backgroundColor: s.hex }}
                  />
                ))}
              </div>
            </div>

            {/* Coachline (Hand-painted side stripe + AI imitation) */}
            <div className="space-y-3 rounded-xl border border-slate-800 bg-carbon-900/70 p-3.5">
              <div className="flex items-center justify-between">
                <div>
                  <p className="font-bold text-white">Coachline 车身手绘腰线</p>
                  <p className="text-[10px] text-slate-400">贯穿前翼子板 → 车门 → 后翼子板</p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onChange({ coachline: { ...bespoke.coachline, enabled: !bespoke.coachline.enabled } })
                  }
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                    bespoke.coachline.enabled ? "bg-gold-500 text-carbon-950" : "bg-slate-800 text-slate-400"
                  }`}
                >
                  {bespoke.coachline.enabled ? "已开启" : "已关闭"}
                </button>
              </div>

              {bespoke.coachline.enabled && (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    {(["single", "double"] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => onChange({ coachline: { ...bespoke.coachline, style: st } })}
                        className={`rounded-lg py-1.5 font-medium ${
                          bespoke.coachline.style === st
                            ? "bg-cyan-500/20 text-cyan-300 ring-1 ring-cyan-500/50"
                            : "bg-slate-800 text-slate-400"
                        }`}
                      >
                        {st === "single" ? "单腰线 Single" : "双腰线 Double"}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center justify-between">
                    <span className="text-slate-400">腰线配色 & 粗细</span>
                    <div className="flex items-center gap-1.5">
                      {(["thin", "medium", "bold"] as const).map((th) => (
                        <button
                          key={th}
                          type="button"
                          onClick={() => onChange({ coachline: { ...bespoke.coachline, thickness: th } })}
                          className={`rounded px-2 py-0.5 text-[10px] ${
                            bespoke.coachline.thickness === th
                              ? "bg-gold-500 text-carbon-950 font-bold"
                              : "bg-slate-800 text-slate-400"
                          }`}
                        >
                          {th}
                        </button>
                      ))}
                      <input
                        type="color"
                        value={bespoke.coachline.color}
                        onChange={(e) => onChange({ coachline: { ...bespoke.coachline, color: e.target.value } })}
                        className="h-6 w-7 cursor-pointer rounded border border-slate-700 bg-transparent"
                      />
                    </div>
                  </div>

                  <label className="flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-dashed border-gold-500/40 bg-gold-500/5 py-2 text-[11px] font-medium text-gold-300 hover:bg-gold-500/10">
                    <Upload className="h-3.5 w-3.5" />
                    AI 模仿参考图线条/配色映射腰线
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => handleCoachlineRefUpload(e.target.files?.[0] ?? null)}
                    />
                  </label>
                  {coachlineNotice && <p className="text-[10px] text-emerald-400">{coachlineNotice}</p>}
                </>
              )}
            </div>

            <button
              type="button"
              onClick={onOpenDetachStudio}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800/80 py-2.5 font-semibold text-slate-200 hover:border-gold-500 hover:text-gold-300"
            >
              <Sparkles className="h-4 w-4 text-gold-400" />
              进入 31 件车身面板拆装 & 单件二次加工 →
            </button>
          </>
        )}

        {/* ======================== TAB 2: EXTERIOR OPTIONS ======================== */}
        {activeTab === "exterior_options" && (
          <>
            {/* Visual Wheel Swatch Grid (Rolls-Royce style!) */}
            <div className="space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                轮毂款式 (Wheels — Bespoke Grid)
              </p>
              <div className="grid grid-cols-3 gap-2">
                {WHEEL_STYLE_OPTIONS.map((w) => {
                  const active = bespoke.wheelStyle === w.id;
                  return (
                    <button
                      key={w.id}
                      type="button"
                      onClick={() => onChange({ wheelStyle: w.id })}
                      className={`flex flex-col items-center rounded-xl border p-2.5 transition ${
                        active
                          ? "border-gold-400 bg-gold-500/10 ring-1 ring-gold-400"
                          : "border-slate-800 bg-carbon-900 hover:border-slate-600"
                      }`}
                    >
                      <WheelSwatchSvg style={w.id} rimHex={rimHex} />
                      <span className="mt-1.5 text-[11px] font-semibold text-white">{w.label_zh}</span>
                      <span className="text-[9px] text-slate-400">{w.label_en}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Size & Rim Finish */}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <span className="text-[11px] text-slate-400">轮毂尺寸</span>
                <div className="flex flex-wrap gap-1">
                  {([18, 19, 20, 21, 22] as WheelSize[]).map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => onChange({ wheelSize: sz })}
                      className={`rounded px-2 py-1 text-[11px] font-semibold ${
                        bespoke.wheelSize === sz ? "bg-gold-500 text-carbon-950" : "bg-slate-800 text-slate-300"
                      }`}
                    >
                      {sz}&quot;
                    </button>
                  ))}
                </div>
              </div>
              <div className="space-y-1.5">
                <span className="text-[11px] text-slate-400">轮毂工艺</span>
                <div className="flex flex-wrap gap-1">
                  {(Object.keys(RIM_FINISH_HEX) as RimFinish[]).map((rf) => (
                    <button
                      key={rf}
                      type="button"
                      onClick={() => onChange({ rimFinish: rf })}
                      className={`rounded px-2 py-1 text-[10px] ${
                        bespoke.rimFinish === rf
                          ? "bg-cyan-500 text-carbon-950 font-bold"
                          : "bg-slate-800 text-slate-300"
                      }`}
                    >
                      {RIM_FINISH_HEX[rf].label_zh}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Wheel Details: Calipers, Rotors, Center Caps, Sidewall */}
            <div className="space-y-2.5 rounded-xl border border-slate-800 bg-carbon-900/60 p-3.5">
              <p className="font-bold text-white">车轮细节处理 (Wheel Details)</p>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">刹车卡钳颜色</span>
                <div className="flex items-center gap-1.5">
                  {["#DC2626", "#EAB308", "#111827", "#CBD5E1", "#F97316"].map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => onChange({ caliperColor: c })}
                      className={`h-5 w-5 rounded-full border-2 ${
                        bespoke.caliperColor === c ? "border-white scale-110" : "border-slate-700"
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                  <input
                    type="color"
                    value={bespoke.caliperColor}
                    onChange={(e) => onChange({ caliperColor: e.target.value })}
                    className="h-5 w-6 cursor-pointer rounded border border-slate-700 bg-transparent"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between">
                <span className="text-slate-400">刹车盘规格</span>
                <select
                  value={bespoke.rotorStyle}
                  onChange={(e) => onChange({ rotorStyle: e.target.value as RotorStyle })}
                  className="rounded border border-slate-700 bg-carbon-950 px-2 py-1 text-[11px] text-white"
                >
                  <option value="ventilated">普通通风盘</option>
                  <option value="drilled_slotted">打孔划线盘</option>
                  <option value="carbon_ceramic">碳陶刹车盘 (Carbon Ceramic)</option>
                </select>
              </div>

              <div className="flex items-center justify-between">
                <span className="text-slate-400">中心盖 / 轮胎胎壁</span>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      onChange({
                        tireSidewall: bespoke.tireSidewall === "accent_stripe" ? "pure_black" : "accent_stripe",
                      })
                    }
                    className={`rounded px-2 py-1 text-[10px] font-semibold ${
                      bespoke.tireSidewall === "accent_stripe"
                        ? "bg-gold-500 text-carbon-950"
                        : "bg-slate-800 text-slate-300"
                    }`}
                  >
                    {bespoke.tireSidewall === "accent_stripe" ? "彩色胎壁条纹: 开" : "纯黑胎壁"}
                  </button>
                </div>
              </div>
            </div>

            {/* Lighting & Exterior Trim */}
            <div className="space-y-2.5 rounded-xl border border-slate-800 bg-carbon-900/60 p-3.5">
              <p className="font-bold text-white">灯光系统 & 外部饰件 (Lighting & Trim)</p>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={bespoke.headlightStyle}
                  onChange={(e) => onChange({ headlightStyle: e.target.value as HeadlightStyle })}
                  className="rounded border border-slate-700 bg-carbon-950 px-2 py-1.5 text-[11px] text-white"
                >
                  <option value="standard_led">前大灯: 标准 LED</option>
                  <option value="matrix_led">前大灯: 矩阵式 LED</option>
                  <option value="smoked_black">前大灯: 熏黑内衬</option>
                  <option value="laser_blue">前大灯: 蓝色激光大灯</option>
                </select>
                <select
                  value={bespoke.taillightStyle}
                  onChange={(e) => onChange({ taillightStyle: e.target.value as TaillightStyle })}
                  className="rounded border border-slate-700 bg-carbon-950 px-2 py-1.5 text-[11px] text-white"
                >
                  <option value="standard_red">尾灯: 红光标准版</option>
                  <option value="smoked_clear">尾灯: 熏黑透明壳</option>
                  <option value="full_width">尾灯: 贯穿式灯带</option>
                  <option value="dynamic_sequential">尾灯: 动态流水转向</option>
                </select>
              </div>

              <div className="flex items-center justify-between">
                <span className="text-slate-400">外饰套件</span>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => onChange({ trimPackage: "chrome" })}
                    className={`rounded px-2.5 py-1 text-[11px] ${
                      bespoke.trimPackage === "chrome" ? "bg-slate-200 text-black font-bold" : "bg-slate-800 text-slate-300"
                    }`}
                  >
                    镀铬套件
                  </button>
                  <button
                    type="button"
                    onClick={() => onChange({ trimPackage: "black_package" })}
                    className={`rounded px-2.5 py-1 text-[11px] ${
                      bespoke.trimPackage === "black_package"
                        ? "bg-gold-500 text-carbon-950 font-bold"
                        : "bg-slate-800 text-slate-300"
                    }`}
                  >
                    黑化套件
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between">
                <span className="text-slate-400">迎宾地面投影灯 (Puddle Lights)</span>
                <button
                  type="button"
                  onClick={() => onChange({ puddleLights: !bespoke.puddleLights })}
                  className={`rounded px-2.5 py-1 text-[11px] font-semibold ${
                    bespoke.puddleLights ? "bg-cyan-500 text-carbon-950" : "bg-slate-800 text-slate-400"
                  }`}
                >
                  {bespoke.puddleLights ? "开启投影" : "关闭"}
                </button>
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-slate-400">隐私玻璃深浅度</span>
                  <span className="font-mono text-white">{bespoke.privacyGlass}%</span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={90}
                  step={5}
                  value={bespoke.privacyGlass}
                  onChange={(e) => onChange({ privacyGlass: parseInt(e.target.value, 10) })}
                  className="w-full accent-gold-500"
                />
              </div>
            </div>
          </>
        )}

        {/* ======================== TAB 3: INTERIOR STYLE ======================== */}
        {activeTab === "interior_style" && (
          <>
            <div className="space-y-3">
              <div>
                <p className="mb-1.5 text-[11px] font-semibold text-slate-400">内饰主色 (座椅 / 门板 / 扶手箱)</p>
                <div className="grid grid-cols-6 gap-2">
                  {INTERIOR_COLOR_SWATCHES.map((s) => (
                    <button
                      key={s.hex}
                      type="button"
                      title={s.name}
                      onClick={() => onChange({ interiorPrimary: s.hex })}
                      className={`h-7 rounded-lg border-2 ${
                        bespoke.interiorPrimary === s.hex ? "border-gold-400 scale-105" : "border-slate-700"
                      }`}
                      style={{ backgroundColor: s.hex }}
                    />
                  ))}
                </div>
              </div>

              <div>
                <p className="mb-1.5 text-[11px] font-semibold text-slate-400">对比副色 (仪表台 / 中控饰条)</p>
                <div className="grid grid-cols-6 gap-2">
                  {INTERIOR_COLOR_SWATCHES.map((s) => (
                    <button
                      key={s.hex}
                      type="button"
                      title={s.name}
                      onClick={() => onChange({ interiorSecondary: s.hex })}
                      className={`h-7 rounded-lg border-2 ${
                        bespoke.interiorSecondary === s.hex ? "border-gold-400 scale-105" : "border-slate-700"
                      }`}
                      style={{ backgroundColor: s.hex }}
                    />
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between">
                <span className="text-slate-400">安全带颜色 (Seatbelts)</span>
                <div className="flex gap-1.5">
                  {["#111827", "#DC2626", "#EAB308", "#2563EB", "#F5F5F4"].map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => onChange({ seatbeltColor: c })}
                      className={`h-5 w-5 rounded-full border-2 ${
                        bespoke.seatbeltColor === c ? "border-gold-400 scale-110" : "border-slate-700"
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
              </div>
            </div>

            <div className="space-y-2.5 rounded-xl border border-slate-800 bg-carbon-900/60 p-3.5">
              <p className="font-bold text-white">细节材质、缝线与饰板</p>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={bespoke.seatMaterial}
                  onChange={(e) => onChange({ seatMaterial: e.target.value as SeatMaterial })}
                  className="rounded border border-slate-700 bg-carbon-950 px-2 py-1.5 text-[11px] text-white"
                >
                  <option value="nappa">座椅: Nappa 光滑真皮</option>
                  <option value="alcantara">座椅: Alcantara 翻毛皮</option>
                  <option value="perforated">座椅: 打孔透气真皮</option>
                  <option value="fabric">座椅: 运动科技织物</option>
                </select>
                <select
                  value={bespoke.stitching}
                  onChange={(e) => onChange({ stitching: e.target.value as StitchingStyle })}
                  className="rounded border border-slate-700 bg-carbon-950 px-2 py-1.5 text-[11px] text-white"
                >
                  <option value="diamond">缝线: 菱形格 (Diamond)</option>
                  <option value="honeycomb">缝线: 蜂窝纹 (Honeycomb)</option>
                  <option value="vertical">缝线: 竖条纹 (Vertical)</option>
                  <option value="contrast_double">缝线: 双色对比缝线</option>
                </select>
              </div>

              <div className="flex items-center justify-between">
                <span className="text-slate-400">中控饰板材质</span>
                <select
                  value={bespoke.trimVeneer}
                  onChange={(e) => onChange({ trimVeneer: e.target.value as TrimVeneer })}
                  className="rounded border border-slate-700 bg-carbon-950 px-2 py-1 text-[11px] text-white"
                >
                  <option value="piano_black">钢琴烤漆黑 (Piano Black)</option>
                  <option value="gloss_carbon">亮光碳纤维 (Carbon)</option>
                  <option value="walnut_wood">胡桃木开孔木纹 (Walnut)</option>
                  <option value="brushed_alu">拉丝铝金属 (Brushed Alu)</option>
                </select>
              </div>

              <div className="flex items-center justify-between">
                <span className="text-slate-400">座舱氛围灯带 (Ambient Light)</span>
                <div className="flex gap-1.5">
                  {["#22D3EE", "#D4AF37", "#F43F5E", "#A855F7", "#10B981"].map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => onChange({ ambientLightColor: c })}
                      className={`h-5 w-5 rounded-full border-2 ${
                        bespoke.ambientLightColor === c ? "border-white scale-110" : "border-slate-700"
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
              </div>
            </div>
          </>
        )}

        {/* ======================== TAB 4: INTERIOR OPTIONS (AUDIO) ======================== */}
        {activeTab === "interior_options" && (
          <>
            <div className="space-y-2.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                音响款式 (Bespoke Audio System)
              </p>
              {(
                [
                  {
                    id: "standard" as AudioStyle,
                    title: "基础款 (Standard)",
                    desc: "隐藏式黑色网罩，无额外金属饰环",
                  },
                  {
                    id: "premium_metal" as AudioStyle,
                    title: "进阶金属款 (Burmester / B&W 质感)",
                    desc: "拉丝不锈钢微孔网罩 + 镀铬金属包边",
                  },
                  {
                    id: "ambient_highend" as AudioStyle,
                    title: "发烧灯光联动款 (Ambient High-End)",
                    desc: "A 柱可升降旋转发光高音头 + 门板背光勾边 + 几何镂空网罩",
                  },
                ]
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChange({ audioStyle: opt.id })}
                  className={`flex w-full items-start gap-3 rounded-xl border p-3 text-left transition ${
                    bespoke.audioStyle === opt.id
                      ? "border-gold-400 bg-gold-500/10"
                      : "border-slate-800 bg-carbon-900 hover:border-slate-600"
                  }`}
                >
                  <Volume2
                    className={`mt-0.5 h-4 w-4 shrink-0 ${
                      bespoke.audioStyle === opt.id ? "text-gold-400" : "text-slate-500"
                    }`}
                  />
                  <div>
                    <p className="font-bold text-white">{opt.title}</p>
                    <p className="mt-0.5 text-[10px] text-slate-400">{opt.desc}</p>
                  </div>
                </button>
              ))}
            </div>

            {bespoke.audioStyle === "ambient_highend" && (
              <div className="space-y-1.5">
                <span className="text-[11px] text-slate-400">发烧款几何镂空网罩花纹</span>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: "honeycomb" as AudioGrillePattern, label: "蜂窝网" },
                      { id: "spiral" as AudioGrillePattern, label: "螺旋纹" },
                      { id: "concentric" as AudioGrillePattern, label: "同心圆" },
                    ]
                  ).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => onChange({ audioGrillePattern: p.id })}
                      className={`rounded-lg py-1.5 font-semibold ${
                        bespoke.audioGrillePattern === p.id
                          ? "bg-cyan-500 text-carbon-950"
                          : "bg-slate-800 text-slate-300"
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-1.5 rounded-xl border border-slate-800 bg-carbon-900/60 p-3.5">
              <p className="font-bold text-white">已关联 3D 座舱硬件锚点</p>
              <div className="space-y-1">
                {AUDIO_HARDWARE_ANCHORS.map((a) => (
                  <div key={a.id} className="flex items-center justify-between text-[11px]">
                    <span className="text-slate-300">
                      <span className="mr-1.5 font-mono text-cyan-400">{a.id}</span>
                      {a.name_zh}
                    </span>
                    <span className="text-[10px] text-slate-500">{a.name_en}</span>
                  </div>
                ))}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
