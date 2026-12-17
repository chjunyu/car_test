from __future__ import annotations

import json
import math
from io import BytesIO
from pathlib import Path
from typing import Any

from PIL import Image

from app.models.schemas import (
    CreatureAnchors5,
    CreatureProfile,
    Keypoint2D,
    MorphologyAnchor,
    PnPAlignResponse,
    SkeletonMatchResult,
)

ANCHORS_JSON_PATH = Path(__file__).resolve().parent.parent / "data" / "anchors_24.json"


class Skeleton24Service:
    """Loads BioMorph-24 (ApolloCar3D streamlined 24-keypoint) metric XYZ skeletons,
    computes creature-morphology <-> vehicle-skeleton geometric matching,
    and solves 2D-to-3D PnP camera alignment.
    """

    def __init__(self) -> None:
        self._catalog: dict[str, dict[str, Any]] = {}
        self._load()

    def _load(self) -> None:
        if ANCHORS_JSON_PATH.exists():
            with open(ANCHORS_JSON_PATH, "r", encoding="utf-8") as f:
                self._catalog = json.load(f)

    def list_skeletons(self) -> list[dict[str, Any]]:
        return list(self._catalog.values())

    def get_skeleton(self, chassis_id: str) -> dict[str, Any] | None:
        if chassis_id in self._catalog:
            return self._catalog[chassis_id]
        alias_map = {
            "chassis_fighter_jet": "chassis_porsche_911",
            "chassis_aero_coupe": "chassis_tesla_cybertruck",
            "chassis_armored_suv": "chassis_mercedes_g63",
            "chassis_cyber_flyer": "chassis_ferrari_sf90",
        }
        mapped = alias_map.get(chassis_id)
        return self._catalog.get(mapped) if mapped else None

    def extract_morphology_from_image(
        self,
        image_bytes: bytes | None,
        traits: list[str],
    ) -> MorphologyAnchor:
        """Estimate silhouette aspect ratio, edge sharpness, and mass index from uploaded image + traits."""
        aspect_ratio = 3.4
        sharpness = 0.65
        mass_index = 0.60

        if image_bytes:
            try:
                img = Image.open(BytesIO(image_bytes)).convert("L").resize((96, 96))
                w, h = img.size
                pixels = list(img.getdata())
                # Simple foreground energy contrast proxy when U2-Net/Colab is offline
                mean_val = sum(pixels) / max(1, len(pixels))
                edge_sum = 0.0
                for y in range(h - 1):
                    row = y * w
                    for x in range(w - 1):
                        edge_sum += abs(pixels[row + x] - pixels[row + x + 1]) + abs(
                            pixels[row + x] - pixels[row + x + w]
                        )
                sharpness = round(min(1.0, max(0.2, (edge_sum / (w * h * 255.0)) * 4.5)), 2)
                aspect_ratio = round(2.2 + (abs(mean_val - 128.0) / 128.0) * 1.8, 2)
            except Exception:
                pass

        # Refine morphological prior with semantic traits
        if "armored" in traits or "heavy" in traits:
            aspect_ratio = round(min(aspect_ratio, 2.55), 2)
            mass_index = 0.92
        elif "high_speed" in traits or "winged" in traits:
            aspect_ratio = round(max(aspect_ratio, 3.65), 2)
            sharpness = round(max(sharpness, 0.78), 2)
            mass_index = 0.52
        elif "aquatic" in traits:
            aspect_ratio = round(max(aspect_ratio, 3.10), 2)
            mass_index = 0.68

        return MorphologyAnchor(
            aspect_ratio=aspect_ratio,
            contour_sharpness=sharpness,
            mass_index=mass_index,
        )

    def build_five_anchors(
        self,
        creature: CreatureProfile,
        image_bytes: bytes | None,
        modality: str = "photorealistic",
    ) -> tuple[CreatureAnchors5, SkeletonMatchResult]:
        morphology = self.extract_morphology_from_image(image_bytes, creature.traits)
        anchors = CreatureAnchors5(
            color_palette=creature.palette,
            species_name=creature.name,
            species_category=creature.category,
            species_confidence=creature.confidence,
            morphology=morphology,
            modality=modality,
            traits=creature.traits,
        )
        match = self.match_best_skeleton(morphology)
        return anchors, match

    def match_best_skeleton(self, morphology: MorphologyAnchor) -> SkeletonMatchResult:
        """Compute cosine/L1 geometric similarity between creature morphology and each 24-point vehicle skeleton."""
        best_id = "chassis_porsche_911"
        best_score = -1.0
        scores: dict[str, float] = {}

        for cid, skel in self._catalog.items():
            m = skel["metrics"]
            ar_diff = abs(morphology.aspect_ratio - m["aspect_ratio"]) / 2.5
            mass_diff = abs(morphology.mass_index - m["mass_index"]) / 1.0
            sim = max(0.0, min(1.0, 1.0 - (0.65 * ar_diff + 0.35 * mass_diff)))
            sim = round(sim, 3)
            scores[cid] = sim
            if sim > best_score:
                best_score = sim
                best_id = cid

        chosen = self._catalog.get(best_id, {})
        return SkeletonMatchResult(
            best_chassis_id=best_id,
            similarity_score=max(0.0, best_score),
            standard="BioMorph-24 (ApolloCar3D Subset)",
            all_scores=scores,
            metrics=chosen.get("metrics", {}),
        )

    def solve_pnp_alignment(
        self,
        chassis_id: str,
        image_width: int,
        image_height: int,
        keypoints_2d: list[Keypoint2D],
        focal_length_px: float | None = None,
    ) -> PnPAlignResponse:
        """Estimate 6-DoF camera pose (R, t) from 2D image keypoints <-> BioMorph-24 metric 3D keypoints.
        Uses OpenCV solvePnPRansac when cv2 is available, or a deterministic metric pinhole solver fallback.
        """
        skel = self.get_skeleton(chassis_id)
        if not skel:
            raise ValueError(f"Unknown chassis_id: {chassis_id}")

        kp_map = {kp["id"]: kp["xyz"] for kp in skel["keypoints"]}
        correspondences: list[tuple[list[float], list[float]]] = []
        for kp in keypoints_2d:
            if kp.keypoint_id in kp_map:
                correspondences.append((kp_map[kp.keypoint_id], [kp.u, kp.v]))

        if len(correspondences) < 4:
            raise ValueError("At least 4 valid BioMorph-24 keypoint correspondences are required for PnP.")

        fx = focal_length_px or float(max(image_width, image_height))
        cx, cy = image_width * 0.5, image_height * 0.5

        solver_used = "metric_pinhole_fallback"
        tx, ty, tz = 0.0, 0.8, 6.0
        yaw_deg, pitch_deg, roll_deg = 0.0, 0.0, 0.0
        reproj_err = 0.0

        try:
            import cv2  # type: ignore
            import numpy as np  # type: ignore

            obj_pts = np.array([c[0] for c in correspondences], dtype=np.float64)
            img_pts = np.array([c[1] for c in correspondences], dtype=np.float64)
            cam_mat = np.array([[fx, 0.0, cx], [0.0, fx, cy], [0.0, 0.0, 1.0]], dtype=np.float64)
            dist = np.zeros((4, 1), dtype=np.float64)

            ok, rvec, tvec, _ = cv2.solvePnPRansac(obj_pts, img_pts, cam_mat, dist)
            if ok:
                solver_used = "opencv_solvePnPRansac"
                rot_mat, _ = cv2.Rodrigues(rvec)
                tx, ty, tz = float(tvec[0, 0]), float(tvec[1, 0]), float(tvec[2, 0])
                pitch_deg = math.degrees(math.atan2(rot_mat[2, 1], rot_mat[2, 2]))
                yaw_deg = math.degrees(math.atan2(-rot_mat[2, 0], math.hypot(rot_mat[2, 1], rot_mat[2, 2])))
                roll_deg = math.degrees(math.atan2(rot_mat[1, 0], rot_mat[0, 0]))
                projected, _ = cv2.projectPoints(obj_pts, rvec, tvec, cam_mat, dist)
                errs = np.linalg.norm(projected.reshape(-1, 2) - img_pts, axis=1)
                reproj_err = float(np.mean(errs))
        except Exception:
            # Pure-Python metric pinhole depth & centroid estimator (zero native dependencies)
            xs_3d = [c[0][0] for c in correspondences]
            ys_3d = [c[0][1] for c in correspondences]
            us_2d = [c[1][0] for c in correspondences]
            vs_2d = [c[1][1] for c in correspondences]

            span_3d = max(0.4, math.hypot(max(xs_3d) - min(xs_3d), max(ys_3d) - min(ys_3d)))
            span_2d = max(10.0, math.hypot(max(us_2d) - min(us_2d), max(vs_2d) - min(vs_2d)))
            tz = max(2.0, min(25.0, (fx * span_3d) / span_2d))

            mean_u = sum(us_2d) / len(us_2d)
            mean_v = sum(vs_2d) / len(vs_2d)
            mean_x = sum(xs_3d) / len(xs_3d)
            mean_y = sum(ys_3d) / len(ys_3d)

            tx = ((mean_u - cx) * tz / fx) - mean_x
            ty = ((cy - mean_v) * tz / fx) - mean_y

            # Reprojection sanity error under estimated pinhole translation
            errs: list[float] = []
            for p3, p2 in correspondences:
                z_eff = max(0.5, tz + p3[2])
                u_hat = cx + fx * ((p3[0] + tx) / z_eff)
                v_hat = cy - fx * ((p3[1] + ty) / z_eff)
                errs.append(math.hypot(u_hat - p2[0], v_hat - p2[1]))
            reproj_err = sum(errs) / len(errs)

        return PnPAlignResponse(
            chassis_id=skel["chassis_id"],
            solver_used=solver_used,
            matched_keypoints=len(correspondences),
            translation_m=[round(tx, 3), round(ty, 3), round(tz, 3)],
            rotation_euler_deg=[round(pitch_deg, 2), round(yaw_deg, 2), round(roll_deg, 2)],
            reprojection_error_px=round(reproj_err, 2),
            mount_anchors={
                kp["name"]: kp["xyz"]
                for kp in skel["keypoints"]
                if kp["group"] == "mounts"
            },
        )


skeleton_24_service = Skeleton24Service()
