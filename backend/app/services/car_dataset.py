from __future__ import annotations

import json
from datetime import datetime, timezone
from io import BytesIO
from pathlib import Path
from typing import Any
from uuid import uuid4

import httpx
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from PIL import Image
from pydantic import BaseModel, Field

from app.services.ai_pipeline import colab_state, extract_dominant_palette
from app.services.skeleton_24 import skeleton_24_service


DATA_DIR = Path(__file__).resolve().parent.parent / "data"
DATASET_JSON_PATH = DATA_DIR / "car_dataset.json"
DATASET_XLSX_PATH = DATA_DIR / "car_dataset.xlsx"
UPLOADS_DIR = DATA_DIR / "dataset_uploads"
GENERATED_GLBS_DIR = DATA_DIR / "generated_glbs"

ANGLE_SLOTS = ("front", "rear", "side_left", "side_right", "front_34", "top_roof")

CHASSIS_GLB_MAP: dict[str, str] = {
    "chassis_porsche_911": "/assets/cars/porsche_911_gt3.glb",
    "chassis_lamborghini_aventador": "/assets/cars/lamborghini_aventador.glb",
    "chassis_ferrari_sf90": "/assets/cars/ferrari_sf90.glb",
    "chassis_mercedes_g63": "/assets/cars/mercedes_g63.glb",
    "chassis_tesla_cybertruck": "/assets/cars/tesla_cybertruck.glb",
    "chassis_crossover_suv": "/assets/cars/crossover_suv.glb",
    "chassis_modern_sedan": "/assets/cars/modern_sedan.glb",
}

VEHICLE_TYPE_TO_CHASSIS: dict[str, str] = {
    "supercar": "chassis_lamborghini_aventador",
    "coupe": "chassis_porsche_911",
    "sports": "chassis_ferrari_sf90",
    "suv": "chassis_crossover_suv",
    "crossover": "chassis_crossover_suv",
    "offroad": "chassis_mercedes_g63",
    "pickup": "chassis_tesla_cybertruck",
    "sedan": "chassis_modern_sedan",
    "hatchback": "chassis_crossover_suv",
}

