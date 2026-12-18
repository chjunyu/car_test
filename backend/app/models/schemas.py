from __future__ import annotations

from datetime import datetime
from typing import Literal
from pydantic import BaseModel, Field


RoleType = Literal["user", "staff", "admin"]
OrderStatus = Literal[
    "pending_quote",
    "quoted",
    "paid_mock",
    "in_production",
    "ready_to_install",
    "shipped",
    "completed",
    "cancelled",
]


class CreatureProfile(BaseModel):
    name: str
    category: Literal["mammal", "bird", "reptile", "amphibian", "fish", "fantasy", "other"]
    confidence: float = Field(ge=0.0, le=1.0, default=0.92)
    traits: list[str]
    palette: list[str]
    texture_style: str = "metallic_bio"


class PaintConfig(BaseModel):
    primary_hex: str = "#D4AF37"
    secondary_hex: str = "#1C1C1C"
    metallic: float = Field(ge=0.0, le=1.0, default=0.8)
    roughness: float = Field(ge=0.0, le=1.0, default=0.25)
    wrap_texture_url: str | None = None


class VehiclePartsSelection(BaseModel):
    wheel: str
    spoiler: str
    headlight: str
    bodykit: str
    ornament_glb_url: str | None = None


class VehicleConfig(BaseModel):
    chassis_id: str
    parts: VehiclePartsSelection
    paint: PaintConfig
    suspension_offset: float = Field(ge=-0.06, le=0.06, default=0.0)


class AeroMetrics(BaseModel):
    drag_coefficient: float
    downforce_newtons: float
    aero_grade: Literal["S", "A", "B", "C"]


class MorphologyAnchor(BaseModel):
    aspect_ratio: float
    contour_sharpness: float = Field(ge=0.0, le=1.0)
    mass_index: float = Field(ge=0.0, le=2.0)


class CreatureAnchors5(BaseModel):
    color_palette: list[str]
    species_name: str
    species_category: str
    species_confidence: float
    morphology: MorphologyAnchor
    modality: str = "photorealistic"
    traits: list[str]


class SkeletonMatchResult(BaseModel):
    best_chassis_id: str
    similarity_score: float = Field(ge=0.0, le=1.0)
    standard: str = "BioMorph-24 (ApolloCar3D Subset)"
    all_scores: dict[str, float] = Field(default_factory=dict)
    metrics: dict[str, float] = Field(default_factory=dict)


class Keypoint2D(BaseModel):
    keypoint_id: str
    u: float
    v: float


class PnPAlignRequest(BaseModel):
    chassis_id: str
    image_width: int = Field(gt=0, default=1280)
    image_height: int = Field(gt=0, default=720)
    focal_length_px: float | None = None
    keypoints_2d: list[Keypoint2D]


class PnPAlignResponse(BaseModel):
    chassis_id: str
    solver_used: str
    matched_keypoints: int
    translation_m: list[float]
    rotation_euler_deg: list[float]
    reprojection_error_px: float
    mount_anchors: dict[str, list[float]]


class RedesignPartRequest(BaseModel):
    chassis_id: str
    part_id: str
    prompt: str
    creature_name: str = "Golden Eagle"
    previous_hex: str | None = None
    previous_material: Literal["paint", "carbon", "matte", "chrome", "emissive"] | None = None
    previous_pattern: Literal["none", "carbon_weave", "dragon_scales", "hex_mesh", "racing_stripes"] | None = None
    previous_scale: list[float] | None = None
    previous_addons: list[str] | None = None
    iteration: int = 1


class RedesignPartResponse(BaseModel):
    part_id: str
    label_zh: str
    label_en: str
    zone: str
    anchor_kp: str
    suggested_hex: str
    suggested_material: Literal["paint", "carbon", "matte", "chrome", "emissive"]
    suggested_pattern: Literal["none", "carbon_weave", "dragon_scales", "hex_mesh", "racing_stripes"]
    scale_xyz: list[float]
    addons: list[str]
    metallic: float
    roughness: float
    iteration: int
    ai_job_id: str
    route_used: str
    design_summary: str


class AnchorModSuggestion(BaseModel):
    visual_feature: str
    target_part_id: str
    target_part_label: str
    anchor_kp: str
    modification_zh: str
    suggested_hex: str | None = None


class VisionReport(BaseModel):
    subject_type: Literal["animal", "anime_character", "mythical_creature", "hybrid"] = "animal"
    species_or_character: str
    summary_zh: str
    appearance_details: str
    pose_and_expression: str
    background_env: str
    style_modality: Literal["photorealistic", "anime_2d", "3d_render", "illustration"] = "photorealistic"
    anime_tags: list[str] = Field(default_factory=list)
    embedding_model: str = "siglip-so400m + dinov2-base"
    extractor_used: str = "local_vision_fallback"
    anchor_mod_plan: list[AnchorModSuggestion] = Field(default_factory=list)


class AnalyzeCreatureResponse(BaseModel):
    upload_id: str
    creature: CreatureProfile
    vehicle_config: VehicleConfig
    aero_metrics: AeroMetrics
    generation_prompt: str
    estimated_price: float
    anchors_5: CreatureAnchors5 | None = None
    skeleton_match: SkeletonMatchResult | None = None
    vision_report: VisionReport | None = None


class GenerateConceptRequest(BaseModel):
    upload_id: str | None = None
    creature_name: str
    prompt: str
    job_type: Literal["concept_image", "wrap_texture", "ornament_3d"] = "concept_image"


class AIJobResponse(BaseModel):
    id: str
    job_type: str
    status: Literal["queued", "processing", "succeeded", "failed_fallback"]
    result_url: str | None = None
    fallback_used: bool = False
    route_used: Literal["colab", "cloud_api", "fallback_cache"] = "fallback_cache"
    created_at: datetime


class RateBuildRequest(BaseModel):
    traits: list[str]
    part_ids: list[str]
    rating: int = Field(ge=1, le=5)
    feedback_text: str | None = None


class WeightEntry(BaseModel):
    id: int
    trait_key: str
    part_id: str
    weight: float
    sample_count: int
    is_locked: bool = False


class UpdateWeightRequest(BaseModel):
    weight: float | None = Field(default=None, ge=-5.0, le=5.0)
    is_locked: bool | None = None


class ColabHeartbeatRequest(BaseModel):
    sd_endpoint: str | None = None
    vlm_endpoint: str | None = None


class CreateOrderRequest(BaseModel):
    build_id: str
    base_price: float = Field(ge=0)


class QuoteOrderRequest(BaseModel):
    quoted_price: float = Field(gt=0)
    quote_note: str | None = None


class UpdateOrderStatusRequest(BaseModel):
    status: OrderStatus


class OrderResponse(BaseModel):
    id: str
    order_no: str
    user_id: str
    build_id: str
    status: OrderStatus
    base_price: float
    quoted_price: float | None = None
    quote_note: str | None = None
    paid_at: datetime | None = None
    created_at: datetime
    updated_at: datetime
