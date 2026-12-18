from __future__ import annotations

from datetime import datetime, timezone
from io import BytesIO
from uuid import uuid4

from PIL import Image

from app.core.config import settings
from app.models.schemas import AIJobResponse, CreatureProfile
from app.services.supabase_client import supabase_client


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
    "fox": {
        "name": "Arctic White Fox",
        "category": "mammal",
        "traits": ["agile", "high_speed", "predator"],
        "texture_style": "pearl_frost_metallic",
    },
    "白狐": {
        "name": "Arctic White Fox",
        "category": "mammal",
        "traits": ["agile", "high_speed", "predator"],
        "texture_style": "pearl_frost_metallic",
    },
    "狐": {
        "name": "Arctic White Fox",
        "category": "mammal",
        "traits": ["agile", "high_speed", "predator"],
        "texture_style": "pearl_frost_metallic",
    },
    "wolf": {
        "name": "Silver Timber Wolf",
        "category": "mammal",
        "traits": ["predator", "agile", "high_speed"],
        "texture_style": "satin_silver",
    },
    "tiger": {
        "name": "Bengal Tiger",
        "category": "mammal",
        "traits": ["predator", "high_speed", "agile"],
        "texture_style": "striped_amber",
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
        st = {
            "sd_endpoint": self.sd_endpoint,
            "vlm_endpoint": self.vlm_endpoint,
            "last_heartbeat": self.last_heartbeat.isoformat(),
            "force_fallback": self.force_fallback,
            "colab_online": not self.force_fallback and bool(self.sd_endpoint or self.vlm_endpoint),
        }
        if supabase_client.enabled:
            try:
                supabase_client.save_colab_settings(
                    {
                        "sd_endpoint": self.sd_endpoint,
                        "vlm_endpoint": self.vlm_endpoint,
                        "last_heartbeat": st["last_heartbeat"],
                        "force_fallback": self.force_fallback,
                    }
                )
            except Exception:
                pass
        return st

    def _sync_from_supabase(self) -> None:
        if not supabase_client.enabled:
            return
        try:
            remote = supabase_client.get_colab_settings()
        except Exception:
            return
        if not remote:
            return
        self.sd_endpoint = remote.get("sd_endpoint") or self.sd_endpoint
        self.vlm_endpoint = remote.get("vlm_endpoint") or self.vlm_endpoint
        self.force_fallback = bool(remote.get("force_fallback", False))
        hb = remote.get("last_heartbeat")
        if hb:
            try:
                self.last_heartbeat = datetime.fromisoformat(hb)
            except ValueError:
                pass

    def is_colab_online(self) -> bool:
        self._sync_from_supabase()
        if self.force_fallback or not self.last_heartbeat or not (self.sd_endpoint or self.vlm_endpoint):
            return False
        age = (datetime.now(timezone.utc) - self.last_heartbeat).total_seconds()
        return age <= settings.colab_heartbeat_ttl_seconds

    def status(self) -> dict:
        online = self.is_colab_online()
        return {
            "sd_endpoint": self.sd_endpoint,
            "vlm_endpoint": self.vlm_endpoint,
            "last_heartbeat": self.last_heartbeat.isoformat() if self.last_heartbeat else None,
            "force_fallback": self.force_fallback,
            "colab_online": online,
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
        return [
            f"#{raw_palette[i]:02X}{raw_palette[i + 1]:02X}{raw_palette[i + 2]:02X}"
            for i in range(0, 9, 3)
        ]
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


def persist_creature_upload(
    user_id: str,
    filename: str,
    image_bytes: bytes,
    content_type: str,
    creature: CreatureProfile,
) -> str:
    """Upload creature image to Supabase Storage and record row in public.creature_uploads when enabled."""
    if not supabase_client.enabled:
        return f"upl_{uuid4().hex[:10]}"

    ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else "png"
    object_path = f"{user_id}/{uuid4().hex}.{ext}"
    image_url = supabase_client.upload_storage_object(
        bucket="creature-uploads",
        object_path=object_path,
        data=image_bytes,
        content_type=content_type or "image/png",
    )
    rows = supabase_client.insert(
        "creature_uploads",
        {
            "user_id": user_id,
            "image_url": image_url,
            "creature_name": creature.name,
            "category": creature.category,
            "traits": creature.traits,
            "palette": creature.palette,
            "vlm_raw_json": creature.model_dump(),
        },
    )
    return str(rows[0]["id"])


def build_sd_prompt(creature: CreatureProfile, chassis_id: str) -> str:
    return (
        f"futuristic {chassis_id.replace('chassis_', '').replace('_', ' ')} inspired by a {creature.name}, "
        f"{', '.join(creature.traits)} styling, {creature.texture_style} finish, "
        f"primary color {creature.palette[0]}, automotive studio lighting, photorealistic, 8k"
    )


def dispatch_generation_job(
    user_id: str,
    creature_name: str,
    prompt: str,
    job_type: str,
    upload_id: str | None = None,
) -> AIJobResponse:
    """Route generation to live Colab tunnel when online; otherwise fail-safe to pre-generated cache."""
    now = datetime.now(timezone.utc)
    slug = creature_name.lower().split()[-1] if creature_name else "eagle"
    online = colab_state.is_colab_online()

    if online:
        status_val = "queued"
        result_url = None
        fallback_used = False
        route_used = "colab"
    else:
        asset_ext = "glb" if job_type == "ornament_3d" else "webp"
        bucket = "3d-assets/ornaments" if job_type == "ornament_3d" else "concept-art/fallback"
        status_val = "failed_fallback"
        result_url = f"/{bucket}/{slug}.{asset_ext}"
        fallback_used = True
        route_used = "fallback_cache"

    if supabase_client.enabled:
        rows = supabase_client.insert(
            "ai_jobs",
            {
                "user_id": user_id,
                "upload_id": upload_id,
                "job_type": job_type,
                "prompt": prompt,
                "status": status_val,
                "result_url": result_url,
                "fallback_used": fallback_used,
            },
        )
        job_id = str(rows[0]["id"])
    else:
        job_id = f"job_{uuid4().hex[:10]}"

    job = AIJobResponse(
        id=job_id,
        job_type=job_type,
        status=status_val,  # type: ignore[arg-type]
        result_url=result_url,
        fallback_used=fallback_used,
        route_used=route_used,  # type: ignore[arg-type]
        created_at=now,
    )
    ai_jobs_store[job_id] = job
    return job
