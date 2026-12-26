import type { VehicleConfig } from "./godot-bridge";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api/v1";

export interface CreatureProfile {
  name: string;
  category: string;
  confidence: number;
  traits: string[];
  palette: string[];
  texture_style: string;
}

export interface AeroMetrics {
  drag_coefficient: number;
  downforce_newtons: number;
  aero_grade: "S" | "A" | "B" | "C";
}

export interface Keypoint3D {
  id: string;
  name: string;
  group: "wheels" | "pillars" | "lights" | "mirrors" | "doors" | "mounts";
  xyz: [number, number, number];
}

export interface VehicleSkeleton24 {
  chassis_id: string;
  slug: string;
  brand: string;
  model: string;
  standard: string;
  unit: string;
  metrics: {
    length_m: number;
    body_width_m: number;
    mirror_width_m: number;
    roof_height_m: number;
    wheelbase_m: number;
    track_width_m: number;
    door_length_m: number;
    roof_rake_deg: number;
    aspect_ratio: number;
    mass_index: number;
  };
  keypoints: Keypoint3D[];
}

export interface CreatureAnchors5 {
  color_palette: string[];
  species_name: string;
  species_category: string;
  species_confidence: number;
  morphology: {
    aspect_ratio: number;
    contour_sharpness: number;
    mass_index: number;
  };
  modality: string;
  traits: string[];
}

export interface SkeletonMatchResult {
  best_chassis_id: string;
  similarity_score: number;
  standard: string;
  all_scores: Record<string, number>;
  metrics: Record<string, number>;
}

export interface AnchorModSuggestion {
  visual_feature: string;
  target_part_id: string;
  target_part_label: string;
  anchor_kp: string;
  modification_zh: string;
  suggested_hex?: string | null;
}

export interface VisionReport {
  subject_type: "animal" | "anime_character" | "mythical_creature" | "hybrid";
  species_or_character: string;
  summary_zh: string;
  appearance_details: string;
  pose_and_expression: string;
  background_env: string;
  style_modality: "photorealistic" | "anime_2d" | "3d_render" | "illustration";
  anime_tags: string[];
  embedding_model: string;
  extractor_used: string;
  anchor_mod_plan: AnchorModSuggestion[];
}

export interface AnalyzeCreatureResponse {
  upload_id: string;
  creature: CreatureProfile;
  vehicle_config: VehicleConfig;
  aero_metrics: AeroMetrics;
  generation_prompt: string;
  estimated_price: number;
  anchors_5?: CreatureAnchors5 | null;
  skeleton_match?: SkeletonMatchResult | null;
  vision_report?: VisionReport | null;
}

export async function fetchAnchors24Catalog(): Promise<Record<string, VehicleSkeleton24>> {
  const res = await fetch("/assets/cars/anchors_24.json");
  if (!res.ok) return {};
  return res.json();
}

export type PartZone = "front" | "side" | "rear" | "roof_underbody";
export type PartMaterialPreset = "paint" | "carbon" | "matte" | "chrome" | "emissive";
export type PartPatternPreset = "none" | "carbon_weave" | "dragon_scales" | "hex_mesh" | "racing_stripes";

export interface DetachablePartMeta {
  id: string;
  zone: PartZone;
  label_zh: string;
  label_en: string;
  explode_vec: [number, number, number];
  anchor_kp: string;
  paintable: boolean;
}

export interface PartOverride {
  color?: string;
  material?: PartMaterialPreset;
  pattern?: PartPatternPreset;
  scale?: [number, number, number];
  addons?: string[];
  detached?: boolean;
  aiNote?: string;
  history?: string[];
}

export interface RedesignPartResponse {
  part_id: string;
  label_zh: string;
  label_en: string;
  zone: string;
  anchor_kp: string;
  suggested_hex: string;
  suggested_material: PartMaterialPreset;
  suggested_pattern: PartPatternPreset;
  scale_xyz: [number, number, number];
  addons: string[];
  metallic: number;
  roughness: number;
  iteration: number;
  ai_job_id: string;
  route_used: string;
  design_summary: string;
}

export async function fetchDetachableParts(): Promise<DetachablePartMeta[]> {
  const res = await fetch("/assets/cars/detachable_parts.json");
  if (!res.ok) return [];
  return res.json();
}

