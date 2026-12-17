#!/usr/bin/env python3
"""Generate 5 distinct, multi-part glTF 2.0 binary (.glb) car models for BioMorph Garage.

Brands / Silhouettes:
1. Porsche 911 GT3 RS       -> porsche_911_gt3.glb
2. Lamborghini Aventador    -> lamborghini_aventador.glb
3. Ferrari SF90 Stradale    -> ferrari_sf90.glb
4. Mercedes-AMG G63         -> mercedes_g63.glb
5. Tesla Cybertruck         -> tesla_cybertruck.glb

Each .glb contains named mesh nodes (BodyPaint, GlassCabin, Headlights, Taillights,
Wheels, TrimDark, DoorLeft, DoorRight, Spoiler) compatible with Three.js GLTFLoader,
Godot 4 GlbRuntimeLoader, and Blender.
"""

from __future__ import annotations

import json
import math
import os
import struct
from typing import Any


def _cross(a: tuple[float, float, float], b: tuple[float, float, float]) -> tuple[float, float, float]:
    return (
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    )


def _sub(a: tuple[float, float, float], b: tuple[float, float, float]) -> tuple[float, float, float]:
    return (a[0] - b[0], a[1] - b[1], a[2] - b[2])


def _norm(v: tuple[float, float, float]) -> tuple[float, float, float]:
    length = math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2])
    if length < 1e-9:
        return (0.0, 1.0, 0.0)
    return (v[0] / length, v[1] / length, v[2] / length)


class MeshBuilder:
    def __init__(self) -> None:
        self.positions: list[tuple[float, float, float]] = []
        self.normals: list[tuple[float, float, float]] = []
        self.indices: list[int] = []

    def add_tri(
        self,
        a: tuple[float, float, float],
        b: tuple[float, float, float],
        c: tuple[float, float, float],
    ) -> None:
        n = _norm(_cross(_sub(b, a), _sub(c, a)))
        base = len(self.positions)
        self.positions.extend([a, b, c])
        self.normals.extend([n, n, n])
        self.indices.extend([base, base + 1, base + 2])

    def add_quad(
        self,
        a: tuple[float, float, float],
        b: tuple[float, float, float],
        c: tuple[float, float, float],
        d: tuple[float, float, float],
    ) -> None:
        self.add_tri(a, b, c)
        self.add_tri(a, c, d)

    def add_box(
        self,
        cx: float,
        cy: float,
        cz: float,
        sx: float,
        sy: float,
        sz: float,
    ) -> None:
        hx, hy, hz = sx * 0.5, sy * 0.5, sz * 0.5
        v000 = (cx - hx, cy - hy, cz - hz)
        v100 = (cx + hx, cy - hy, cz - hz)
        v110 = (cx + hx, cy + hy, cz - hz)
        v010 = (cx - hx, cy + hy, cz - hz)
        v001 = (cx - hx, cy - hy, cz + hz)
        v101 = (cx + hx, cy - hy, cz + hz)
        v111 = (cx + hx, cy + hy, cz + hz)
        v011 = (cx - hx, cy + hy, cz + hz)
        # +Z front, -Z back, +X right, -X left, +Y top, -Y bottom
        self.add_quad(v001, v101, v111, v011)
        self.add_quad(v100, v000, v010, v110)
        self.add_quad(v101, v100, v110, v111)
        self.add_quad(v000, v001, v011, v010)
        self.add_quad(v011, v111, v110, v010)
        self.add_quad(v000, v100, v101, v001)

    def add_lofted_profile(
        self,
        sections: list[tuple[float, float, float, float, float]],
    ) -> None:
        """Loft a smooth symmetric car body along Z.
        Each section: (z, y_bottom, y_top, half_width_bottom, half_width_top).
        """
        rings: list[list[tuple[float, float, float]]] = []
        for z, yb, yt, wb, wt in sections:
            ym = yb + (yt - yb) * 0.55
            wm = max(wb, wt) * 1.03
            # 6-point cross-section (CCW when looking from +Z toward -Z)
            rings.append([
                (-wb, yb, z),
                (wb, yb, z),
                (wm, ym, z),
                (wt, yt, z),
                (-wt, yt, z),
                (-wm, ym, z),
            ])

        for i in range(len(rings) - 1):
            r0 = rings[i]
            r1 = rings[i + 1]
            n = len(r0)
            for j in range(n):
                jn = (j + 1) % n
                self.add_quad(r0[j], r0[jn], r1[jn], r1[j])

        # Cap back (first ring) and front (last ring)
        r_first = rings[0]
        for j in range(1, len(r_first) - 1):
            self.add_tri(r_first[0], r_first[j + 1], r_first[j])

        r_last = rings[-1]
        for j in range(1, len(r_last) - 1):
            self.add_tri(r_last[0], r_last[j], r_last[j + 1])

    def add_wheel(self, cx: float, cy: float, cz: float, radius: float, width: float, segs: int = 20) -> None:
        hw = width * 0.5
        for i in range(segs):
            a0 = (2.0 * math.pi * i) / segs
            a1 = (2.0 * math.pi * (i + 1)) / segs
            y0, z0 = cy + radius * math.cos(a0), cz + radius * math.sin(a0)
            y1, z1 = cy + radius * math.cos(a1), cz + radius * math.sin(a1)
            # Outer tread
            self.add_quad((cx - hw, y0, z0), (cx + hw, y0, z0), (cx + hw, y1, z1), (cx - hw, y1, z1))
            # Left cap (-X) & right cap (+X)
            self.add_tri((cx - hw, cy, cz), (cx - hw, y0, z0), (cx - hw, y1, z1))
            self.add_tri((cx + hw, cy, cz), (cx + hw, y1, z1), (cx + hw, y0, z0))


