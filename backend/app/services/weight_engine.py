from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone

from app.models.schemas import AeroMetrics, PaintConfig, VehicleConfig, VehiclePartsSelection, WeightEntry
from app.services.supabase_client import supabase_client


@dataclass
class PartMeta:
    id: str
    part_type: str
    name: str
    base_price: float
    drag_delta: float
    downforce_delta: float


DEFAULT_PARTS: dict[str, PartMeta] = {
    "chassis_porsche_911": PartMeta("chassis_porsche_911", "chassis", "Porsche 911 GT3 RS", 24000, 0.27, 220),
    "chassis_lamborghini_aventador": PartMeta("chassis_lamborghini_aventador", "chassis", "Lamborghini Aventador SVJ", 36000, 0.25, 250),
    "chassis_ferrari_sf90": PartMeta("chassis_ferrari_sf90", "chassis", "Ferrari SF90 Stradale", 38000, 0.24, 240),
    "chassis_mercedes_g63": PartMeta("chassis_mercedes_g63", "chassis", "Mercedes-AMG G63", 28000, 0.44, 90),
    "chassis_tesla_cybertruck": PartMeta("chassis_tesla_cybertruck", "chassis", "Tesla Cybertruck", 26000, 0.34, 130),
    "chassis_aero_coupe": PartMeta("chassis_aero_coupe", "chassis", "Apex Aero Coupe", 12000, 0.28, 120),
    "chassis_fighter_jet": PartMeta("chassis_fighter_jet", "chassis", "SkyTalon Fighter Concept", 18500, 0.22, 210),
    "chassis_armored_suv": PartMeta("chassis_armored_suv", "chassis", "Rhino Armored SUV", 16000, 0.42, 80),
    "chassis_cyber_flyer": PartMeta("chassis_cyber_flyer", "chassis", "Draco Hover Flyer", 22000, 0.24, 190),
    "wheel_turbine_01": PartMeta("wheel_turbine_01", "wheel", 'Aero Turbine 20"', 1200, -0.01, 15),
    "wheel_offroad_01": PartMeta("wheel_offroad_01", "wheel", 'Heavy Knobby 22"', 1500, 0.03, 5),
    "wheel_blade_02": PartMeta("wheel_blade_02", "wheel", 'SharkFin Forged 21"', 1800, -0.02, 20),
    "spoiler_wing_sharp_02": PartMeta("spoiler_wing_sharp_02", "spoiler", "Talon Carbon Wing", 1400, 0.02, 95),
    "spoiler_ducktail_01": PartMeta("spoiler_ducktail_01", "spoiler", "Streamline Ducktail", 850, -0.01, 40),
    "spoiler_fin_dorsal": PartMeta("spoiler_fin_dorsal", "spoiler", "Predator Dorsal Fin", 1600, 0.01, 75),
    "light_hawk_led_01": PartMeta("light_hawk_led_01", "headlight", "HawkEye Matrix LED", 900, 0.0, 0),
    "light_plasma_fang": PartMeta("light_plasma_fang", "headlight", "DragonFang Plasma Bar", 1300, 0.0, 0),
    "kit_aero_carbon_01": PartMeta("kit_aero_carbon_01", "bodykit", "Carbon Widebody Kit", 3200, -0.02, 65),
    "kit_heavy_plates_01": PartMeta("kit_heavy_plates_01", "bodykit", "Reinforced Armor Plates", 4100, 0.04, 25),
}