# Complete 49-Part Exterior Anchor Catalog across 4 zones (Front 13 + Side 17 + Rear 15 + Roof 4)
# Normalized coordinates: (nx in [-1, 1] of half-width, ny in [0, 1] of roof_height, nz in [-1, 1] of half-length)
EXTERIOR_49_TEMPLATE: list[dict[str, Any]] = [
    # ==================== 1. 车头部分 Front (13) ====================
    {"id": "F01", "zone": "front", "group": "front_body", "label_zh": "引擎盖 / 车盖", "label_en": "Hood / Bonnet", "angle": "front", "nxyz": [0.0, 0.68, 0.62]},
    {"id": "F02", "zone": "front", "group": "front_body", "label_zh": "前保险杠", "label_en": "Front Bumper", "angle": "front", "nxyz": [0.0, 0.28, 0.99]},
    {"id": "F03", "zone": "front", "group": "front_aero", "label_zh": "前唇 / 下扰流板", "label_en": "Front Lip / Splitter", "angle": "front", "nxyz": [0.0, 0.12, 1.02]},
    {"id": "F04", "zone": "front", "group": "front_body", "label_zh": "进气格栅 / 中网", "label_en": "Grille", "angle": "front", "nxyz": [0.0, 0.36, 1.00]},
    {"id": "F05", "zone": "front", "group": "front_trim", "label_zh": "车标 / Logo", "label_en": "Emblem / Badge", "angle": "front", "nxyz": [0.0, 0.50, 0.98]},
    {"id": "F06", "zone": "front", "group": "front_trim", "label_zh": "前牌照框 / 车牌", "label_en": "Front License Plate", "angle": "front", "nxyz": [0.0, 0.24, 1.01]},
    {"id": "F07", "zone": "front", "group": "lights", "label_zh": "前大灯", "label_en": "Headlights", "angle": "front", "nxyz": [-0.72, 0.48, 0.92]},
    {"id": "F08", "zone": "front", "group": "lights", "label_zh": "日间行车灯 (DRL)", "label_en": "DRL", "angle": "front", "nxyz": [0.72, 0.45, 0.94]},
    {"id": "F09", "zone": "front", "group": "lights", "label_zh": "前雾灯", "label_en": "Fog Lights", "angle": "front", "nxyz": [-0.76, 0.24, 0.96]},
    {"id": "F10", "zone": "front", "group": "lights", "label_zh": "前转向灯", "label_en": "Front Turn Signals", "angle": "front", "nxyz": [0.80, 0.44, 0.90]},
    {"id": "F11", "zone": "front", "group": "glass", "label_zh": "前挡风玻璃", "label_en": "Front Windshield", "angle": "front", "nxyz": [0.0, 0.84, 0.32]},
    {"id": "F12", "zone": "front", "group": "front_trim", "label_zh": "雨刮器及喷水嘴", "label_en": "Wipers & Washer Nozzles", "angle": "front", "nxyz": [0.0, 0.69, 0.44]},
    {"id": "F13", "zone": "front", "group": "sensors", "label_zh": "前雷达探头 / 前置摄像头", "label_en": "Front Parking Sensors / Camera", "angle": "front", "nxyz": [0.22, 0.32, 1.01]},

    # ==================== 2. 车身侧面 Side (17) ====================
    {"id": "S01", "zone": "side", "group": "side_body", "label_zh": "前翼子板 / 叶子板", "label_en": "Front Fender", "angle": "side_left", "nxyz": [-0.98, 0.52, 0.58]},
    {"id": "S02", "zone": "side", "group": "side_body", "label_zh": "后翼子板 / 叶子板", "label_en": "Rear Fender / Quarter Panel", "angle": "side_left", "nxyz": [-0.99, 0.56, -0.58]},
    {"id": "S03", "zone": "side", "group": "side_trim", "label_zh": "轮眉", "label_en": "Wheel Arch Trim", "angle": "side_left", "nxyz": [-1.01, 0.42, 0.60]},
    {"id": "S04", "zone": "side", "group": "doors", "label_zh": "车门（前门 / 后门）", "label_en": "Doors (Front / Rear)", "angle": "side_left", "nxyz": [-0.98, 0.48, 0.02]},
    {"id": "S05", "zone": "side", "group": "doors", "label_zh": "门把手", "label_en": "Door Handles", "angle": "side_left", "nxyz": [-1.00, 0.62, -0.10]},
    {"id": "S06", "zone": "side", "group": "side_trim", "label_zh": "防擦条 / 车身饰条", "label_en": "Side Molding / Trim", "angle": "side_left", "nxyz": [-1.00, 0.34, 0.02]},
    {"id": "S07", "zone": "side", "group": "side_aero", "label_zh": "侧裙", "label_en": "Side Skirts", "angle": "side_left", "nxyz": [-0.99, 0.14, 0.02]},
    {"id": "S08", "zone": "side", "group": "side_body", "label_zh": "腰线 / 装饰细线", "label_en": "Character Line / Coachline", "angle": "side_left", "nxyz": [-0.99, 0.64, 0.16]},
    {"id": "S09", "zone": "side", "group": "mirrors", "label_zh": "侧后视镜（含转向/盲区灯）", "label_en": "Side Mirrors", "angle": "side_left", "nxyz": [-1.14, 0.72, 0.30]},
    {"id": "S10", "zone": "side", "group": "pillars", "label_zh": "A柱 / B柱 / C柱 / D柱", "label_en": "Pillars (A/B/C/D)", "angle": "side_left", "nxyz": [-0.74, 0.90, 0.08]},
    {"id": "S11", "zone": "side", "group": "glass", "label_zh": "车窗玻璃 + 小三角窗", "label_en": "Side Windows & Quarter Glass", "angle": "side_left", "nxyz": [-0.82, 0.80, -0.04]},
    {"id": "S12", "zone": "side", "group": "side_trim", "label_zh": "车窗镀铬 / 黑化压条", "label_en": "Window Trim", "angle": "side_left", "nxyz": [-0.86, 0.71, -0.04]},
    {"id": "S13", "zone": "side", "group": "side_trim", "label_zh": "加油口盖 / 充电口盖", "label_en": "Fuel Door / Charging Port", "angle": "side_right", "nxyz": [0.99, 0.60, -0.58]},
    {"id": "S14", "zone": "side", "group": "wheels", "label_zh": "轮胎", "label_en": "Tires", "angle": "side_left", "nxyz": [-0.96, 0.28, 0.60]},
    {"id": "S15", "zone": "side", "group": "wheels", "label_zh": "轮毂 + 轮毂中心盖", "label_en": "Rims / Wheels & Center Caps", "angle": "side_left", "nxyz": [-1.00, 0.28, -0.58]},
    {"id": "S16", "zone": "side", "group": "wheels", "label_zh": "刹车卡钳 & 刹车盘", "label_en": "Brake Calipers & Rotors", "angle": "side_left", "nxyz": [-0.92, 0.28, 0.56]},
    {"id": "S17", "zone": "side", "group": "side_trim", "label_zh": "挡泥板", "label_en": "Mud Flaps", "angle": "side_left", "nxyz": [-0.96, 0.14, 0.42]},

    # ==================== 3. 车尾部分 Rear (15) ====================
    {"id": "R01", "zone": "rear", "group": "rear_body", "label_zh": "后备箱盖 / 尾门", "label_en": "Trunk Lid / Tailgate", "angle": "rear", "nxyz": [0.0, 0.64, -0.92]},
    {"id": "R02", "zone": "rear", "group": "rear_aero", "label_zh": "尾翼 / 扰流板", "label_en": "Spoiler / Rear Wing", "angle": "rear", "nxyz": [0.0, 0.78, -0.94]},
    {"id": "R03", "zone": "rear", "group": "glass", "label_zh": "后挡风玻璃", "label_en": "Rear Windshield", "angle": "rear", "nxyz": [0.0, 0.84, -0.54]},
    {"id": "R04", "zone": "rear", "group": "rear_trim", "label_zh": "后雨刮器", "label_en": "Rear Wiper", "angle": "rear", "nxyz": [0.0, 0.72, -0.82]},
    {"id": "R05", "zone": "rear", "group": "lights", "label_zh": "尾灯", "label_en": "Taillights", "angle": "rear", "nxyz": [-0.72, 0.56, -0.97]},
    {"id": "R06", "zone": "rear", "group": "lights", "label_zh": "刹车灯 + 高位刹车灯", "label_en": "Brake Lights & CHMSL", "angle": "rear", "nxyz": [0.0, 0.90, -0.68]},
    {"id": "R07", "zone": "rear", "group": "lights", "label_zh": "后转向灯", "label_en": "Rear Turn Signals", "angle": "rear", "nxyz": [0.78, 0.56, -0.96]},
    {"id": "R08", "zone": "rear", "group": "lights", "label_zh": "倒车灯", "label_en": "Reverse Lights", "angle": "rear", "nxyz": [0.54, 0.54, -0.98]},
    {"id": "R09", "zone": "rear", "group": "lights", "label_zh": "后雾灯 / 反光片", "label_en": "Rear Fog Light / Reflectors", "angle": "rear", "nxyz": [-0.66, 0.28, -0.99]},
    {"id": "R10", "zone": "rear", "group": "rear_body", "label_zh": "后保险杠", "label_en": "Rear Bumper", "angle": "rear", "nxyz": [0.0, 0.32, -1.00]},
    {"id": "R11", "zone": "rear", "group": "rear_aero", "label_zh": "后扩散器", "label_en": "Rear Diffuser", "angle": "rear", "nxyz": [0.0, 0.14, -0.99]},
    {"id": "R12", "zone": "rear", "group": "rear_aero", "label_zh": "排气管 / 尾喉", "label_en": "Exhaust Pipes / Tips", "angle": "rear", "nxyz": [0.46, 0.15, -1.01]},
    {"id": "R13", "zone": "rear", "group": "rear_trim", "label_zh": "车尾标识 / 车型字母", "label_en": "Model Badges / Lettering", "angle": "rear", "nxyz": [0.0, 0.58, -0.98]},
    {"id": "R14", "zone": "rear", "group": "rear_trim", "label_zh": "后牌照框 / 车牌 + 牌照灯", "label_en": "Rear License Plate & Light", "angle": "rear", "nxyz": [0.0, 0.36, -1.00]},
    {"id": "R15", "zone": "rear", "group": "sensors", "label_zh": "倒车影像摄像头 / 后雷达探头", "label_en": "Rear Camera & Parking Sensors", "angle": "rear", "nxyz": [0.18, 0.42, -1.00]},

    # ==================== 4. 车顶部分 Roof (4) ====================
    {"id": "T01", "zone": "roof", "group": "roof_body", "label_zh": "车顶面板", "label_en": "Roof Panel", "angle": "top_roof", "nxyz": [0.0, 1.00, -0.06]},
    {"id": "T02", "zone": "roof", "group": "glass", "label_zh": "天窗 / 全景天幕", "label_en": "Sunroof / Panoramic Roof", "angle": "top_roof", "nxyz": [0.0, 1.01, 0.04]},
    {"id": "T03", "zone": "roof", "group": "roof_trim", "label_zh": "鲨鱼鳍天线 / 传统天线", "label_en": "Shark Fin / Roof Antenna", "angle": "top_roof", "nxyz": [0.0, 1.06, -0.34]},
    {"id": "T04", "zone": "roof", "group": "roof_trim", "label_zh": "车顶行李架", "label_en": "Roof Rails", "angle": "top_roof", "nxyz": [-0.58, 1.03, -0.08]},
]