def hex_to_rgba(hex_str: str, alpha: float = 1.0) -> list[float]:
    h = hex_str.lstrip("#")
    return [int(h[0:2], 16) / 255.0, int(h[2:4], 16) / 255.0, int(h[4:6], 16) / 255.0, alpha]


def write_glb(
    out_path: str,
    parts: list[dict[str, Any]],
) -> None:
    """Serialize named MeshBuilder parts with PBR materials into a valid glTF 2.0 .glb binary."""
    bin_blob = bytearray()
    buffer_views: list[dict[str, Any]] = []
    accessors: list[dict[str, Any]] = []
    materials: list[dict[str, Any]] = []
    meshes: list[dict[str, Any]] = []
    nodes: list[dict[str, Any]] = []

    def append_bytes(data: bytes, target: int | None = None) -> int:
        while len(bin_blob) % 4 != 0:
            bin_blob.append(0)
        offset = len(bin_blob)
        bin_blob.extend(data)
        bv: dict[str, Any] = {"buffer": 0, "byteOffset": offset, "byteLength": len(data)}
        if target is not None:
            bv["target"] = target
        idx = len(buffer_views)
        buffer_views.append(bv)
        return idx

    for idx, part in enumerate(parts):
        mb: MeshBuilder = part["mesh"]
        if not mb.positions:
            continue

        pos_bytes = bytearray()
        min_v = [float("inf"), float("inf"), float("inf")]
        max_v = [float("-inf"), float("-inf"), float("-inf")]
        for x, y, z in mb.positions:
            pos_bytes.extend(struct.pack("<fff", x, y, z))
            min_v[0], min_v[1], min_v[2] = min(min_v[0], x), min(min_v[1], y), min(min_v[2], z)
            max_v[0], max_v[1], max_v[2] = max(max_v[0], x), max(max_v[1], y), max(max_v[2], z)

        norm_bytes = bytearray()
        for nx, ny, nz in mb.normals:
            norm_bytes.extend(struct.pack("<fff", nx, ny, nz))

        idx_bytes = bytearray()
        for i_val in mb.indices:
            idx_bytes.extend(struct.pack("<I", i_val))

        bv_pos = append_bytes(bytes(pos_bytes), 34962)
        bv_norm = append_bytes(bytes(norm_bytes), 34962)
        bv_idx = append_bytes(bytes(idx_bytes), 34963)

        acc_pos = len(accessors)
        accessors.append({
            "bufferView": bv_pos,
            "componentType": 5126,
            "count": len(mb.positions),
            "type": "VEC3",
            "min": min_v,
            "max": max_v,
        })
        acc_norm = len(accessors)
        accessors.append({
            "bufferView": bv_norm,
            "componentType": 5126,
            "count": len(mb.normals),
            "type": "VEC3",
        })
        acc_idx = len(accessors)
        accessors.append({
            "bufferView": bv_idx,
            "componentType": 5125,
            "count": len(mb.indices),
            "type": "SCALAR",
        })

        mat_def: dict[str, Any] = {
            "name": f"Mat_{part['name']}",
            "pbrMetallicRoughness": {
                "baseColorFactor": part["color"],
                "metallicFactor": part.get("metallic", 0.5),
                "roughnessFactor": part.get("roughness", 0.35),
            },
        }
        if "emissive" in part:
            mat_def["emissiveFactor"] = part["emissive"]
        if part["color"][3] < 1.0:
            mat_def["alphaMode"] = "BLEND"

        mat_idx = len(materials)
        materials.append(mat_def)

        mesh_idx = len(meshes)
        meshes.append({
            "name": part["name"],
            "primitives": [{
                "attributes": {"POSITION": acc_pos, "NORMAL": acc_norm},
                "indices": acc_idx,
                "material": mat_idx,
            }],
        })

        node_def: dict[str, Any] = {"name": part["name"], "mesh": mesh_idx}
        if "translation" in part:
            node_def["translation"] = part["translation"]
        nodes.append(node_def)

    while len(bin_blob) % 4 != 0:
        bin_blob.append(0)

    gltf: dict[str, Any] = {
        "asset": {"version": "2.0", "generator": "BioMorph Garage Car Generator v1.1"},
        "scene": 0,
        "scenes": [{"name": "VehicleScene", "nodes": list(range(len(nodes)))}],
        "nodes": nodes,
        "meshes": meshes,
        "materials": materials,
        "accessors": accessors,
        "bufferViews": buffer_views,
        "buffers": [{"byteLength": len(bin_blob)}],
    }

    json_bytes = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    while len(json_bytes) % 4 != 0:
        json_bytes += b" "

    total_len = 12 + 8 + len(json_bytes) + 8 + len(bin_blob)
    header = struct.pack("<III", 0x46546C67, 2, total_len)
    chunk0 = struct.pack("<II", len(json_bytes), 0x4E4F534A) + json_bytes
    chunk1 = struct.pack("<II", len(bin_blob), 0x004E4942) + bytes(bin_blob)

    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    with open(out_path, "wb") as f:
        f.write(header + chunk0 + chunk1)