class WeightEngine:
    """Human-in-the-Loop (HITL) trait-to-vehicle scoring & online weight optimizer.

    Persists to Supabase `public.trait_vehicle_weights` when configured; otherwise uses in-memory store.
    """

    LEARNING_RATE: float = 0.08
    MIN_WEIGHT: float = -5.0
    MAX_WEIGHT: float = 5.0

    def __init__(self) -> None:
        self._next_id = 1
        self._weights: list[WeightEntry] = []
        self._seed_defaults()

    def _seed_defaults(self) -> None:
        seeds = [
            ("winged", "chassis_fighter_jet", 2.4),
            ("high_speed", "chassis_aero_coupe", 2.1),
            ("high_speed", "chassis_fighter_jet", 1.9),
            ("aquatic", "chassis_aero_coupe", 2.2),
            ("armored", "chassis_armored_suv", 2.8),
            ("heavy", "chassis_armored_suv", 2.3),
            ("mythical", "chassis_cyber_flyer", 2.6),
            ("predator", "spoiler_wing_sharp_02", 1.8),
            ("aquatic", "spoiler_fin_dorsal", 2.0),
            ("agile", "spoiler_ducktail_01", 1.6),
            ("armored", "kit_heavy_plates_01", 2.5),
            ("high_speed", "kit_aero_carbon_01", 2.0),
            ("predator", "light_hawk_led_01", 1.7),
            ("mythical", "light_plasma_fang", 2.1),
            ("armored", "wheel_offroad_01", 2.2),
            ("aquatic", "wheel_blade_02", 2.0),
            ("high_speed", "wheel_turbine_01", 1.9),
        ]
        for trait_key, part_id, weight in seeds:
            self._weights.append(
                WeightEntry(
                    id=self._next_id,
                    trait_key=trait_key,
                    part_id=part_id,
                    weight=weight,
                    sample_count=10,
                    is_locked=False,
                )
            )
            self._next_id += 1

    def list_weights(self) -> list[WeightEntry]:
        if supabase_client.enabled:
            rows = supabase_client.select(
                "trait_vehicle_weights",
                {"select": "id,trait_key,part_id,weight,sample_count,is_locked", "order": "id.asc"},
            )
            return [WeightEntry(**row) for row in rows]
        return list(self._weights)

    def _find_entry(self, weights: list[WeightEntry], trait_key: str, part_id: str) -> WeightEntry | None:
        for entry in weights:
            if entry.trait_key == trait_key and entry.part_id == part_id:
                return entry
        return None

    def _best_part_for_type(self, weights: list[WeightEntry], part_type: str, traits: list[str]) -> str:
        candidates = [p.id for p in DEFAULT_PARTS.values() if p.part_type == part_type]
        best_id = candidates[0]
        best_score = float("-inf")
        for part_id in candidates:
            score = sum(
                entry.weight
                for entry in weights
                if entry.part_id == part_id and entry.trait_key in traits
            )
            if score > best_score:
                best_score = score
                best_id = part_id
        return best_id

    def recommend(self, traits: list[str], palette: list[str]) -> tuple[VehicleConfig, AeroMetrics, float]:
        weights = self.list_weights()
        chassis_id = self._best_part_for_type(weights, "chassis", traits)
        wheel_id = self._best_part_for_type(weights, "wheel", traits)
        spoiler_id = self._best_part_for_type(weights, "spoiler", traits)
        headlight_id = self._best_part_for_type(weights, "headlight", traits)
        bodykit_id = self._best_part_for_type(weights, "bodykit", traits)

        primary = palette[0] if len(palette) > 0 else "#D4AF37"
        secondary = palette[1] if len(palette) > 1 else "#1C1C1C"

        config = VehicleConfig(
            chassis_id=chassis_id,
            parts=VehiclePartsSelection(
                wheel=wheel_id,
                spoiler=spoiler_id,
                headlight=headlight_id,
                bodykit=bodykit_id,
            ),
            paint=PaintConfig(primary_hex=primary, secondary_hex=secondary),
            suspension_offset=-0.02 if "high_speed" in traits else 0.02 if "armored" in traits else 0.0,
        )

        selected_ids = [chassis_id, wheel_id, spoiler_id, headlight_id, bodykit_id]
        aero = self.compute_aero(selected_ids)
        price = sum(DEFAULT_PARTS[pid].base_price for pid in selected_ids if pid in DEFAULT_PARTS)
        return config, aero, price

    def compute_aero(self, part_ids: list[str]) -> AeroMetrics:
        cd = round(max(0.18, sum(DEFAULT_PARTS[p].drag_delta for p in part_ids if p in DEFAULT_PARTS)), 3)
        downforce = round(max(0.0, sum(DEFAULT_PARTS[p].downforce_delta for p in part_ids if p in DEFAULT_PARTS)), 1)
        if cd <= 0.25 and downforce >= 250:
            grade = "S"
        elif cd <= 0.30 and downforce >= 180:
            grade = "A"
        elif cd <= 0.38:
            grade = "B"
        else:
            grade = "C"
        return AeroMetrics(drag_coefficient=cd, downforce_newtons=downforce, aero_grade=grade)

    def apply_user_rating(self, traits: list[str], part_ids: list[str], rating: int) -> list[WeightEntry]:
        """Update unlocked weights using W_new = clip(W_old + lr * delta, -5, 5)."""
        delta = (rating - 3) / 2.0
        updated: list[WeightEntry] = []
        current_weights = self.list_weights()

        for trait in traits:
            for part_id in part_ids:
                if part_id not in DEFAULT_PARTS:
                    continue
                entry = self._find_entry(current_weights, trait, part_id)
                if entry is None:
                    new_w = max(self.MIN_WEIGHT, min(self.MAX_WEIGHT, round(self.LEARNING_RATE * delta, 4)))
                    if supabase_client.enabled:
                        rows = supabase_client.upsert(
                            "trait_vehicle_weights",
                            {
                                "trait_key": trait,
                                "part_id": part_id,
                                "weight": new_w,
                                "sample_count": 1,
                                "is_locked": False,
                                "updated_at": datetime.now(timezone.utc).isoformat(),
                            },
                            on_conflict="trait_key,part_id",
                        )
                        if rows:
                            updated.append(WeightEntry(**rows[0]))
                    else:
                        new_entry = WeightEntry(
                            id=self._next_id,
                            trait_key=trait,
                            part_id=part_id,
                            weight=new_w,
                            sample_count=1,
                            is_locked=False,
                        )
                        self._next_id += 1
                        self._weights.append(new_entry)
                        updated.append(new_entry)
                elif not entry.is_locked:
                    new_w = round(max(self.MIN_WEIGHT, min(self.MAX_WEIGHT, entry.weight + self.LEARNING_RATE * delta)), 4)
                    if supabase_client.enabled:
                        rows = supabase_client.update(
                            "trait_vehicle_weights",
                            {"id": f"eq.{entry.id}"},
                            {
                                "weight": new_w,
                                "sample_count": entry.sample_count + 1,
                                "updated_at": datetime.now(timezone.utc).isoformat(),
                            },
                        )
                        if rows:
                            updated.append(WeightEntry(**rows[0]))
                    else:
                        entry.weight = new_w
                        entry.sample_count += 1
                        updated.append(entry)
        return updated

    def admin_update_weight(self, weight_id: int, weight: float | None, is_locked: bool | None) -> WeightEntry | None:
        if supabase_client.enabled:
            patch: dict[str, object] = {"updated_at": datetime.now(timezone.utc).isoformat()}
            if weight is not None:
                patch["weight"] = round(max(self.MIN_WEIGHT, min(self.MAX_WEIGHT, weight)), 4)
            if is_locked is not None:
                patch["is_locked"] = is_locked
            rows = supabase_client.update("trait_vehicle_weights", {"id": f"eq.{weight_id}"}, patch)
            return WeightEntry(**rows[0]) if rows else None

        for entry in self._weights:
            if entry.id == weight_id:
                if weight is not None:
                    entry.weight = round(max(self.MIN_WEIGHT, min(self.MAX_WEIGHT, weight)), 4)
                if is_locked is not None:
                    entry.is_locked = is_locked
                return entry
        return None


weight_engine = WeightEngine()
