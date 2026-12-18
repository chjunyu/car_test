from __future__ import annotations

import json
from pathlib import Path
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status

from app.core.security import AuthUser, get_current_user
from app.models.schemas import (
    AIJobResponse,
    AnalyzeCreatureResponse,
    GenerateConceptRequest,
    PnPAlignRequest,
    PnPAlignResponse,
    RateBuildRequest,
    RedesignPartRequest,
    RedesignPartResponse,
    WeightEntry,
)
from app.services.ai_pipeline import (
    ai_jobs_store,
    build_sd_prompt,
    dispatch_generation_job,
    persist_creature_upload,
)
from app.services.skeleton_24 import skeleton_24_service
from app.services.vision_extractor import extract_vision_features
from app.services.weight_engine import weight_engine

router = APIRouter(prefix="/ai", tags=["AI Engine"])
DETACHABLE_PARTS_PATH = Path(__file__).resolve().parent.parent / "data" / "detachable_parts.json"


def _load_detachable_parts() -> list[dict]:
    if DETACHABLE_PARTS_PATH.exists():
        with open(DETACHABLE_PARTS_PATH, "r", encoding="utf-8") as f:
            return json.load(f)
    return []


@router.get("/detachable-parts")
async def list_detachable_parts() -> list[dict]:
    """Return the 31 detachable vehicle components grouped across 4 zones."""
    return _load_detachable_parts()


@router.post("/redesign-part", response_model=RedesignPartResponse)
async def redesign_single_part(
    payload: RedesignPartRequest,
    user: AuthUser = Depends(get_current_user),
) -> RedesignPartResponse:
    """Detach and iteratively redesign a single vehicle component (supports multi-turn secondary edits)."""
    parts = _load_detachable_parts()
    part = next((p for p in parts if p["id"] == payload.part_id), None)
    if not part:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Unknown detachable part: {payload.part_id}")

    text = payload.prompt.lower()

    # Preserve previous state so 2nd / 3rd edits accumulate cleanly
    mat = payload.previous_material or "paint"
    hex_c = payload.previous_hex or "#D4AF37"
    pattern = payload.previous_pattern or "none"
    sx, sy, sz = (payload.previous_scale + [1.0, 1.0, 1.0])[:3] if payload.previous_scale else (1.0, 1.0, 1.0)
    addons: list[str] = list(payload.previous_addons or [])

    # Material detection
    if any(k in text for k in ("carbon", "碳纤维", "碳", "kevlar")):
        mat, pattern = "carbon", "carbon_weave"
        if not payload.previous_hex:
            hex_c = "#1E293B"
    elif any(k in text for k in ("neon", "glow", "plasma", "发光", "霓虹", "激光", "灯条")):
        mat = "emissive"
        if "neon_strip" not in addons:
            addons.append("neon_strip")
    elif any(k in text for k in ("chrome", "镀铬", "镜面", "钛")):
        mat = "chrome"
    elif any(k in text for k in ("matte", "哑光", "磨砂", "装甲")):
        mat = "matte"

    # Color detection (overrides only when user mentions a color)
    color_map = [
        (("白", "white", "雪", "白狐", "珍珠"), "#F8FAFC"),
        (("黑", "black", "暗黑", "曜石"), "#111827"),
        (("红", "red", "赤", "火"), "#DC2626"),
        (("蓝", "blue", "深蓝", "冰蓝"), "#0EA5E9"),
        (("青", "cyan", "荧光蓝"), "#22D3EE"),
        (("绿", "green", "翠", "荧光绿"), "#10B981"),
        (("紫", "purple", "violet"), "#A855F7"),
        (("金", "gold", "香槟"), "#D4AF37"),
        (("橙", "orange"), "#F97316"),
        (("银", "silver"), "#CBD5E1"),
        (("粉", "pink", "玫红"), "#EC4899"),
    ]
    for keys, color_val in color_map:
        if any(k in text for k in keys):
            hex_c = color_val
            break

    # Procedural surface pattern detection
    if any(k in text for k in ("龙鳞", "鳞", "scale", "dragon")):
        pattern = "dragon_scales"
    elif any(k in text for k in ("蜂窝", "网格", "hex", "mesh", "进气格")):
        pattern = "hex_mesh"
    elif any(k in text for k in ("拉花", "条纹", "赛车条", "stripe")):
        pattern = "racing_stripes"

    # 3D structural add-ons (cumulative across turns)
    if any(k in text for k in ("散热", "开孔", "进气", "vent", "louver")) and "vents" not in addons:
        addons.append("vents")
    if any(k in text for k in ("鳍", "导流", "风刀", "fin", "aero", "翼")) and "aero_fins" not in addons:
        addons.append("aero_fins")
    if any(k in text for k in ("装甲", "护甲", "尖刺", "机甲", "armor", "spike")) and "armor_ribs" not in addons:
        addons.append("armor_ribs")
    if any(k in text for k in ("去除配件", "清空装饰", "reset addons")):
        addons = []

    # 3D geometry scale adjustments (clamped for visual sanity)
    if any(k in text for k in ("加宽", "宽体", "wide")):
        sx = min(1.45, round(sx * 1.15, 2))
    if any(k in text for k in ("变窄", "收窄", "slim")):
        sx = max(0.75, round(sx * 0.88, 2))
    if any(k in text for k in ("加高", "升高", "隆起", "立体", "tall", "bulge")):
        sy = min(1.60, round(sy * 1.22, 2))
    if any(k in text for k in ("压低", "低趴", "扁平", "low")):
        sy = max(0.70, round(sy * 0.84, 2))
    if any(k in text for k in ("加长", "延伸", "夸张", "long")):
        sz = min(1.40, round(sz * 1.15, 2))

    met = 0.55 if mat == "carbon" else 0.96 if mat == "chrome" else 0.16 if mat == "matte" else 0.85
    rough = 0.32 if mat == "carbon" else 0.12 if mat == "chrome" else 0.80 if mat == "matte" else 0.20

    job = dispatch_generation_job(
        user_id=user.id,
        creature_name=payload.creature_name,
        prompt=f"v{payload.iteration} isolated automotive {part['label_en']} redesigned as {payload.prompt}",
        job_type="ornament_3d",
    )

    addon_str = f", 3D结构[{', '.join(addons)}]" if addons else ""
    return RedesignPartResponse(
        part_id=part["id"],
        label_zh=part["label_zh"],
        label_en=part["label_en"],
        zone=part["zone"],
        anchor_kp=part["anchor_kp"],
        suggested_hex=hex_c,
        suggested_material=mat,  # type: ignore[arg-type]
        suggested_pattern=pattern,  # type: ignore[arg-type]
        scale_xyz=[sx, sy, sz],
        addons=addons,
        metallic=met,
        roughness=rough,
        iteration=payload.iteration,
        ai_job_id=job.id,
        route_used=job.route_used,
        design_summary=(
            f"v{payload.iteration} 已加工 {part['label_zh']}：{mat}材质 / {hex_c} / "
            f"纹理:{pattern} / 比例[{sx},{sy},{sz}]{addon_str}"
        ),
    )