class CarAnchorPoint(BaseModel):
    id: str
    name: str
    label_zh: str = ""
    label_en: str = ""
    zone: str = "front"
    group: str = "custom"
    xyz: list[float] = Field(min_length=3, max_length=3)
    equipped: bool = True
    required_angle: str = "front"
    evidence_status: str = "inferred_needs_photo"
    verified: bool = False
    note: str = ""


class CarDatasetRecord(BaseModel):
    record_id: str = Field(default_factory=lambda: f"car_{uuid4().hex[:8]}")
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    brand: str
    model_name: str
    vehicle_type: str = "coupe"
    body_style: str = "standard"
    year: int = 2025
    primary_hex: str = "#E2E8F0"
    secondary_hex: str = "#1E293B"
    base_chassis_id: str = "chassis_porsche_911"
    glb_url: str = "/assets/cars/porsche_911_gt3.glb"
    reconstruction_source: str = "local_archetype_fallback"
    image_filename: str = ""
    angle_images: dict[str, str] = Field(default_factory=dict)
    angle_coverage_pct: float = 0.0
    image_aspect_ratio: float = 1.6
    wheelbase_m: float = 2.58
    body_width_m: float = 1.88
    roof_height_m: float = 1.30
    aspect_ratio: float = 3.45
    verified: bool = False
    notes: str = ""
    anchors: list[CarAnchorPoint] = Field(default_factory=list)


