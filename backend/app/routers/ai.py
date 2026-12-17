from __future__ import annotations

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status

from app.core.security import AuthUser, get_current_user
from app.models.schemas import (
    AIJobResponse,
    AnalyzeCreatureResponse,
    GenerateConceptRequest,
    PnPAlignRequest,
    PnPAlignResponse,
    RateBuildRequest,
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
