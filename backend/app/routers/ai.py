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
    analyze_creature_heuristic,
    build_sd_prompt,
    dispatch_generation_job,
    persist_creature_upload,
)
from app.services.skeleton_24 import skeleton_24_service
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
    """Detach and individually redesign a single vehicle component via AI prompt."""
    parts = _load_detachable_parts()
    part = next((p for p in parts if p["id"] == payload.part_id), None)
    if not part:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Unknown detachable part: {payload.part_id}")

    text = payload.prompt.lower()
    if any(k in text for k in ("carbon", "碳纤维", "kevlar", "aero")):
        mat, hex_c, met, rough = "carbon", "#1E293B", 0.55, 0.32
    elif any(k in text for k in ("neon", "glow", "plasma", "发光", "激光", "cyber")):
        mat, hex_c, met, rough = "emissive", "#22D3EE", 0.2, 0.15
    elif any(k in text for k in ("chrome", "gold", "silver", "钛", "镀铬", "金")):
        mat, hex_c, met, rough = "chrome", "#D4AF37" if ("gold" in text or "金" in text) else "#E2E8F0", 0.96, 0.12
    elif any(k in text for k in ("matte", "armor", "哑光", "装甲", "磨砂")):
        mat, hex_c, met, rough = "matte", "#334155", 0.18, 0.78
    elif any(k in text for k in ("red", "dragon", "红", "龙", "火")):
        mat, hex_c, met, rough = "paint", "#DC2626", 0.86, 0.20
    elif any(k in text for k in ("blue", "shark", "蓝", "鲨")):
        mat, hex_c, met, rough = "paint", "#0EA5E9", 0.84, 0.22
    else:
        mat, hex_c, met, rough = "paint", "#D4AF37", 0.85, 0.22

    job = dispatch_generation_job(
        user_id=user.id,
        creature_name=payload.creature_name,
        prompt=f"isolated automotive {part['label_en']} redesigned as {payload.prompt}, 3D studio asset",
        job_type="ornament_3d",
    )

    return RedesignPartResponse(
        part_id=part["id"],
        label_zh=part["label_zh"],
        label_en=part["label_en"],
        zone=part["zone"],
        anchor_kp=part["anchor_kp"],
        suggested_hex=hex_c,
        suggested_material=mat,  # type: ignore[arg-type]
        metallic=met,
        roughness=rough,
        ai_job_id=job.id,
        route_used=job.route_used,
        design_summary=f"Redesigned {part['label_zh']} ({part['label_en']}) using {mat} finish anchored at {part['anchor_kp']}.",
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
    creature = analyze_creature_heuristic(filename, content, creature_hint)
    upload_id = persist_creature_upload(user.id, filename, content, file.content_type or "image/png", creature)
    vehicle_config, aero_metrics, price = weight_engine.recommend(creature.traits, creature.palette)
    anchors_5, skeleton_match = skeleton_24_service.build_five_anchors(creature, content)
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
