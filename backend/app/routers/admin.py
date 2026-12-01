from __future__ import annotations

from fastapi import APIRouter, Depends, Header, HTTPException, status

from app.core.config import settings
from app.core.security import AuthUser, require_roles
from app.models.schemas import ColabHeartbeatRequest, UpdateWeightRequest, WeightEntry
from app.services.ai_pipeline import colab_state
from app.services.weight_engine import weight_engine

router = APIRouter(prefix="/admin", tags=["Admin & Colab Ops"])


@router.get("/weights", response_model=list[WeightEntry])
async def list_weights(admin: AuthUser = Depends(require_roles("admin"))) -> list[WeightEntry]:
    return weight_engine.list_weights()


@router.patch("/weights/{weight_id}", response_model=WeightEntry)
async def update_weight(
    weight_id: int,
    payload: UpdateWeightRequest,
    admin: AuthUser = Depends(require_roles("admin")),
) -> WeightEntry:
    updated = weight_engine.admin_update_weight(weight_id, payload.weight, payload.is_locked)
    if not updated:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Weight entry not found")
    return updated


@router.get("/colab/status")
async def get_colab_status(admin: AuthUser = Depends(require_roles("admin"))) -> dict:
    return colab_state.status()


@router.post("/colab/heartbeat")
async def colab_heartbeat(
    payload: ColabHeartbeatRequest,
    x_colab_secret: str | None = Header(default=None),
) -> dict:
    if x_colab_secret != settings.colab_heartbeat_secret:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid Colab heartbeat secret")
    return colab_state.register_heartbeat(payload.sd_endpoint, payload.vlm_endpoint)