def build_car(spec: dict[str, Any]) -> list[dict[str, Any]]:
    body = MeshBuilder()
    body.add_lofted_profile(spec["body_sections"])

    cabin = MeshBuilder()
    cabin.add_lofted_profile(spec["cabin_sections"])

    wheels = MeshBuilder()
    rims = MeshBuilder()
    wr = spec["wheel_radius"]
    ww = spec["wheel_width"]
    wx = spec["wheel_track"]
    for wz in (spec["wheel_z_front"], spec["wheel_z_rear"]):
        for sx in (-wx, wx):
            wheels.add_wheel(sx, wr, wz, wr, ww)
            rims.add_wheel(sx + (0.02 if sx > 0 else -0.02), wr, wz, wr * 0.62, ww * 0.92, segs=12)

    trim = MeshBuilder()
    # Front splitter, rear diffuser & side skirts
    trim.add_box(0.0, spec["splitter_y"], spec["front_z"] - 0.08, spec["width"] * 0.96, 0.06, 0.35)
    trim.add_box(0.0, spec["splitter_y"] + 0.02, spec["rear_z"] + 0.1, spec["width"] * 0.92, 0.14, 0.38)
    for sx in (-spec["width"] * 0.49, spec["width"] * 0.49):
        trim.add_box(sx, spec["splitter_y"] + 0.03, 0.0, 0.08, 0.08, abs(spec["wheel_z_front"] - spec["wheel_z_rear"]) * 0.72)

    if spec.get("spare_tire"):
        wheels.add_wheel(0.0, 1.05, spec["rear_z"] - 0.16, 0.38, 0.24)

    headlights = MeshBuilder()
    if spec.get("lightbar"):
        headlights.add_box(0.0, spec["headlight_y"], spec["front_z"] - 0.02, spec["width"] * 0.88, 0.07, 0.08)
    else:
        for sx in (-spec["width"] * 0.36, spec["width"] * 0.36):
            headlights.add_box(sx, spec["headlight_y"], spec["front_z"] - 0.05, 0.34, 0.11, 0.12)

    taillights = MeshBuilder()
    taillights.add_box(0.0, spec["taillight_y"], spec["rear_z"] + 0.03, spec["width"] * 0.84, 0.08, 0.08)

    spoiler = MeshBuilder()
    if spec.get("spoiler"):
        sy = spec["spoiler_y"]
        sz = spec["rear_z"] + 0.2
        spoiler.add_box(0.0, sy, sz, spec["width"] * 0.94, 0.06, 0.30)
        for sx in (-0.48, 0.48):
            spoiler.add_box(sx, sy - 0.16, sz + 0.04, 0.06, 0.30, 0.18)

    # Doors built around local pivot (hinge at z=0, extending to -door_len)
    door_len = spec.get("door_len", 1.05)
    door_h = spec.get("door_h", 0.50)
    door_l = MeshBuilder()
    door_l.add_box(-0.02, 0.0, -door_len * 0.5, 0.07, door_h, door_len)
    door_r = MeshBuilder()
    door_r.add_box(0.02, 0.0, -door_len * 0.5, 0.07, door_h, door_len)

    hx = spec["width"] * 0.50
    hy = spec["door_y"]
    hz = spec["door_hinge_z"]

    parts = [
        {"name": "BodyPaint", "mesh": body, "color": hex_to_rgba(spec["default_hex"]), "metallic": spec["metallic"], "roughness": spec["roughness"]},
        {"name": "GlassCabin", "mesh": cabin, "color": [0.06, 0.09, 0.14, 0.88], "metallic": 0.9, "roughness": 0.08},
        {"name": "Wheels", "mesh": wheels, "color": [0.09, 0.10, 0.12, 1.0], "metallic": 0.1, "roughness": 0.82},
        {"name": "Rims", "mesh": rims, "color": [0.78, 0.80, 0.84, 1.0], "metallic": 0.92, "roughness": 0.18},
        {"name": "TrimDark", "mesh": trim, "color": [0.10, 0.11, 0.13, 1.0], "metallic": 0.3, "roughness": 0.55},
        {"name": "Headlights", "mesh": headlights, "color": [0.95, 0.98, 1.0, 1.0], "emissive": [0.85, 0.92, 1.0], "metallic": 0.1, "roughness": 0.1},
        {"name": "Taillights", "mesh": taillights, "color": [0.95, 0.12, 0.15, 1.0], "emissive": [0.9, 0.08, 0.08], "metallic": 0.1, "roughness": 0.15},
        {"name": "DoorLeft", "mesh": door_l, "color": hex_to_rgba(spec["default_hex"]), "metallic": spec["metallic"], "roughness": spec["roughness"], "translation": [-hx, hy, hz]},
        {"name": "DoorRight", "mesh": door_r, "color": hex_to_rgba(spec["default_hex"]), "metallic": spec["metallic"], "roughness": spec["roughness"], "translation": [hx, hy, hz]},
    ]
    if spec.get("spoiler"):
        parts.append({"name": "Spoiler", "mesh": spoiler, "color": [0.10, 0.11, 0.13, 1.0], "metallic": 0.45, "roughness": 0.35})
    return parts