export async function redesignPartApi(
  chassisId: string,
  partId: string,
  prompt: string,
  creatureName: string,
  previous?: PartOverride
): Promise<RedesignPartResponse> {
  const res = await fetch(`${API_BASE}/ai/redesign-part`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chassis_id: chassisId,
      part_id: partId,
      prompt,
      creature_name: creatureName,
      previous_hex: previous?.color ?? null,
      previous_material: previous?.material ?? null,
      previous_pattern: previous?.pattern ?? null,
      previous_scale: previous?.scale ?? null,
      previous_addons: previous?.addons ?? null,
      iteration: (previous?.history?.length ?? 0) + 1,
    }),
  });
  if (!res.ok) throw new Error(`Redesign part failed: ${res.status}`);
  return res.json();
}

export interface AIJobResponse {
  id: string;
  job_type: string;
  status: "queued" | "processing" | "succeeded" | "failed_fallback";
  result_url: string | null;
  fallback_used: boolean;
  route_used: "colab" | "cloud_api" | "fallback_cache";
  created_at: string;
}

export interface WeightEntry {
  id: number;
  trait_key: string;
  part_id: string;
  weight: number;
  sample_count: number;
  is_locked: boolean;
}

export interface ColabStatus {
  sd_endpoint: string | null;
  vlm_endpoint: string | null;
  last_heartbeat: string | null;
  force_fallback: boolean;
  colab_online: boolean;
}

export type OrderStatus =
  | "pending_quote"
  | "quoted"
  | "paid_mock"
  | "in_production"
  | "ready_to_install"
  | "shipped"
  | "completed"
  | "cancelled";