@router.post("/analyze-creature", response_model=AnalyzeCreatureResponse)
async def analyze_creature(
    file: UploadFile = File(...),
    creature_hint: str | None = Form(default=None),
    user: AuthUser = Depends(get_current_user),
) -> AnalyzeCreatureResponse:
    content = await file.read()
    if len(content) > 10 * 1024 * 1024:
        raise HTTPException(status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, detail="Image exceeds 10MB")

    filename = file.filename or "creature.png"
    creature, vision_report = extract_vision_features(filename, content, creature_hint)
    upload_id = persist_creature_upload(user.id, filename, content, file.content_type or "image/png", creature)
    vehicle_config, aero_metrics, price = weight_engine.recommend(creature.traits, creature.palette)
    anchors_5, skeleton_match = skeleton_24_service.build_five_anchors(
        creature, content, modality=vision_report.style_modality
    )
    prompt = build_sd_prompt(creature, vehicle_config.chassis_id)

    return AnalyzeCreatureResponse(
        upload_id=upload_id,
        creature=creature,
        vehicle_config=vehicle_config,
        aero_metrics=aero_metrics,
        generation_prompt=prompt,
        estimated_price=price,
        anchors_5=anchors_5,
        skeleton_match=skeleton_match,
        vision_report=vision_report,
    )


@router.get("/skeletons")
async def list_vehicle_skeletons() -> list[dict]:
    """Return all BioMorph-24 (ApolloCar3D streamlined 24-point) metric XYZ vehicle skeletons."""
    return skeleton_24_service.list_skeletons()


@router.get("/skeletons/{chassis_id}")
async def get_vehicle_skeleton(chassis_id: str) -> dict:
    skel = skeleton_24_service.get_skeleton(chassis_id)
    if not skel:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Vehicle skeleton not found")
    return skel


@router.post("/pnp-align", response_model=PnPAlignResponse)
async def pnp_align_vehicle(
    payload: PnPAlignRequest,
    user: AuthUser = Depends(get_current_user),
) -> PnPAlignResponse:
    """Solve 2D image keypoints <-> BioMorph-24 metric 3D skeleton alignment (6-DoF PnP)."""
    try:
        return skeleton_24_service.solve_pnp_alignment(
            chassis_id=payload.chassis_id,
            image_width=payload.image_width,
            image_height=payload.image_height,
            keypoints_2d=payload.keypoints_2d,
            focal_length_px=payload.focal_length_px,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.post("/generate-concept", response_model=AIJobResponse)
async def generate_concept(
    payload: GenerateConceptRequest,
    user: AuthUser = Depends(get_current_user),
) -> AIJobResponse:
    return dispatch_generation_job(
        user_id=user.id,
        creature_name=payload.creature_name,
        prompt=payload.prompt,
        job_type=payload.job_type,
        upload_id=payload.upload_id,
    )


@router.get("/jobs/{job_id}", response_model=AIJobResponse)
async def get_ai_job(job_id: str, user: AuthUser = Depends(get_current_user)) -> AIJobResponse:
    job = ai_jobs_store.get(job_id)
    if not job:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="AI job not found")
    return job


@router.post("/builds/{build_id}/rate", response_model=list[WeightEntry])
async def rate_build(
    build_id: str,
    payload: RateBuildRequest,
    user: AuthUser = Depends(get_current_user),
) -> list[WeightEntry]:
    return weight_engine.apply_user_rating(payload.traits, payload.part_ids, payload.rating)