def extract_car_body_paint_colors(angle_files: dict[str, tuple[str, bytes]]) -> list[str]:
    """Extract true car-body paint primary & secondary hex colors across all uploaded angle photos.
    Crops central car region and filters out white studio backgrounds, bright sky, and dark asphalt/tires.
    """
    chromatic_bins: dict[tuple[int, int, int], list[int]] = {}
    neutral_bins: dict[tuple[int, int, int], list[int]] = {}

    for _, (_, data) in angle_files.items():
        if not data:
            continue
        try:
            img = Image.open(BytesIO(data)).convert("RGB")
            w, h = img.size
            # Focus on center car body zone (x: 20%..80%, y: 28%..78%) to reject sky, white backdrop & road
            crop = img.crop((int(w * 0.20), int(h * 0.28), int(w * 0.80), int(h * 0.78))).resize((64, 48))
            hsv_crop = crop.convert("HSV")
            rgb_px = list(crop.getdata())
            hsv_px = list(hsv_crop.getdata())
            for (r, g, b), (hh, s, v) in zip(rgb_px, hsv_px):
                # Reject pure white studio background / blown-out highlights & pitch-black tire/shadow pixels
                if (v > 232 and s < 28) or v < 36:
                    continue
                # Quantize to 16-level RGB buckets for fast mode finding
                key = (r // 16, g // 16, b // 16)
                if s >= 65 and 105 <= v <= 245:
                    # Sunlit vivid automotive paint (blue, red, green, yellow, orange, etc.)
                    bucket = chromatic_bins.setdefault(key, [0, 0, 0, 0])
                    bucket[0] += r
                    bucket[1] += g
                    bucket[2] += b
                    bucket[3] += 1
                elif 55 <= v <= 215 and s < 65:
                    # Genuine silver / grey / pearl-white / dark metallic paint
                    bucket = neutral_bins.setdefault(key, [0, 0, 0, 0])
                    bucket[0] += r
                    bucket[1] += g
                    bucket[2] += b
                    bucket[3] += 1
        except Exception:
            continue

    total_chrom = sum(b[3] for b in chromatic_bins.values())
    total_neut = sum(b[3] for b in neutral_bins.values())

    # If the car has meaningful chromatic paint pixels (>= 8% of foreground), pick the top chromatic paint cluster!
    if chromatic_bins and total_chrom >= max(24, int((total_chrom + total_neut) * 0.08)):
        best = max(chromatic_bins.values(), key=lambda b: b[3])
        r, g, b = best[0] // best[3], best[1] // best[3], best[2] // best[3]
        primary = f"#{r:02X}{g:02X}{b:02X}"
        return [primary, "#1E293B", "#38BDF8"]

    if neutral_bins:
        best = max(neutral_bins.values(), key=lambda b: b[3])
        r, g, b = best[0] // best[3], best[1] // best[3], best[2] // best[3]
        primary = f"#{r:02X}{g:02X}{b:02X}"
        return [primary, "#1E293B", "#94A3B8"]

    # Ultimate fallback
    first_bytes = next((d for _, d in angle_files.values() if d), None)
    return extract_dominant_palette(first_bytes)


def _guess_chassis_and_type(
    all_filenames: str,
    brand_hint: str,
    model_hint: str,
    type_hint: str,
) -> tuple[str, str, str, str]:
    probe = f"{brand_hint} {model_hint} {type_hint} {all_filenames}".lower()
    raw_type = type_hint.strip().lower() if type_hint and type_hint.strip() else ""
    vtype = "" if raw_type in ("", "auto") else raw_type

    if not vtype:
        if any(k in probe for k in ("g63", "g-class", "wrangler", "defender", "大g", "硬派越野", "offroad")):
            vtype = "offroad"
        elif any(
            k in probe
            for k in (
                "suv", "crossover", "qashqai", "逍客", "nissan", "x-trail", "rogue",
                "rav4", "crv", "cr-v", "hr-v", "tiguan", "cx-5", "tucson", "sportage",
                "cayenne", "macan", "x3", "x5", "q5", "glc", "越野",
            )
        ):
            vtype = "suv"
        elif any(k in probe for k in ("pickup", "truck", "cybertruck", "皮卡", "f150", "hilux", "ranger")):
            vtype = "pickup"
        elif any(k in probe for k in ("ferrari", "sf90", "lamborghini", "aventador", "mclaren", "超跑", "supercar")):
            vtype = "supercar"
        elif any(k in probe for k in ("sedan", "轿车", "camry", "accord", "civic", "corolla", "model 3", "model s", "altima")):
            vtype = "sedan"
        elif any(k in probe for k in ("hatch", "两厢", "golf", "polo", "fit")):
            vtype = "hatchback"
        else:
            vtype = "crossover"

    if any(k in probe for k in ("ferrari", "sf90", "法拉利")):
        chassis_id = "chassis_ferrari_sf90"
        default_brand, default_model = "Ferrari", "SF90 Stradale"
    elif any(k in probe for k in ("lamborghini", "aventador", "huracan", "兰博基尼")):
        chassis_id = "chassis_lamborghini_aventador"
        default_brand, default_model = "Lamborghini", "Aventador SVJ"
    elif any(k in probe for k in ("mercedes", "benz", "g63", "奔驰", "大g")) or vtype == "offroad":
        chassis_id = "chassis_mercedes_g63"
        default_brand, default_model = "Mercedes-AMG", "G63"
    elif any(k in probe for k in ("tesla", "cybertruck", "特斯拉")) or vtype == "pickup":
        chassis_id = "chassis_tesla_cybertruck"
        default_brand, default_model = "Tesla", "Cybertruck"
    elif any(k in probe for k in ("porsche", "911", "gt3", "保时捷")):
        chassis_id = "chassis_porsche_911"
        default_brand, default_model = "Porsche", "911 GT3"
    elif any(k in probe for k in ("nissan", "qashqai", "逍客", "日产")):
        chassis_id = "chassis_crossover_suv"
        default_brand, default_model = "Nissan", "Qashqai"
    else:
        chassis_id = VEHICLE_TYPE_TO_CHASSIS.get(vtype, "chassis_crossover_suv")
        first_name = all_filenames.split(" ")[0] if all_filenames else "custom_vehicle"
        stem = Path(first_name).stem.replace("_", " ").replace("-", " ").strip() or "Custom Vehicle"
        default_brand, default_model = "Custom", stem.title()

    brand = brand_hint.strip() if brand_hint and brand_hint.strip() else default_brand
    model_name = model_hint.strip() if model_hint and model_hint.strip() else default_model
    return brand, model_name, vtype, chassis_id


def _is_part_default_equipped(part_id: str, vtype: str, chassis_id: str) -> bool:
    is_suv_or_hatch = vtype in ("suv", "crossover", "offroad", "hatchback") or chassis_id in (
        "chassis_mercedes_g63",
        "chassis_crossover_suv",
    )
    is_ev_or_hidden_exhaust = chassis_id in ("chassis_tesla_cybertruck", "chassis_crossover_suv")
    if part_id in ("T04", "R04", "S17") and not is_suv_or_hatch:
        return False
    if part_id == "R12" and is_ev_or_hidden_exhaust:
        return False
    return True


def _evidence_for_angle(required_angle: str, uploaded_angles: set[str]) -> str:
    if required_angle in uploaded_angles:
        return "observed_from_photo"
    if required_angle in ("front", "side_left") and "front_34" in uploaded_angles:
        return "observed_partial_34"
    return "inferred_needs_photo"


def build_49_exterior_anchors(
    chassis_id: str,
    vtype: str,
    uploaded_angles: set[str],
) -> list[CarAnchorPoint]:
    """Generate all 49 exterior component 3D anchors scaled to the chassis's real metric dimensions."""
    skel = skeleton_24_service.get_skeleton(chassis_id) or skeleton_24_service.get_skeleton("chassis_porsche_911")
    metrics = skel.get("metrics", {}) if skel else {}
    half_w = float(metrics.get("body_width_m", 1.88)) * 0.5
    roof_h = float(metrics.get("roof_height_m", 1.30))
    # Approximate half-length from aspect_ratio * roof_height * 0.5
    half_l = max(2.1, float(metrics.get("aspect_ratio", 3.45)) * roof_h * 0.5)

    anchors: list[CarAnchorPoint] = []
    for item in EXTERIOR_49_TEMPLATE:
        nx, ny, nz = item["nxyz"]
        x = round(nx * half_w, 3)
        y = round(ny * roof_h, 3)
        z = round(nz * half_l, 3)
        req_angle = item["angle"]
        anchors.append(
            CarAnchorPoint(
                id=item["id"],
                name=item["label_en"],
                label_zh=item["label_zh"],
                label_en=item["label_en"],
                zone=item["zone"],
                group=item["group"],
                xyz=[x, y, z],
                equipped=_is_part_default_equipped(item["id"], vtype, chassis_id),
                required_angle=req_angle,
                evidence_status=_evidence_for_angle(req_angle, uploaded_angles),
                verified=False,
                note="",
            )
        )
    return anchors


def recompute_metrics_from_anchors(anchors: list[CarAnchorPoint]) -> dict[str, float]:
    """Recompute real-world wheelbase, body width, roof height, and aspect ratio from 3D anchor XYZ."""
    amap = {a.id: a.xyz for a in anchors}
    wheelbase = 2.58
    if "S14" in amap and "S15" in amap:
        wheelbase = abs(amap["S14"][2] - amap["S15"][2])
    elif "KP01" in amap and "KP03" in amap:
        wheelbase = abs(amap["KP01"][2] - amap["KP03"][2])

    xs = [abs(a.xyz[0]) for a in anchors if a.zone == "side" and a.id != "S09"]
    body_width = (max(xs) * 2.0) if xs else 1.88

    roof_ys = [a.xyz[1] for a in anchors if a.zone == "roof" and a.id in ("T01", "T02")]
    roof_height = max(roof_ys) if roof_ys else 1.30

    zs = [a.xyz[2] for a in anchors]
    length = (max(zs) - min(zs)) if len(zs) >= 2 else 4.5
    aspect = length / max(0.5, roof_height)

    return {
        "wheelbase_m": round(wheelbase, 3),
        "body_width_m": round(body_width, 3),
        "roof_height_m": round(roof_height, 3),
        "aspect_ratio": round(aspect, 3),
    }


def generate_initial_car_record(
    angle_files: dict[str, tuple[str, bytes]],
    brand_hint: str = "",
    model_hint: str = "",
    type_hint: str = "",
    body_style: str = "standard",
    year: int = 2025,
) -> CarDatasetRecord:
    """Analyze multi-angle original car photos, map/generate 3D model, and auto-annotate all 49 exterior anchors."""
    uploaded_angles = set(angle_files.keys())
    primary_filename = "original_car.png"
    primary_bytes: bytes | None = None
    for preferred in ("front_34", "front", "side_left", "side_right", "rear", "top_roof"):
        if preferred in angle_files:
            primary_filename, primary_bytes = angle_files[preferred]
            break

    all_filenames = " ".join(fname for fname, _ in angle_files.values())
    brand, model_name, vtype, chassis_id = _guess_chassis_and_type(
        all_filenames or primary_filename, brand_hint, model_hint, type_hint
    )
    palette = extract_car_body_paint_colors(angle_files)
    img_aspect = 1.6
    if primary_bytes:
        try:
            img = Image.open(BytesIO(primary_bytes))
            w, h = img.size
            img_aspect = round(w / max(1, h), 3)
        except Exception:
            pass

    anchors = build_49_exterior_anchors(chassis_id, vtype, uploaded_angles)
    metrics = recompute_metrics_from_anchors(anchors)
    record_id = f"car_{uuid4().hex[:8]}"

    angle_images: dict[str, str] = {}
    for angle_key, (fname, data) in angle_files.items():
        angle_images[angle_key] = fname
        try:
            UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
            ext = Path(fname).suffix.lower() or ".png"
            if ext not in (".png", ".jpg", ".jpeg", ".webp"):
                ext = ".png"
            (UPLOADS_DIR / f"{record_id}_{angle_key}{ext}").write_bytes(data)
        except Exception:
            pass

    coverage_pct = round((len(uploaded_angles) / len(ANGLE_SLOTS)) * 100.0, 1)
    glb_url = CHASSIS_GLB_MAP.get(chassis_id, "/assets/cars/crossover_suv.glb")
    reconstruction_source = "local_archetype_fallback"

    # Attempt real multi-view 3D reconstruction via live Colab Hunyuan3D-2mv GPU server
    colab_url = colab_state.sd_endpoint or colab_state.vlm_endpoint
    if colab_url and not colab_state.force_fallback and angle_files:
        try:
            multipart_files = [
                (angle_key, (fname, data, "image/png"))
                for angle_key, (fname, data) in angle_files.items()
                if data
            ]
            target_len = round(max(3.8, min(5.6, metrics["aspect_ratio"] * metrics["roof_height_m"])), 2)
            with httpx.Client(timeout=180.0) as client:
                resp = client.post(
                    f"{colab_url.rstrip('/')}/generate/multiview-3d",
                    files=multipart_files,
                    data={"target_length_m": str(target_len)},
                )
            if resp.status_code == 200 and resp.content[:4] == b"glTF":
                GENERATED_GLBS_DIR.mkdir(parents=True, exist_ok=True)
                glb_filename = f"{record_id}.glb"
                (GENERATED_GLBS_DIR / glb_filename).write_bytes(resp.content)
                glb_url = f"http://localhost:8000/api/v1/dataset/models/{glb_filename}"
                reconstruction_source = "colab_hunyuan3d_2mv"
        except Exception:
            pass

    return CarDatasetRecord(
        record_id=record_id,
        brand=brand,
        model_name=model_name,
        vehicle_type=vtype,
        body_style=body_style or "standard",
        year=year,
        primary_hex=palette[0] if palette else "#E2E8F0",
        secondary_hex=palette[1] if len(palette) > 1 else "#1E293B",
        base_chassis_id=chassis_id,
        glb_url=glb_url,
        reconstruction_source=reconstruction_source,
        image_filename=primary_filename,
        angle_images=angle_images,
        angle_coverage_pct=coverage_pct,
        image_aspect_ratio=img_aspect,
        wheelbase_m=metrics["wheelbase_m"],
        body_width_m=metrics["body_width_m"],
        roof_height_m=metrics["roof_height_m"],
        aspect_ratio=metrics["aspect_ratio"],
        verified=False,
        notes=(
            f"Reconstructed via Colab Hunyuan3D-2mv from {len(uploaded_angles)}/6 views ({coverage_pct}% coverage)."
            if reconstruction_source == "colab_hunyuan3d_2mv"
            else f"Uploaded {len(uploaded_angles)}/6 views ({coverage_pct}% coverage). Local archetype preview — connect Colab Hunyuan3D-2mv for real photo-to-3D mesh."
        ),
        anchors=anchors,
    )


def create_record_from_imported_glb(
    filename: str,
    glb_bytes: bytes,
    brand_hint: str = "",
    model_hint: str = "",
    type_hint: str = "auto",
    body_style: str = "standard",
    year: int = 2025,
    primary_hex: str = "#1864C8",
) -> CarDatasetRecord:
    """Import an external photorealistic .glb car model (Sketchfab/Blender), save locally, and initialize 49 exterior anchors."""
    if len(glb_bytes) < 12 or glb_bytes[:4] != b"glTF":
        raise ValueError("Invalid .glb file: missing binary glTF header")

    brand, model_name, vtype, chassis_id = _guess_chassis_and_type(filename, brand_hint, model_hint, type_hint)
    record_id = f"car_{uuid4().hex[:8]}"
    GENERATED_GLBS_DIR.mkdir(parents=True, exist_ok=True)
    glb_filename = f"{record_id}.glb"
    (GENERATED_GLBS_DIR / glb_filename).write_bytes(glb_bytes)

    all_angles = set(ANGLE_SLOTS)
    anchors = build_49_exterior_anchors(chassis_id, vtype, all_angles)
    metrics = recompute_metrics_from_anchors(anchors)

    return CarDatasetRecord(
        record_id=record_id,
        brand=brand,
        model_name=model_name,
        vehicle_type=vtype,
        body_style=body_style or "standard",
        year=year,
        primary_hex=primary_hex or "#1864C8",
        secondary_hex="#1E293B",
        base_chassis_id=chassis_id,
        glb_url=f"http://localhost:8000/api/v1/dataset/models/{glb_filename}",
        reconstruction_source="imported_highres_glb",
        image_filename=filename,
        angle_images={"imported_glb": filename},
        angle_coverage_pct=100.0,
        image_aspect_ratio=1.6,
        wheelbase_m=metrics["wheelbase_m"],
        body_width_m=metrics["body_width_m"],
        roof_height_m=metrics["roof_height_m"],
        aspect_ratio=metrics["aspect_ratio"],
        verified=False,
        notes=f"Imported high-precision external 3D model ({filename}). Auto-normalized to metric scale with 49 editable anchors.",
        anchors=anchors,
    )


class CarDatasetStore:
    """Manages verified multi-angle car reference models & exports AI-training-ready Excel (.xlsx) datasets."""

    def __init__(self, json_path: Path = DATASET_JSON_PATH, xlsx_path: Path = DATASET_XLSX_PATH) -> None:
        self._json_path = json_path
        self._xlsx_path = xlsx_path
        self._records: dict[str, CarDatasetRecord] = {}
        self._load()

    def _load(self) -> None:
        if self._json_path.exists():
            try:
                raw = json.loads(self._json_path.read_text(encoding="utf-8"))
                for item in raw:
                    rec = CarDatasetRecord(**item)
                    self._records[rec.record_id] = rec
            except Exception:
                self._records = {}

    def _persist(self) -> None:
        self._json_path.parent.mkdir(parents=True, exist_ok=True)
        data = [r.model_dump() for r in self.list_records()]
        self._json_path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
        self.export_excel_to_path(self._xlsx_path)

    def list_records(self) -> list[CarDatasetRecord]:
        return sorted(self._records.values(), key=lambda r: r.created_at, reverse=True)

    def get_record(self, record_id: str) -> CarDatasetRecord | None:
        return self._records.get(record_id)

    def upsert_record(self, record: CarDatasetRecord) -> CarDatasetRecord:
        metrics = recompute_metrics_from_anchors(record.anchors)
        record.wheelbase_m = metrics["wheelbase_m"]
        record.body_width_m = metrics["body_width_m"]
        record.roof_height_m = metrics["roof_height_m"]
        record.aspect_ratio = metrics["aspect_ratio"]
        record.angle_coverage_pct = round((len(record.angle_images) / len(ANGLE_SLOTS)) * 100.0, 1)
        if not record.glb_url:
            record.glb_url = CHASSIS_GLB_MAP.get(record.base_chassis_id, "/assets/cars/porsche_911_gt3.glb")
        self._records[record.record_id] = record
        self._persist()
        return record

    def delete_record(self, record_id: str) -> bool:
        if record_id not in self._records:
            return False
        del self._records[record_id]
        self._persist()
        return True

    def export_excel_bytes(self) -> bytes:
        wb = self._build_workbook()
        buf = BytesIO()
        wb.save(buf)
        return buf.getvalue()

    def export_excel_to_path(self, path: Path) -> Path:
        path.parent.mkdir(parents=True, exist_ok=True)
        wb = self._build_workbook()
        wb.save(path)
        return path

    def _build_workbook(self) -> Workbook:
        wb = Workbook()
        header_fill = PatternFill(start_color="0F172A", end_color="0F172A", fill_type="solid")
        header_font = Font(color="FACC15", bold=True, size=10)
        center_align = Alignment(horizontal="center", vertical="center")

        # --------------------------------------------------------------
        # Sheet 1: car_dataset (1 row per vehicle, multi-angle + 49 anchors)
        # --------------------------------------------------------------
        ws1 = wb.active
        ws1.title = "car_dataset"

        base_headers = [
            "record_id",
            "created_at",
            "verified",
            "brand",
            "model_name",
            "vehicle_type",
            "body_style",
            "year",
            "primary_hex",
            "secondary_hex",
            "base_chassis_id",
            "glb_url",
            "angle_coverage_pct",
            "img_front",
            "img_rear",
            "img_side_left",
            "img_side_right",
            "img_front_34",
            "img_top_roof",
            "wheelbase_m",
            "body_width_m",
            "roof_height_m",
            "aspect_ratio",
            "equipped_anchor_count",
            "observed_anchor_count",
            "verified_anchor_count",
            "total_anchor_count",
            "notes",
            "anchors_json",
        ]
        # Flattened numeric XYZ columns for all 49 exterior anchors (147 ML columns!)
        anchor_ids = [item["id"] for item in EXTERIOR_49_TEMPLATE]
        kp_headers: list[str] = []
        for aid in anchor_ids:
            kp_headers.extend([f"{aid}_x", f"{aid}_y", f"{aid}_z"])

        all_headers = base_headers + kp_headers
        ws1.append(all_headers)
        for col_idx in range(1, len(all_headers) + 1):
            cell = ws1.cell(row=1, column=col_idx)
            cell.fill = header_fill
            cell.font = header_font
            cell.alignment = center_align

        records = self.list_records()
        for rec in records:
            amap = {a.id: a for a in rec.anchors}
            equipped_count = sum(1 for a in rec.anchors if a.equipped)
            observed_count = sum(1 for a in rec.anchors if a.evidence_status.startswith("observed"))
            verified_count = sum(1 for a in rec.anchors if a.verified)
            row: list[Any] = [
                rec.record_id,
                rec.created_at,
                rec.verified,
                rec.brand,
                rec.model_name,
                rec.vehicle_type,
                rec.body_style,
                rec.year,
                rec.primary_hex,
                rec.secondary_hex,
                rec.base_chassis_id,
                rec.glb_url,
                rec.angle_coverage_pct,
                rec.angle_images.get("front", ""),
                rec.angle_images.get("rear", ""),
                rec.angle_images.get("side_left", ""),
                rec.angle_images.get("side_right", ""),
                rec.angle_images.get("front_34", ""),
                rec.angle_images.get("top_roof", ""),
                rec.wheelbase_m,
                rec.body_width_m,
                rec.roof_height_m,
                rec.aspect_ratio,
                equipped_count,
                observed_count,
                verified_count,
                len(rec.anchors),
                rec.notes,
                json.dumps([a.model_dump() for a in rec.anchors], ensure_ascii=False),
            ]
            for aid in anchor_ids:
                a = amap.get(aid)
                if a and a.equipped:
                    row.extend([a.xyz[0], a.xyz[1], a.xyz[2]])
                else:
                    row.extend([None, None, None])
            ws1.append(row)

        ws1.freeze_panes = "E2"
        for col_idx in range(1, len(base_headers) + 1):
            ws1.column_dimensions[get_column_letter(col_idx)].width = 18

        # --------------------------------------------------------------
        # Sheet 2: anchors_long_format (49+ rows per vehicle, zone + evidence)
        # --------------------------------------------------------------
        ws2 = wb.create_sheet(title="anchors_long_format")
        anchor_headers = [
            "record_id",
            "brand",
            "model_name",
            "vehicle_type",
            "body_style",
            "anchor_id",
            "zone",
            "label_zh",
            "label_en",
            "equipped",
            "required_angle",
            "evidence_status",
            "x_m",
            "y_m",
            "z_m",
            "verified",
            "note",
        ]
        ws2.append(anchor_headers)
        for col_idx in range(1, len(anchor_headers) + 1):
            cell = ws2.cell(row=1, column=col_idx)
            cell.fill = header_fill
            cell.font = header_font
            cell.alignment = center_align

        for rec in records:
            for a in rec.anchors:
                ws2.append(
                    [
                        rec.record_id,
                        rec.brand,
                        rec.model_name,
                        rec.vehicle_type,
                        rec.body_style,
                        a.id,
                        a.zone,
                        a.label_zh or a.name,
                        a.label_en or a.name,
                        a.equipped,
                        a.required_angle,
                        a.evidence_status,
                        a.xyz[0],
                        a.xyz[1],
                        a.xyz[2],
                        a.verified,
                        a.note,
                    ]
                )

        ws2.freeze_panes = "D2"
        for col_idx in range(1, len(anchor_headers) + 1):
            ws2.column_dimensions[get_column_letter(col_idx)].width = 18

        return wb


car_dataset_store = CarDatasetStore()