CAR_SPECS: dict[str, dict[str, Any]] = {
    # 1. Porsche 911 GT3 RS — Curved fastback sports coupe + big GT3 swan-neck wing
    "porsche_911_gt3": {
        "default_hex": "#D4AF37",
        "metallic": 0.85,
        "roughness": 0.22,
        "width": 1.90,
        "front_z": 2.25,
        "rear_z": -2.25,
        "wheel_radius": 0.35,
        "wheel_width": 0.28,
        "wheel_track": 0.84,
        "wheel_z_front": 1.32,
        "wheel_z_rear": -1.26,
        "splitter_y": 0.20,
        "headlight_y": 0.64,
        "taillight_y": 0.76,
        "spoiler": True,
        "spoiler_y": 1.24,
        "door_y": 0.60,
        "door_hinge_z": 0.62,
        "body_sections": [
            (-2.25, 0.30, 0.82, 0.88, 0.82),
            (-1.55, 0.22, 0.94, 0.96, 0.88),
            (-0.55, 0.20, 0.92, 0.94, 0.86),
            (0.75,  0.20, 0.84, 0.92, 0.84),
            (1.65,  0.22, 0.70, 0.88, 0.78),
            (2.25,  0.24, 0.50, 0.76, 0.62),
        ],
        "cabin_sections": [
            (-1.45, 0.88, 1.00, 0.74, 0.58),
            (-0.45, 0.88, 1.28, 0.76, 0.62),
            (0.35,  0.84, 1.26, 0.74, 0.60),
            (1.05,  0.76, 0.86, 0.70, 0.58),
        ],
    },
    # 2. Lamborghini Aventador SVJ — Ultra-low razor wedge supercar
    "lamborghini_aventador": {
        "default_hex": "#F59E0B",
        "metallic": 0.88,
        "roughness": 0.18,
        "width": 2.04,
        "front_z": 2.40,
        "rear_z": -2.35,
        "wheel_radius": 0.35,
        "wheel_width": 0.30,
        "wheel_track": 0.90,
        "wheel_z_front": 1.38,
        "wheel_z_rear": -1.35,
        "splitter_y": 0.16,
        "headlight_y": 0.52,
        "taillight_y": 0.72,
        "spoiler": True,
        "spoiler_y": 1.12,
        "door_y": 0.52,
        "door_hinge_z": 0.70,
        "body_sections": [
            (-2.35, 0.24, 0.82, 0.98, 0.90),
            (-1.45, 0.18, 0.88, 1.02, 0.94),
            (0.00,  0.16, 0.82, 1.00, 0.92),
            (1.25,  0.17, 0.68, 0.96, 0.86),
            (2.00,  0.18, 0.48, 0.90, 0.76),
            (2.40,  0.20, 0.36, 0.80, 0.64),
        ],
        "cabin_sections": [
            (-1.25, 0.82, 0.98, 0.78, 0.58),
            (-0.20, 0.80, 1.14, 0.76, 0.58),
            (0.55,  0.72, 1.10, 0.72, 0.54),
            (1.35,  0.62, 0.70, 0.66, 0.52),
        ],
    },
    # 3. Ferrari SF90 Stradale — Sculpted Italian mid-engine hyper-coupe
    "ferrari_sf90": {
        "default_hex": "#DC2626",
        "metallic": 0.86,
        "roughness": 0.16,
        "width": 1.97,
        "front_z": 2.34,
        "rear_z": -2.30,
        "wheel_radius": 0.35,
        "wheel_width": 0.29,
        "wheel_track": 0.87,
        "wheel_z_front": 1.35,
        "wheel_z_rear": -1.30,
        "splitter_y": 0.18,
        "headlight_y": 0.56,
        "taillight_y": 0.74,
        "spoiler": False,
        "door_y": 0.56,
        "door_hinge_z": 0.66,
        "body_sections": [
            (-2.30, 0.26, 0.86, 0.92, 0.84),
            (-1.40, 0.20, 0.92, 0.99, 0.90),
            (-0.15, 0.18, 0.86, 0.95, 0.86),
            (1.05,  0.19, 0.74, 0.94, 0.84),
            (1.85,  0.20, 0.56, 0.88, 0.74),
            (2.34,  0.22, 0.42, 0.74, 0.58),
        ],
        "cabin_sections": [
            (-1.15, 0.86, 1.02, 0.72, 0.54),
            (-0.15, 0.84, 1.19, 0.74, 0.56),
            (0.50,  0.78, 1.16, 0.70, 0.54),
            (1.20,  0.68, 0.76, 0.64, 0.50),
        ],
    },
    # 4. Mercedes-AMG G63 — Iconic boxy armored luxury SUV + rear spare tire
    "mercedes_g63": {
        "default_hex": "#334155",
        "metallic": 0.72,
        "roughness": 0.30,
        "width": 1.98,
        "front_z": 2.35,
        "rear_z": -2.35,
        "wheel_radius": 0.44,
        "wheel_width": 0.30,
        "wheel_track": 0.88,
        "wheel_z_front": 1.42,
        "wheel_z_rear": -1.42,
        "splitter_y": 0.36,
        "headlight_y": 0.98,
        "taillight_y": 0.92,
        "spoiler": False,
        "spare_tire": True,
        "door_y": 0.88,
        "door_h": 0.62,
        "door_hinge_z": 0.75,
        "body_sections": [
            (-2.35, 0.42, 1.24, 0.96, 0.95),
            (-1.40, 0.38, 1.26, 0.99, 0.97),
            (0.90,  0.38, 1.24, 0.99, 0.97),
            (2.20,  0.40, 1.16, 0.96, 0.94),
            (2.35,  0.42, 1.12, 0.93, 0.90),
        ],
        "cabin_sections": [
            (-2.28, 1.24, 1.92, 0.92, 0.88),
            (-0.40, 1.24, 1.95, 0.92, 0.88),
            (0.68,  1.22, 1.92, 0.91, 0.86),
            (0.95,  1.18, 1.28, 0.91, 0.88),
        ],
    },
    # 5. Tesla Cybertruck — Stainless-steel triangular exoskeleton + full-width lightbar
    "tesla_cybertruck": {
        "default_hex": "#CBD5E1",
        "metallic": 0.95,
        "roughness": 0.22,
        "width": 2.06,
        "front_z": 2.65,
        "rear_z": -2.65,
        "wheel_radius": 0.45,
        "wheel_width": 0.32,
        "wheel_track": 0.91,
        "wheel_z_front": 1.65,
        "wheel_z_rear": -1.58,
        "splitter_y": 0.38,
        "headlight_y": 1.02,
        "taillight_y": 1.20,
        "lightbar": True,
        "spoiler": False,
        "door_y": 0.86,
        "door_h": 0.56,
        "door_hinge_z": 0.95,
        "body_sections": [
            (-2.65, 0.46, 1.32, 1.01, 0.96),
            (-0.80, 0.38, 1.26, 1.03, 0.98),
            (1.10,  0.38, 1.18, 1.03, 0.98),
            (2.45,  0.42, 1.02, 0.98, 0.92),
            (2.65,  0.45, 0.96, 0.94, 0.88),
        ],
        "cabin_sections": [
            (-2.55, 1.32, 1.34, 0.92, 0.88),
            (-0.10, 1.24, 1.84, 0.94, 0.74),
            (1.85,  1.06, 1.24, 0.92, 0.84),
        ],
    },
}