export interface OrderItem {
  id: string;
  order_no: string;
  user_id: string;
  build_id: string;
  status: OrderStatus;
  base_price: number;
  quoted_price: number | null;
  quote_note: string | null;
  paid_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface PartCatalogItem {
  id: string;
  part_type: "chassis" | "wheel" | "spoiler" | "headlight" | "bodykit";
  name: string;
  price: number;
  drag_delta: number;
  downforce_delta: number;
}

export interface BrandCarMeta {
  id: string;
  brand: string;
  model: string;
  glb_url: string;
  default_hex: string;
  tagline: string;
  bio_match: string;
}

export const BRAND_CAR_MODELS: BrandCarMeta[] = [
  {
    id: "chassis_porsche_911",
    brand: "Porsche",
    model: "911 GT3 RS",
    glb_url: "/assets/cars/porsche_911_gt3.glb",
    default_hex: "#D4AF37",
    tagline: "Fastback Aero Coupe + Swan-Neck GT3 Wing",
    bio_match: "Golden Eagle",
  },
  {
    id: "chassis_lamborghini_aventador",
    brand: "Lamborghini",
    model: "Aventador SVJ",
    glb_url: "/assets/cars/lamborghini_aventador.glb",
    default_hex: "#F59E0B",
    tagline: "Razor-Wedge V12 Supercar Silhouette",
    bio_match: "Savanna Lion",
  },
  {
    id: "chassis_ferrari_sf90",
    brand: "Ferrari",
    model: "SF90 Stradale",
    glb_url: "/assets/cars/ferrari_sf90.glb",
    default_hex: "#DC2626",
    tagline: "Sculpted Mid-Engine Hybrid Hyper-Coupe",
    bio_match: "Crimson Dragon",
  },
  {
    id: "chassis_mercedes_g63",
    brand: "Mercedes-AMG",
    model: "G63 G-Wagon",
    glb_url: "/assets/cars/mercedes_g63.glb",
    default_hex: "#334155",
    tagline: "Boxy Armored Off-Road Luxury SUV + Spare Tire",
    bio_match: "Armored Rhino",
  },
  {
    id: "chassis_tesla_cybertruck",
    brand: "Tesla",
    model: "Cybertruck",
    glb_url: "/assets/cars/tesla_cybertruck.glb",
    default_hex: "#CBD5E1",
    tagline: "Polygonal Stainless Exoskeleton + Full Lightbar",
    bio_match: "Great White Shark",
  },
];

export function resolveChassisGlbUrl(chassisId: string): string {
  const exact = BRAND_CAR_MODELS.find((b) => b.id === chassisId);
  if (exact) return exact.glb_url;
  if (chassisId === "chassis_crossover_suv") return "/assets/cars/crossover_suv.glb";
  if (chassisId === "chassis_modern_sedan") return "/assets/cars/modern_sedan.glb";
  if (chassisId === "chassis_armored_suv") return "/assets/cars/mercedes_g63.glb";
  if (chassisId === "chassis_aero_coupe") return "/assets/cars/tesla_cybertruck.glb";
  if (chassisId === "chassis_cyber_flyer") return "/assets/cars/ferrari_sf90.glb";
  return "/assets/cars/porsche_911_gt3.glb";
}

export const PART_CATALOG: PartCatalogItem[] = [
  { id: "chassis_porsche_911", part_type: "chassis", name: "Porsche 911 GT3 RS", price: 24000, drag_delta: 0.27, downforce_delta: 220 },
  { id: "chassis_lamborghini_aventador", part_type: "chassis", name: "Lamborghini Aventador SVJ", price: 36000, drag_delta: 0.25, downforce_delta: 250 },
  { id: "chassis_ferrari_sf90", part_type: "chassis", name: "Ferrari SF90 Stradale", price: 38000, drag_delta: 0.24, downforce_delta: 240 },
  { id: "chassis_mercedes_g63", part_type: "chassis", name: "Mercedes-AMG G63", price: 28000, drag_delta: 0.44, downforce_delta: 90 },
  { id: "chassis_tesla_cybertruck", part_type: "chassis", name: "Tesla Cybertruck", price: 26000, drag_delta: 0.34, downforce_delta: 130 },
  { id: "chassis_aero_coupe", part_type: "chassis", name: "Apex Aero Coupe", price: 12000, drag_delta: 0.28, downforce_delta: 120 },
  { id: "chassis_fighter_jet", part_type: "chassis", name: "SkyTalon Fighter Concept", price: 18500, drag_delta: 0.22, downforce_delta: 210 },
  { id: "chassis_armored_suv", part_type: "chassis", name: "Rhino Armored SUV", price: 16000, drag_delta: 0.42, downforce_delta: 80 },
  { id: "chassis_cyber_flyer", part_type: "chassis", name: "Draco Hover Flyer", price: 22000, drag_delta: 0.24, downforce_delta: 190 },
  { id: "wheel_turbine_01", part_type: "wheel", name: 'Aero Turbine 20"', price: 1200, drag_delta: -0.01, downforce_delta: 15 },
  { id: "wheel_offroad_01", part_type: "wheel", name: 'Heavy Knobby 22"', price: 1500, drag_delta: 0.03, downforce_delta: 5 },
  { id: "wheel_blade_02", part_type: "wheel", name: 'SharkFin Forged 21"', price: 1800, drag_delta: -0.02, downforce_delta: 20 },
  { id: "spoiler_wing_sharp_02", part_type: "spoiler", name: "Talon Carbon Wing", price: 1400, drag_delta: 0.02, downforce_delta: 95 },
  { id: "spoiler_ducktail_01", part_type: "spoiler", name: "Streamline Ducktail", price: 850, drag_delta: -0.01, downforce_delta: 40 },
  { id: "spoiler_fin_dorsal", part_type: "spoiler", name: "Predator Dorsal Fin", price: 1600, drag_delta: 0.01, downforce_delta: 75 },
  { id: "light_hawk_led_01", part_type: "headlight", name: "HawkEye Matrix LED", price: 900, drag_delta: 0.0, downforce_delta: 0 },
  { id: "light_plasma_fang", part_type: "headlight", name: "DragonFang Plasma Bar", price: 1300, drag_delta: 0.0, downforce_delta: 0 },
  { id: "kit_aero_carbon_01", part_type: "bodykit", name: "Carbon Widebody Kit", price: 3200, drag_delta: -0.02, downforce_delta: 65 },
  { id: "kit_heavy_plates_01", part_type: "bodykit", name: "Reinforced Armor Plates", price: 4100, drag_delta: 0.04, downforce_delta: 25 },
];

export function computeAeroAndPrice(config: VehicleConfig): { aero: AeroMetrics; price: number } {
  const ids = [
    config.chassis_id,
    config.parts.wheel,
    config.parts.spoiler,
    config.parts.headlight,
    config.parts.bodykit,
  ];
  let cd = 0;
  let df = 0;
  let price = 0;
  for (const id of ids) {
    const p = PART_CATALOG.find((item) => item.id === id);
    if (p) {
      cd += p.drag_delta;
      df += p.downforce_delta;
      price += p.price;
    }
  }
  const finalCd = Math.max(0.18, Number(cd.toFixed(3)));
  const finalDf = Math.max(0, Math.round(df));
  const grade: AeroMetrics["aero_grade"] =
    finalCd <= 0.25 && finalDf >= 250
      ? "S"
      : finalCd <= 0.3 && finalDf >= 180
        ? "A"
        : finalCd <= 0.38
          ? "B"
          : "C";

  return {
    aero: { drag_coefficient: finalCd, downforce_newtons: finalDf, aero_grade: grade },
    price,
  };
}

export async function analyzeCreatureApi(file: File, hint?: string): Promise<AnalyzeCreatureResponse> {
  const form = new FormData();
  form.append("file", file);
  if (hint) form.append("creature_hint", hint);

  const res = await fetch(`${API_BASE}/ai/analyze-creature`, {
    method: "POST",
    body: form,
  });
  if (!res.ok) throw new Error(`Analyze failed: ${res.status}`);
  return res.json();
}

export async function generateConceptApi(
  creatureName: string,
  prompt: string,
  jobType: "concept_image" | "wrap_texture" | "ornament_3d" = "concept_image"
): Promise<AIJobResponse> {
  const res = await fetch(`${API_BASE}/ai/generate-concept`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ creature_name: creatureName, prompt, job_type: jobType }),
  });
  if (!res.ok) throw new Error(`Generate failed: ${res.status}`);
  return res.json();
}

