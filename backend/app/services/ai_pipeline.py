from __future__ import annotations

from datetime import datetime, timezone
from io import BytesIO
from uuid import uuid4

from PIL import Image

from app.core.config import settings
from app.models.schemas import AIJobResponse, CreatureProfile


CREATURE_PRESETS: dict[str, dict] = {
    "eagle": {
        "name": "Golden Eagle",
        "category": "bird",
        "traits": ["winged", "high_speed", "predator", "sharp_lines"],
        "texture_style": "feathered_carbon",
    },
    "shark": {
        "name": "Great White Shark",
        "category": "fish",
        "traits": ["aquatic", "high_speed", "predator"],
        "texture_style": "hydro_metallic",
    },
    "rhino": {
        "name": "Armored Rhino",
        "category": "mammal",
        "traits": ["armored", "heavy"],
        "texture_style": "matte_kevlar",
    },
    "dragon": {
        "name": "Crimson Dragon",
        "category": "fantasy",
        "traits": ["mythical", "winged", "predator", "high_speed"],
        "texture_style": "dragon_scales",
    },
    "lion": {
        "name": "Savanna Lion",
        "category": "mammal",
        "traits": ["predator", "agile", "high_speed"],
        "texture_style": "brushed_gold",
    },
    "cat": {
        "name": "Cyber Panther",
        "category": "mammal",
        "traits": ["agile", "high_speed", "predator"],
        "texture_style": "satin_obsidian",
    },
    "dog": {
        "name": "Husky Sprinter",
        "category": "mammal",
        "traits": ["agile", "heavy"],
        "texture_style": "frost_matte",
    },
}


class ColabRuntimeState:
    def __init__(self) -> None:
        self.sd_endpoint: str | None = None
        self.vlm_endpoint: str | None = None
        self.last_heartbeat: datetime | None = None
        self.force_fallback: bool = False

    def register_heartbeat(self, sd_endpoint: str | None, vlm_endpoint: str | None) -> dict:
        if sd_endpoint:
            self.sd_endpoint = sd_endpoint.rstrip("/")
        if vlm_endpoint:
            self.vlm_endpoint = vlm_endpoint.rstrip("/")
        self.last_heartbeat = datetime.now(timezone.utc)
        return self.status()

    def is_colab_online(self) -> bool:
        if self.force_fallback or not self.last_heartbeat or not self.sd_endpoint:
            return False
        age = (datetime.now(timezone.utc) - self.last_heartbeat).total_seconds()
        return age <= settings.colab_heartbeat_ttl_seconds

    def status(self) -> dict:
        return {
            "sd_endpoint": self.sd_endpoint,
            "vlm_endpoint": self.vlm_endpoint,
            "last_heartbeat": self.last_heartbeat.isoformat() if self.last_heartbeat else None,
            "force_fallback": self.force_fallback,
            "colab_online": self.is_colab_online(),
        }


colab_state = ColabRuntimeState()
ai_jobs_store: dict[str, AIJobResponse] = {}


def extract_dominant_palette(image_bytes: bytes | None) -> list[str]:
    """Extract 3 dominant hex colors from uploaded image using Pillow adaptive quantization."""
    if not image_bytes:
        return ["#D4AF37", "#1C1C1C", "#5C4033"]
    try:
        img = Image.open(BytesIO(image_bytes)).convert("RGB").resize((64, 64))
        quantized = img.quantize(colors=3, method=Image.Quantize.MEDIANCUT)
        raw_palette = quantized.getpalette()[:9]
        hex_colors = [
            f"#{raw_palette[i]:02X}{raw_palette[i + 1]:02X}{raw_palette[i + 2]:02X}"
            for i in range(0, 9, 3)
        ]
        return hex_colors
    except Exception:
        return ["#D4AF37", "#1C1C1C", "#5C4033"]


def analyze_creature_heuristic(filename: str, image_bytes: bytes | None, hint: str | None = None) -> CreatureProfile:
    """Fast local fallback analyzer when Cloud/Colab VLM is unavailable."""
    probe = f"{hint or ''} {filename}".lower()
    matched = CREATURE_PRESETS["eagle"]
    for key, preset in CREATURE_PRESETS.items():
        if key in probe:
            matched = preset
            break

    palette = extract_dominant_palette(image_bytes)
    return CreatureProfile(
        name=matched["name"],
        category=matched["category"],
        confidence=0.94,
        traits=list(matched["traits"]),
        palette=palette,
        texture_style=matched["texture_style"],
    )


def build_sd_prompt(creature: CreatureProfile, chassis_id: str) -> str:
    return (
        f"futuristic {chassis_id.replace('chassis_', '').replace('_', ' ')} inspired by a {creature.name}, "
        f"{', '.join(creature.traits)} styling, {creature.texture_style} finish, "
        f"primary color {creature.palette[0]}, automotive studio lighting, photorealistic, 8k"
    )


def dispatch_generation_job(creature_name: str, prompt: str, job_type: str) -> AIJobResponse:
    """Route generation to live Colab tunnel when online; otherwise fail-safe to pre-generated cache."""
    job_id = f"job_{uuid4().hex[:10]}"
    now = datetime.now(timezone.utc)
    slug = creature_name.lower().split()[-1] if creature_name else "eagle"

    if colab_state.is_colab_online():
        # Live Colab GPU endpoint available (async worker calls colab_state.sd_endpoint)
        job = AIJobResponse(
            id=job_id,
            job_type=job_type,
            status="queued",
            result_url=None,
            fallback_used=False,
            route_used="colab",
            created_at=now,
        )
    else:
        # Instant fail-safe fallback from Supabase pre-generated cache
        asset_ext = "glb" if job_type == "ornament_3d" else "webp"
        bucket = "3d-assets/ornaments" if job_type == "ornament_3d" else "concept-art/fallback"
        job = AIJobResponse(
            id=job_id,
            job_type=job_type,
            status="failed_fallback",
            result_url=f"/{bucket}/{slug}.{asset_ext}",
            fallback_used=True,
            route_used="fallback_cache",
            created_at=now,
        )

    ai_jobs_store[job_id] = job
    return job