def compute_24_skeleton(slug: str, spec: dict[str, Any]) -> dict[str, Any]:
    """Compute exact metric BioMorph-24 (ApolloCar3D streamlined 24-point) XYZ keypoints in meters.
    Right-handed metric frame: +X right, +Y up (ground=0), +Z front.
    """
    brand_meta = {
        "porsche_911_gt3": ("chassis_porsche_911", "Porsche", "911 GT3 RS"),
        "lamborghini_aventador": ("chassis_lamborghini_aventador", "Lamborghini", "Aventador SVJ"),
        "ferrari_sf90": ("chassis_ferrari_sf90", "Ferrari", "SF90 Stradale"),
        "mercedes_g63": ("chassis_mercedes_g63", "Mercedes-AMG", "G63 G-Wagon"),
        "tesla_cybertruck": ("chassis_tesla_cybertruck", "Tesla", "Cybertruck"),
    }
    chassis_id, brand, model = brand_meta[slug]

    wx = spec["wheel_track"]
    wr = spec["wheel_radius"]
    zf = spec["wheel_z_front"]
    zr = spec["wheel_z_rear"]
    hw = spec["width"] * 0.5
    front_z = spec["front_z"]
    rear_z = spec["rear_z"]

    cab = spec["cabin_sections"]
    # Rear C-pillar (cab[0]), Mid B-pillar (cab[1]), Front A-pillar (cab[-2] or cab[-1])
    c_sec = cab[0]
    b_sec = cab[1]
    a_sec = cab[-2] if len(cab) >= 4 else cab[1]

    door_len = spec.get("door_len", 1.05)
    door_y = spec["door_y"]
    door_hinge_z = spec["door_hinge_z"]
    door_latch_z = round(door_hinge_z - door_len, 3)

    mirror_x = round(hw + 0.14, 3)
    mirror_y = round(door_y + 0.34, 3)
    mirror_z = round(door_hinge_z - 0.08, 3)

    hood_z = round(front_z - 0.32, 3)
    hood_y = round(spec["body_sections"][-2][2] + 0.02, 3)
    roof_y = round(max(s[2] for s in cab), 3)
    spoiler_y = round(spec.get("spoiler_y", spec["body_sections"][0][2] + 0.08), 3)

    def r3(x: float, y: float, z: float) -> list[float]:
        return [round(x, 3), round(y, 3), round(z, 3)]

    keypoints = [
        # 1. Four Wheel Centers (KP01 - KP04)
        {"id": "KP01", "name": "wheel_fl_center", "group": "wheels", "xyz": r3(-wx, wr, zf)},
        {"id": "KP02", "name": "wheel_fr_center", "group": "wheels", "xyz": r3(wx, wr, zf)},
        {"id": "KP03", "name": "wheel_rl_center", "group": "wheels", "xyz": r3(-wx, wr, zr)},
        {"id": "KP04", "name": "wheel_rr_center", "group": "wheels", "xyz": r3(wx, wr, zr)},
        # 2. A/B/C Pillar Tops (KP05 - KP10)
        {"id": "KP05", "name": "a_pillar_l_top", "group": "pillars", "xyz": r3(-a_sec[4], a_sec[2], a_sec[0])},
        {"id": "KP06", "name": "a_pillar_r_top", "group": "pillars", "xyz": r3(a_sec[4], a_sec[2], a_sec[0])},
        {"id": "KP07", "name": "b_pillar_l_top", "group": "pillars", "xyz": r3(-b_sec[4], b_sec[2], b_sec[0])},
        {"id": "KP08", "name": "b_pillar_r_top", "group": "pillars", "xyz": r3(b_sec[4], b_sec[2], b_sec[0])},
        {"id": "KP09", "name": "c_pillar_l_top", "group": "pillars", "xyz": r3(-c_sec[4], c_sec[2], c_sec[0])},
        {"id": "KP10", "name": "c_pillar_r_top", "group": "pillars", "xyz": r3(c_sec[4], c_sec[2], c_sec[0])},
        # 3. Headlights & Taillights (KP11 - KP14)
        {"id": "KP11", "name": "headlight_l_center", "group": "lights", "xyz": r3(-spec["width"] * 0.36, spec["headlight_y"], front_z - 0.04)},
        {"id": "KP12", "name": "headlight_r_center", "group": "lights", "xyz": r3(spec["width"] * 0.36, spec["headlight_y"], front_z - 0.04)},
        {"id": "KP13", "name": "taillight_l_center", "group": "lights", "xyz": r3(-spec["width"] * 0.34, spec["taillight_y"], rear_z + 0.04)},
        {"id": "KP14", "name": "taillight_r_center", "group": "lights", "xyz": r3(spec["width"] * 0.34, spec["taillight_y"], rear_z + 0.04)},
        # 4. Side Mirror Extreme Width Tips (KP15 - KP16)
        {"id": "KP15", "name": "mirror_l_tip", "group": "mirrors", "xyz": r3(-mirror_x, mirror_y, mirror_z)},
        {"id": "KP16", "name": "mirror_r_tip", "group": "mirrors", "xyz": r3(mirror_x, mirror_y, mirror_z)},
        # 5. Door Hinges & Latches (KP17 - KP20)
        {"id": "KP17", "name": "door_l_hinge", "group": "doors", "xyz": r3(-hw, door_y, door_hinge_z)},
        {"id": "KP18", "name": "door_l_latch", "group": "doors", "xyz": r3(-hw, door_y, door_latch_z)},
        {"id": "KP19", "name": "door_r_hinge", "group": "doors", "xyz": r3(hw, door_y, door_hinge_z)},
        {"id": "KP20", "name": "door_r_latch", "group": "doors", "xyz": r3(hw, door_y, door_latch_z)},
        # 6. Modular & AI Ornament Mount Anchors (KP21 - KP24)
        {"id": "KP21", "name": "hood_ornament_mount", "group": "mounts", "xyz": r3(0.0, hood_y, hood_z)},
        {"id": "KP22", "name": "roof_center", "group": "mounts", "xyz": r3(0.0, roof_y, b_sec[0])},
        {"id": "KP23", "name": "spoiler_mount_center", "group": "mounts", "xyz": r3(0.0, spoiler_y, rear_z + 0.20)},
        {"id": "KP24", "name": "front_splitter_center", "group": "mounts", "xyz": r3(0.0, spec["splitter_y"], front_z - 0.05)},
    ]

    length_m = round(front_z - rear_z, 3)
    wheelbase_m = round(zf - zr, 3)
    track_width_m = round(wx * 2.0, 3)
    mirror_width_m = round(mirror_x * 2.0, 3)
    dz_ac = max(0.1, abs(a_sec[0] - c_sec[0]))
    dy_ac = abs(b_sec[2] - c_sec[2])
    roof_rake_deg = round(math.degrees(math.atan2(dy_ac, dz_ac)), 1)
    aspect_ratio = round(length_m / max(0.5, roof_y), 2)
    mass_index = round((roof_y * spec["width"]) / 4.2, 2)

    return {
        "chassis_id": chassis_id,
        "slug": slug,
        "brand": brand,
        "model": model,
        "standard": "BioMorph-24 (ApolloCar3D Subset)",
        "unit": "meters",
        "metrics": {
            "length_m": length_m,
            "body_width_m": round(spec["width"], 3),
            "mirror_width_m": mirror_width_m,
            "roof_height_m": roof_y,
            "wheelbase_m": wheelbase_m,
            "track_width_m": track_width_m,
            "door_length_m": round(door_len, 3),
            "roof_rake_deg": roof_rake_deg,
            "aspect_ratio": aspect_ratio,
            "mass_index": mass_index,
        },
        "keypoints": keypoints,
    }