export async function rateBuildApi(
  buildId: string,
  traits: string[],
  partIds: string[],
  rating: number
): Promise<WeightEntry[]> {
  const res = await fetch(`${API_BASE}/ai/builds/${buildId}/rate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ traits, part_ids: partIds, rating }),
  });
  if (!res.ok) throw new Error(`Rate failed: ${res.status}`);
  return res.json();
}

export async function createOrderApi(buildId: string, basePrice: number): Promise<OrderItem> {
  const res = await fetch(`${API_BASE}/orders`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-demo-user-id": "demo-user-001",
      "x-demo-role": "user",
    },
    body: JSON.stringify({ build_id: buildId, base_price: basePrice }),
  });
  if (!res.ok) throw new Error(`Create order failed: ${res.status}`);
  return res.json();
}

export async function listStaffOrdersApi(status?: string): Promise<OrderItem[]> {
  const query = status ? `?status=${encodeURIComponent(status)}` : "";
  const res = await fetch(`${API_BASE}/staff/orders${query}`, {
    headers: { "x-demo-role": "staff" },
  });
  if (!res.ok) throw new Error(`List orders failed: ${res.status}`);
  return res.json();
}

export async function quoteOrderApi(orderId: string, quotedPrice: number, quoteNote: string): Promise<OrderItem> {
  const res = await fetch(`${API_BASE}/staff/orders/${orderId}/quote`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", "x-demo-role": "staff" },
    body: JSON.stringify({ quoted_price: quotedPrice, quote_note: quoteNote }),
  });
  if (!res.ok) throw new Error(`Quote failed: ${res.status}`);
  return res.json();
}

export async function payOrderMockApi(orderId: string, userId: string): Promise<OrderItem> {
  const res = await fetch(`${API_BASE}/orders/${orderId}/pay`, {
    method: "POST",
    headers: { "x-demo-user-id": userId, "x-demo-role": "user" },
  });
  if (!res.ok) throw new Error(`Pay failed: ${res.status}`);
  return res.json();
}

export async function advanceOrderStatusApi(orderId: string, status: OrderStatus): Promise<OrderItem> {
  const res = await fetch(`${API_BASE}/staff/orders/${orderId}/status`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", "x-demo-role": "staff" },
    body: JSON.stringify({ status }),
  });
  if (!res.ok) throw new Error(`Status update failed: ${res.status}`);
  return res.json();
}

export async function listAdminWeightsApi(): Promise<WeightEntry[]> {
  const res = await fetch(`${API_BASE}/admin/weights`, {
    headers: { "x-demo-role": "admin" },
  });
  if (!res.ok) throw new Error(`List weights failed: ${res.status}`);
  return res.json();
}

export async function updateAdminWeightApi(
  weightId: number,
  payload: { weight?: number; is_locked?: boolean }
): Promise<WeightEntry> {
  const res = await fetch(`${API_BASE}/admin/weights/${weightId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", "x-demo-role": "admin" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(`Update weight failed: ${res.status}`);
  return res.json();
}

export async function getColabStatusApi(): Promise<ColabStatus> {
  const res = await fetch(`${API_BASE}/admin/colab/status`, {
    headers: { "x-demo-role": "admin" },
  });
  if (!res.ok) throw new Error(`Colab status failed: ${res.status}`);
  return res.json();
}

// =========================================================================
// Car Reference 3D Anchor Digitization & Excel Dataset API
// =========================================================================
export type CarAngleKey = "front" | "rear" | "side_left" | "side_right" | "front_34" | "top_roof";
export type ExteriorAnchorZone = "front" | "side" | "rear" | "roof";

export interface CarAnchorPoint {
  id: string;
  name: string;
  label_zh: string;
  label_en: string;
  zone: ExteriorAnchorZone | string;
  group: string;
  xyz: [number, number, number];
  equipped: boolean;
  required_angle: CarAngleKey | string;
  evidence_status: "observed_from_photo" | "observed_partial_34" | "inferred_needs_photo" | string;
  verified: boolean;
  note: string;
}

export interface CarDatasetRecord {
  record_id: string;
  created_at: string;
  brand: string;
  model_name: string;
  vehicle_type: string;
  body_style: string;
  year: number;
  primary_hex: string;
  secondary_hex: string;
  base_chassis_id: string;
  glb_url: string;
  reconstruction_source?: string;
  image_filename: string;
  angle_images: Record<string, string>;
  angle_coverage_pct: number;
  image_aspect_ratio: number;
  wheelbase_m: number;
  body_width_m: number;
  roof_height_m: number;
  aspect_ratio: number;
  verified: boolean;
  notes: string;
  anchors: CarAnchorPoint[];
}

export async function generateCar3dAnchorsApi(
  angleFiles: Partial<Record<CarAngleKey, File>>,
  meta: { brand_hint: string; model_hint: string; type_hint: string; body_style: string; year: number }
): Promise<CarDatasetRecord> {
  const form = new FormData();
  (Object.keys(angleFiles) as CarAngleKey[]).forEach((angleKey) => {
    const f = angleFiles[angleKey];
    if (f) form.append(angleKey, f);
  });
  form.append("brand_hint", meta.brand_hint);
  form.append("model_hint", meta.model_hint);
  form.append("type_hint", meta.type_hint);
  form.append("body_style", meta.body_style);
  form.append("year", String(meta.year));
  const res = await fetch(`${API_BASE}/dataset/generate-3d-anchors`, {
    method: "POST",
    body: form,
  });
  if (!res.ok) throw new Error(`Generate 3D anchors failed: ${res.status}`);
  return res.json();
}

export async function listCarDatasetRecordsApi(): Promise<CarDatasetRecord[]> {
  const res = await fetch(`${API_BASE}/dataset/records`);
  if (!res.ok) throw new Error(`List dataset records failed: ${res.status}`);
  return res.json();
}

export async function saveCarDatasetRecordApi(record: CarDatasetRecord): Promise<CarDatasetRecord> {
  const res = await fetch(`${API_BASE}/dataset/records`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(record),
  });
  if (!res.ok) throw new Error(`Save dataset record failed: ${res.status}`);
  return res.json();
}

export async function deleteCarDatasetRecordApi(recordId: string): Promise<void> {
  const res = await fetch(`${API_BASE}/dataset/records/${recordId}`, {
    method: "DELETE",
  });
  if (!res.ok) throw new Error(`Delete dataset record failed: ${res.status}`);
}

export function getDatasetExcelDownloadUrl(): string {
  return `${API_BASE}/dataset/export/excel`;
}

export async function uploadExternalGlbApi(
  file: File,
  meta: {
    brand_hint: string;
    model_hint: string;
    type_hint: string;
    body_style: string;
    year: number;
    primary_hex?: string;
  }
): Promise<CarDatasetRecord> {
  const form = new FormData();
  form.append("file", file);
  form.append("brand_hint", meta.brand_hint);
  form.append("model_hint", meta.model_hint);
  form.append("type_hint", meta.type_hint);
  form.append("body_style", meta.body_style);
  form.append("year", String(meta.year));
  if (meta.primary_hex) form.append("primary_hex", meta.primary_hex);
  const res = await fetch(`${API_BASE}/dataset/upload-glb`, {
    method: "POST",
    body: form,
  });
  if (!res.ok) throw new Error(`Upload external GLB failed: ${res.status}`);
  return res.json();
}

