from __future__ import annotations

import json
import math
from datetime import datetime, timezone
from io import BytesIO
from pathlib import Path
from typing import Any
from uuid import uuid4

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from PIL import Image
from pydantic import BaseModel, Field

from app.services.ai_pipeline import extract_dominant_palette
from app.services.skeleton_24 import skeleton_24_service


DATA_DIR = Path(__file__).resolve().parent.parent / "data"
DATASET_JSON_PATH = DATA_DIR / "car_dataset.json"
DATASET_XLSX_PATH = DATA_DIR / "car_dataset.xlsx"
UPLOADS_DIR = DATA_DIR / "dataset_uploads"


CHASSIS_GLB_MAP: dict[str, str] = {
    "chassis_porsche_911": "/assets/cars/porsche_911_gt3.glb",
    "chassis_lamborghini_aventador": "/assets/cars/lamborghini_aventador.glb",
    "chassis_ferrari_sf90": "/assets/cars/ferrari_sf90.glb",
    "chassis_mercedes_g63": "/assets/cars/mercedes_g63.glb",
    "chassis_tesla_cybertruck": "/assets/cars/tesla_cybertruck.glb",
}

VEHICLE_TYPE_TO_CHASSIS: dict[str, str] = {
    "supercar": "chassis_lamborghini_aventador",
    "coupe": "chassis_porsche_911",
    "sports": "chassis_ferrari_sf90",
    "suv": "chassis_mercedes_g63",
    "offroad": "chassis_mercedes_g63",
    "pickup": "chassis_tesla_cybertruck",
    "sedan": "chassis_porsche_911",
    "hatchback": "chassis_porsche_911",
}


class CarAnchorPoint(BaseModel):
    id: str
    name: str
    group: str = "custom"
    xyz: list[float] = Field(min_length=3, max_length=3)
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
    image_filename: str = ""
    image_aspect_ratio: float = 1.6
    wheelbase_m: float = 2.58
    body_width_m: float = 1.88
    roof_height_m: float = 1.30
    aspect_ratio: float = 3.45
    verified: bool = False
    notes: str = ""
    anchors: list[CarAnchorPoint] = Field(default_factory=list)


def _guess_chassis_and_type(
    filename: str,
    brand_hint: str,
    model_hint: str,
    type_hint: str,
) -> tuple[str, str, str, str]:
    """Infer (brand, model_name, vehicle_type, base_chassis_id) from hints/filename."""
    probe = f"{brand_hint} {model_hint} {type_hint} {filename}".lower()

    vtype = type_hint.strip().lower() if type_hint and type_hint.strip() else ""
    if not vtype:
        if any(k in probe for k in ("suv", "g63", "g-class", "jeep", "rover", "越野", "吉普")):
            vtype = "suv"
        elif any(k in probe for k in ("pickup", "truck", "cybertruck", "皮卡", "f150")):
            vtype = "pickup"
        elif any(k in probe for k in ("ferrari", "sf90", "lamborghini", "aventador", "mclaren", "超跑", "supercar")):
            vtype = "supercar"
        elif any(k in probe for k in ("sedan", "轿车", "camry", "accord", "model 3", "model s")):
            vtype = "sedan"
        elif any(k in probe for k in ("hatch", "两厢", "golf", "civic")):
            vtype = "hatchback"
        else:
            vtype = "coupe"

    if any(k in probe for k in ("ferrari", "sf90", "法拉利")):
        chassis_id = "chassis_ferrari_sf90"
        default_brand, default_model = "Ferrari", "SF90 Stradale"
    elif any(k in probe for k in ("lamborghini", "aventador", "huracan", "兰博基尼")):
        chassis_id = "chassis_lamborghini_aventador"
        default_brand, default_model = "Lamborghini", "Aventador SVJ"
    elif any(k in probe for k in ("mercedes", "benz", "g63", "奔驰", "大g")) or vtype == "suv":
        chassis_id = "chassis_mercedes_g63"
        default_brand, default_model = "Mercedes-AMG", "G63"
    elif any(k in probe for k in ("tesla", "cybertruck", "特斯拉")) or vtype == "pickup":
        chassis_id = "chassis_tesla_cybertruck"
        default_brand, default_model = "Tesla", "Cybertruck"
    elif any(k in probe for k in ("porsche", "911", "gt3", "保时捷")):
        chassis_id = "chassis_porsche_911"
        default_brand, default_model = "Porsche", "911 GT3"
    else:
        chassis_id = VEHICLE_TYPE_TO_CHASSIS.get(vtype, "chassis_porsche_911")
        stem = Path(filename).stem.replace("_", " ").replace("-", " ").strip() or "Custom Vehicle"
        default_brand, default_model = "Custom", stem.title()

    brand = brand_hint.strip() if brand_hint and brand_hint.strip() else default_brand
    model_name = model_hint.strip() if model_hint and model_hint.strip() else default_model
    return brand, model_name, vtype, chassis_id


