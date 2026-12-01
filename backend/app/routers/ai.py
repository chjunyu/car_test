from __future__ import annotations

from uuid import uuid4
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status

from app.core.security import AuthUser, get_current_user
from app.models.schemas import (
    AIJobResponse,
    AnalyzeCreatureResponse,
    GenerateConceptRequest,
    RateBuildRequest,
    WeightEntry,
)
from app.services.ai_pipeline import (
    ai_jobs_store,
    analyze_creature_heuristic,
    build_sd_prompt,
    dispatch_generation_job,
)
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

    creature = analyze_creature_heuristic(file.filename or "creature.png", content, creature_hint)
    vehicle_config, aero_metrics, price = weight_engine.recommend(creature.traits, creature.palette)
    prompt = build_sd_prompt(creature, vehicle_config.chassis_id)

    return AnalyzeCreatureResponse(
        upload_id=f"upl_{uuid4().hex[:10]}",
        creature=creature,
        vehicle_config=vehicle_config,
        aero_metrics=aero_metrics,
        generation_prompt=prompt,
        estimated_price=price,
    )


@router.post("/generate-concept", response_model=AIJobResponse)
async def generate_concept(
    payload: GenerateConceptRequest,
    user: AuthUser = Depends(get_current_user),
) -> AIJobResponse:
    return dispatch_generation_job(payload.creature_name, payload.prompt, payload.job_type)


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
