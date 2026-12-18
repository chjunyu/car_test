export type BespokeTab = "exterior" | "exterior_options" | "interior_style" | "interior_options";

export type WheelStyle = "multi_spoke" | "five_spoke" | "aero_ev" | "heritage_dish" | "forged_hollow";
export type WheelSize = 18 | 19 | 20 | 21 | 22;
export type RimFinish = "bright_silver" | "gunmetal" | "matte_black" | "bi_tone" | "bronze";
export type RotorStyle = "ventilated" | "drilled_slotted" | "carbon_ceramic";
export type CenterCapStyle = "body_matched" | "floating_emblem" | "blackout";
export type TireSidewallStyle = "pure_black" | "white_letter" | "accent_stripe";

export type HeadlightStyle = "standard_led" | "matrix_led" | "smoked_black" | "laser_blue";
export type DrlStyle = "full_width" | "segmented" | "angel_hook";
export type TaillightStyle = "standard_red" | "smoked_clear" | "full_width" | "dynamic_sequential";
export type TrimPackage = "chrome" | "black_package";
export type MirrorShellStyle = "body_color" | "carbon" | "gloss_black";

export type SeatMaterial = "nappa" | "alcantara" | "fabric" | "perforated";
export type StitchingStyle = "diamond" | "honeycomb" | "vertical" | "contrast_double";
export type TrimVeneer = "piano_black" | "gloss_carbon" | "walnut_wood" | "brushed_alu";

export type AudioStyle = "standard" | "premium_metal" | "ambient_highend";
export type AudioGrillePattern = "honeycomb" | "spiral" | "concentric";

export interface BespokeConfig {
  // 1. Exterior
  baseMode: "original" | "ai_generated";
  coachline: {
    enabled: boolean;
    style: "single" | "double";
    thickness: "thin" | "medium" | "bold";
    color: string;
    motif: "none" | "bio_wing" | "diamond";
  };

  // 2. Exterior Options
  wheelStyle: WheelStyle;
  wheelSize: WheelSize;
  rimFinish: RimFinish;
  caliperColor: string;
  rotorStyle: RotorStyle;
  centerCap: CenterCapStyle;
  tireSidewall: TireSidewallStyle;
  headlightStyle: HeadlightStyle;
  drlStyle: DrlStyle;
  taillightStyle: TaillightStyle;
  puddleLights: boolean;
  trimPackage: TrimPackage;
  privacyGlass: number; // 0..90
  mirrorShell: MirrorShellStyle;

  // 3. Interior Style
  interiorPrimary: string;
  interiorSecondary: string;
  headliner: string;
  carpetColor: string;
  seatbeltColor: string;
  seatMaterial: SeatMaterial;
  stitching: StitchingStyle;
  trimVeneer: TrimVeneer;
  headrestLogo: boolean;
  steeringMarker: boolean;
  ambientLightColor: string;

  // 4. Interior Options (Audio)
  audioStyle: AudioStyle;
  audioGrillePattern: AudioGrillePattern;
}

export const DEFAULT_BESPOKE_CONFIG: BespokeConfig = {
  baseMode: "ai_generated",
  coachline: {
    enabled: true,
    style: "single",
    thickness: "medium",
    color: "#D4AF37",
    motif: "bio_wing",
  },
  wheelStyle: "multi_spoke",
  wheelSize: 21,
  rimFinish: "bronze",
  caliperColor: "#DC2626",
  rotorStyle: "drilled_slotted",
  centerCap: "floating_emblem",
  tireSidewall: "pure_black",
  headlightStyle: "matrix_led",
  drlStyle: "full_width",
  taillightStyle: "full_width",
  puddleLights: true,
  trimPackage: "black_package",
  privacyGlass: 45,
  mirrorShell: "carbon",
  interiorPrimary: "#1E1B18",
  interiorSecondary: "#D4AF37",
  headliner: "#14161B",
  carpetColor: "#111318",
  seatbeltColor: "#DC2626",
  seatMaterial: "nappa",
  stitching: "diamond",
  trimVeneer: "gloss_carbon",
  headrestLogo: true,
  steeringMarker: true,
  ambientLightColor: "#22D3EE",
  audioStyle: "ambient_highend",
  audioGrillePattern: "spiral",
};

export const WHEEL_STYLE_OPTIONS: Array<{
  id: WheelStyle;
  label_zh: string;
  label_en: string;
  spokes: number;
}> = [
  { id: "multi_spoke", label_zh: "多幅式", label_en: "Multi-Spoke", spokes: 16 },
  { id: "five_spoke", label_zh: "五幅运动式", label_en: "5-Spoke Sport", spokes: 5 },
  { id: "aero_ev", label_zh: "封闭低风阻", label_en: "Aero EV Disc", spokes: 8 },
  { id: "heritage_dish", label_zh: "复古大饼轮", label_en: "Heritage Dish", spokes: 10 },
  { id: "forged_hollow", label_zh: "锻造镂空式", label_en: "Forged Hollow", spokes: 10 },
];

export const RIM_FINISH_HEX: Record<RimFinish, { hex: string; label_zh: string; metalness: number; roughness: number }> = {
  bright_silver: { hex: "#E2E8F0", label_zh: "亮面银", metalness: 0.95, roughness: 0.14 },
  gunmetal: { hex: "#475569", label_zh: "枪灰", metalness: 0.86, roughness: 0.28 },
  matte_black: { hex: "#18181B", label_zh: "哑光黑", metalness: 0.35, roughness: 0.72 },
  bi_tone: { hex: "#CBD5E1", label_zh: "双色拉丝", metalness: 0.92, roughness: 0.22 },
  bronze: { hex: "#B8864B", label_zh: "古铜色", metalness: 0.88, roughness: 0.24 },
};

export const EXTERIOR_PAINT_SWATCHES = [
  { name: "Arctic White", hex: "#F1F5F9" },
  { name: "Obsidian Black", hex: "#111827" },
  { name: "Champagne Gold", hex: "#D4AF37" },
  { name: "Rosso Corsa", hex: "#DC2626" },
  { name: "British Green", hex: "#0F3D2E" },
  { name: "Midnight Blue", hex: "#1E3A8A" },
  { name: "Titanium Silver", hex: "#94A3B8" },
];

export const INTERIOR_COLOR_SWATCHES = [
  { name: "Obsidian", hex: "#1E1B18" },
  { name: "Saddle Tan", hex: "#8B5A2B" },
  { name: "Ivory Cream", hex: "#E7E2D8" },
  { name: "Crimson Red", hex: "#991B1B" },
  { name: "Navy Slate", hex: "#1E293B" },
  { name: "Gold Accent", hex: "#D4AF37" },
];

export const AUDIO_HARDWARE_ANCHORS = [
  { id: "A1", name_zh: "前门板低音/中音", name_en: "Front Door Woofer/Mid" },
  { id: "A2", name_zh: "A 柱可升降高音头", name_en: "A-Pillar Rising Tweeter" },
  { id: "A3", name_zh: "仪表台中央中置", name_en: "Center Dash Midrange" },
  { id: "A4", name_zh: "后门板环绕声道", name_en: "Rear Door Surround" },
  { id: "A5", name_zh: "后搁板/后备箱低音炮", name_en: "Rear Shelf Subwoofer" },
];