def recompute_metrics_from_anchors(anchors: list[CarAnchorPoint]) -> dict[str, float]:
    """Recompute real-world wheelbase, body width, roof height, and aspect ratio from 3D anchor XYZ."""
    kp = {a.id: a.xyz for a in anchors}
    wheelbase = 2.58
    if "KP01" in kp and "KP03" in kp:
        wheelbase = abs(kp["KP01"][2] - kp["KP03"][2])

    body_width = 1.88
    if "KP01" in kp and "KP02" in kp:
        body_width = abs(kp["KP02"][0] - kp["KP01"][0]) + 0.16
    elif "KP17" in kp and "KP18" in kp:
        body_width = abs(kp["KP18"][0] - kp["KP17"][0])

    roof_height = 1.30
    roof_ys = [kp[k][1] for k in ("KP05", "KP06", "KP07", "KP08", "KP09", "KP10") if k in kp]
    if roof_ys:
        roof_height = max(roof_ys)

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
    filename: str,
    image_bytes: bytes | None,
    brand_hint: str = "",
    model_hint: str = "",
    type_hint: str = "",
    body_style: str = "standard",
    year: int = 2025,
) -> CarDatasetRecord:
    """Analyze an uploaded original car photo, select/generate 3D model, and auto-annotate all 24 feature anchors."""
    brand, model_name, vtype, chassis_id = _guess_chassis_and_type(filename, brand_hint, model_hint, type_hint)
    palette = extract_dominant_palette(image_bytes)
    img_aspect = 1.6
    if image_bytes:
        try:
            img = Image.open(BytesIO(image_bytes))
            w, h = img.size
            img_aspect = round(w / max(1, h), 3)
        except Exception:
            pass

    skel = skeleton_24_service.get_skeleton(chassis_id) or skeleton_24_service.get_skeleton("chassis_porsche_911")
    anchors: list[CarAnchorPoint] = []
    if skel:
        for kp in skel.get("keypoints", []):
            anchors.append(
                CarAnchorPoint(
                    id=kp["id"],
                    name=kp["name"],
                    group=kp["group"],
                    xyz=[round(float(v), 3) for v in kp["xyz"]],
                    verified=False,
                    note="",
                )
            )

    metrics = recompute_metrics_from_anchors(anchors)
    record_id = f"car_{uuid4().hex[:8]}"

    # Archive reference image locally if provided
    if image_bytes:
        try:
            UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
            ext = Path(filename).suffix.lower() or ".png"
            if ext not in (".png", ".jpg", ".jpeg", ".webp"):
                ext = ".png"
            (UPLOADS_DIR / f"{record_id}{ext}").write_bytes(image_bytes)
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
        glb_url=CHASSIS_GLB_MAP.get(chassis_id, "/assets/cars/porsche_911_gt3.glb"),
        image_filename=filename,
        image_aspect_ratio=img_aspect,
        wheelbase_m=metrics["wheelbase_m"],
        body_width_m=metrics["body_width_m"],
        roof_height_m=metrics["roof_height_m"],
        aspect_ratio=metrics["aspect_ratio"],
        verified=False,
        notes="Auto-generated from original car image — please verify/adjust 3D anchors and vehicle type.",
        anchors=anchors,
    )


class CarDatasetStore:
    """Manages verified car reference models & exports AI-training-ready Excel (.xlsx) datasets."""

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
        # Sheet 1: car_dataset (1 row per vehicle, ML/AI training ready)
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
            "image_filename",
            "image_aspect_ratio",
            "wheelbase_m",
            "body_width_m",
            "roof_height_m",
            "aspect_ratio",
            "verified_anchor_count",
            "total_anchor_count",
            "notes",
            "anchors_json",
        ]
        # Flattened numeric KP01..KP24 XYZ columns for direct Pandas/PyTorch training
        kp_headers: list[str] = []
        for idx in range(1, 25):
            kp_id = f"KP{idx:02d}"
            kp_headers.extend([f"{kp_id}_x", f"{kp_id}_y", f"{kp_id}_z"])

        all_headers = base_headers + kp_headers
        ws1.append(all_headers)
        for col_idx in range(1, len(all_headers) + 1):
            cell = ws1.cell(row=1, column=col_idx)
            cell.fill = header_fill
            cell.font = header_font
            cell.alignment = center_align

        records = self.list_records()
        for rec in records:
            kp_map = {a.id: a.xyz for a in rec.anchors}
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
                rec.image_filename,
                rec.image_aspect_ratio,
                rec.wheelbase_m,
                rec.body_width_m,
                rec.roof_height_m,
                rec.aspect_ratio,
                verified_count,
                len(rec.anchors),
                rec.notes,
                json.dumps([a.model_dump() for a in rec.anchors], ensure_ascii=False),
            ]
            for idx in range(1, 25):
                xyz = kp_map.get(f"KP{idx:02d}")
                if xyz:
                    row.extend([xyz[0], xyz[1], xyz[2]])
                else:
                    row.extend([None, None, None])
            ws1.append(row)

        ws1.freeze_panes = "E2"
        for col_idx in range(1, len(base_headers) + 1):
            ws1.column_dimensions[get_column_letter(col_idx)].width = 18

        # --------------------------------------------------------------
        # Sheet 2: anchors_long_format (1 row per 3D anchor keypoint)
        # --------------------------------------------------------------
        ws2 = wb.create_sheet(title="anchors_long_format")
        anchor_headers = [
            "record_id",
            "brand",
            "model_name",
            "vehicle_type",
            "body_style",
            "kp_id",
            "kp_name",
            "kp_group",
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
                        a.name,
                        a.group,
                        a.xyz[0],
                        a.xyz[1],
                        a.xyz[2],
                        a.verified,
                        a.note,
                    ]
                )

        ws2.freeze_panes = "D2"
        for col_idx in range(1, len(anchor_headers) + 1):
            ws2.column_dimensions[get_column_letter(col_idx)].width = 16

        return wb


car_dataset_store = CarDatasetStore()