def main() -> None:
    web_dir = "/home/antigravity/biomorph-garage/web/public/assets/cars"
    godot_dir = "/home/antigravity/biomorph-garage/godot-garage/assets/cars"
    backend_data_dir = "/home/antigravity/biomorph-garage/backend/app/data"
    os.makedirs(backend_data_dir, exist_ok=True)

    skeletons_catalog: dict[str, Any] = {}

    for slug, spec in CAR_SPECS.items():
        parts = build_car(spec)
        for out_root in (web_dir, godot_dir):
            out_file = os.path.join(out_root, f"{slug}.glb")
            write_glb(out_file, parts)
        skel = compute_24_skeleton(slug, spec)
        skeletons_catalog[skel["chassis_id"]] = skel
        size_kb = os.path.getsize(os.path.join(web_dir, f"{slug}.glb")) / 1024.0
        print(f"Generated {slug}.glb ({size_kb:.1f} KB) + 24 keypoints (aspect={skel['metrics']['aspect_ratio']})")

    for target_dir in (web_dir, godot_dir, backend_data_dir):
        out_json = os.path.join(target_dir, "anchors_24.json")
        with open(out_json, "w", encoding="utf-8") as f:
            json.dump(skeletons_catalog, f, indent=2)
    print(f"Exported BioMorph-24 anchors_24.json for {len(skeletons_catalog)} vehicles.")


if __name__ == "__main__":
    main()
