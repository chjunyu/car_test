#!/usr/bin/env python3
"""Generate 5 distinct, 30-part detachable glTF 2.0 binary (.glb) car models +
BioMorph-24 (ApolloCar3D-24) metric skeletons + detachable_parts.json registry.

Every car exports 30 individually addressable 3D meshes grouped into 4 zones:
1. Front End:  part_hood, part_grille, part_front_bumper, part_headlights, part_windshield, part_front_splitter
2. Side Body:  part_fenders, part_door_left, part_door_right, part_door_handles, part_side_skirts,
               part_side_mirrors, part_pillars, part_side_windows, part_wheels, part_rims,
               part_brake_calipers, part_fuel_door
3. Rear End:   part_trunk_lid, part_taillights, part_rear_bumper, part_rear_diffuser,
               part_exhaust_tips, part_rear_windshield, part_spoiler, part_license_plate
4. Roof/Floor: part_roof_panel, part_sunroof, part_shark_fin, part_roof_rails, part_underbody
"""

from __future__ import annotations

import json
import math
import os
import struct
from typing import Any


DETACHABLE_PARTS_REGISTRY: list[dict[str, Any]] = [
    # 1. Front End (车头部分)
    {"id": "part_hood", "zone": "front", "label_zh": "引擎盖", "label_en": "Hood / Bonnet", "explode_vec": [0.0, 0.85, 0.55], "anchor_kp": "KP21", "paintable": True},
    {"id": "part_grille", "zone": "front", "label_zh": "进气格栅 / 中网", "label_en": "Front Grille & Logo", "explode_vec": [0.0, 0.05, 1.15], "anchor_kp": "KP24", "paintable": False},
    {"id": "part_front_bumper", "zone": "front", "label_zh": "前保险杠", "label_en": "Front Bumper", "explode_vec": [0.0, -0.10, 1.05], "anchor_kp": "KP24", "paintable": True},
    {"id": "part_headlights", "zone": "front", "label_zh": "前大灯 / DRL / 雾灯", "label_en": "Headlights & DRL", "explode_vec": [0.0, 0.25, 1.25], "anchor_kp": "KP11", "paintable": False},
    {"id": "part_windshield", "zone": "front", "label_zh": "前挡风玻璃 + 雨刮器", "label_en": "Windshield & Wipers", "explode_vec": [0.0, 0.95, 0.45], "anchor_kp": "KP05", "paintable": False},
    {"id": "part_front_splitter", "zone": "front", "label_zh": "前唇 / 下扰流板", "label_en": "Front Lip / Splitter", "explode_vec": [0.0, -0.35, 1.20], "anchor_kp": "KP24", "paintable": False},
    # 2. Side Body (车身侧面)
    {"id": "part_fenders", "zone": "side", "label_zh": "前后翼子板 / 叶子板", "label_en": "Front & Rear Fenders", "explode_vec": [0.0, 0.20, 0.0], "anchor_kp": "KP01", "paintable": True},
    {"id": "part_door_left", "zone": "side", "label_zh": "左侧车门", "label_en": "Left Door", "explode_vec": [-0.95, 0.0, 0.0], "anchor_kp": "KP17", "paintable": True},
    {"id": "part_door_right", "zone": "side", "label_zh": "右侧车门", "label_en": "Right Door", "explode_vec": [0.95, 0.0, 0.0], "anchor_kp": "KP19", "paintable": True},
    {"id": "part_door_handles", "zone": "side", "label_zh": "门把手", "label_en": "Door Handles", "explode_vec": [0.0, 0.08, 0.0], "anchor_kp": "KP18", "paintable": False},
    {"id": "part_side_skirts", "zone": "side", "label_zh": "侧裙", "label_en": "Side Skirts", "explode_vec": [0.0, -0.38, 0.0], "anchor_kp": "KP01", "paintable": False},
    {"id": "part_side_mirrors", "zone": "side", "label_zh": "后视镜（含转向灯）", "label_en": "Side Mirrors", "explode_vec": [0.0, 0.45, 0.35], "anchor_kp": "KP15", "paintable": True},
    {"id": "part_pillars", "zone": "side", "label_zh": "A / B / C 柱框架", "label_en": "A / B / C Pillars", "explode_vec": [0.0, 0.72, 0.0], "anchor_kp": "KP07", "paintable": True},
    {"id": "part_side_windows", "zone": "side", "label_zh": "侧车窗与三角窗", "label_en": "Side & Quarter Windows", "explode_vec": [0.0, 0.60, 0.0], "anchor_kp": "KP07", "paintable": False},
    {"id": "part_wheels", "zone": "side", "label_zh": "轮胎", "label_en": "Tires", "explode_vec": [0.0, -0.30, 0.0], "anchor_kp": "KP01", "paintable": False},
    {"id": "part_rims", "zone": "side", "label_zh": "轮毂", "label_en": "Alloy Rims", "explode_vec": [0.0, -0.30, 0.0], "anchor_kp": "KP01", "paintable": False},
    {"id": "part_brake_calipers", "zone": "side", "label_zh": "刹车卡钳 / 刹车盘", "label_en": "Brake Calipers & Discs", "explode_vec": [0.0, -0.22, 0.0], "anchor_kp": "KP01", "paintable": False},
    {"id": "part_fuel_door", "zone": "side", "label_zh": "加油口 / 充电口盖", "label_en": "Fuel / Charging Port", "explode_vec": [0.55, 0.12, -0.25], "anchor_kp": "KP04", "paintable": True},
    # 3. Rear End (车尾部分)
    {"id": "part_trunk_lid", "zone": "rear", "label_zh": "后备箱盖 / 尾门", "label_en": "Trunk Lid / Tailgate", "explode_vec": [0.0, 0.75, -0.70], "anchor_kp": "KP23", "paintable": True},
    {"id": "part_taillights", "zone": "rear", "label_zh": "尾灯 / 刹车灯 / 倒车灯", "label_en": "Taillights & Brake Bar", "explode_vec": [0.0, 0.25, -1.15], "anchor_kp": "KP13", "paintable": False},
    {"id": "part_rear_bumper", "zone": "rear", "label_zh": "后保险杠", "label_en": "Rear Bumper", "explode_vec": [0.0, -0.10, -1.05], "anchor_kp": "KP13", "paintable": True},
    {"id": "part_rear_diffuser", "zone": "rear", "label_zh": "后扩散器（导流鳍片）", "label_en": "Rear Diffuser", "explode_vec": [0.0, -0.36, -1.25], "anchor_kp": "KP13", "paintable": False},
    {"id": "part_exhaust_tips", "zone": "rear", "label_zh": "排气管 / 尾喉", "label_en": "Exhaust Pipes / Tips", "explode_vec": [0.0, -0.30, -1.40], "anchor_kp": "KP13", "paintable": False},
    {"id": "part_rear_windshield", "zone": "rear", "label_zh": "后挡风玻璃", "label_en": "Rear Windshield", "explode_vec": [0.0, 0.88, -0.55], "anchor_kp": "KP09", "paintable": False},
    {"id": "part_spoiler", "zone": "rear", "label_zh": "尾翼 / 扰流板", "label_en": "Rear Spoiler / Wing", "explode_vec": [0.0, 1.10, -0.95], "anchor_kp": "KP23", "paintable": False},
    {"id": "part_license_plate", "zone": "rear", "label_zh": "车牌架", "label_en": "License Plate Frame", "explode_vec": [0.0, -0.05, -1.30], "anchor_kp": "KP13", "paintable": False},
    # 4. Roof & Underbody (车顶与底部)
    {"id": "part_roof_panel", "zone": "roof_underbody", "label_zh": "车顶面板", "label_en": "Roof Panel", "explode_vec": [0.0, 1.15, 0.0], "anchor_kp": "KP22", "paintable": True},
    {"id": "part_sunroof", "zone": "roof_underbody", "label_zh": "天窗 / 全景天幕", "label_en": "Panoramic Sunroof", "explode_vec": [0.0, 1.42, 0.0], "anchor_kp": "KP22", "paintable": False},
    {"id": "part_shark_fin", "zone": "roof_underbody", "label_zh": "鲨鱼鳍天线", "label_en": "Shark Fin Antenna", "explode_vec": [0.0, 1.65, -0.20], "anchor_kp": "KP22", "paintable": False},
    {"id": "part_roof_rails", "zone": "roof_underbody", "label_zh": "车顶行李架", "label_en": "Roof Rails", "explode_vec": [0.0, 1.55, 0.0], "anchor_kp": "KP22", "paintable": False},
    {"id": "part_underbody", "zone": "roof_underbody", "label_zh": "底盘护板", "label_en": "Underbody Panel", "explode_vec": [0.0, -0.65, 0.0], "anchor_kp": "KP01", "paintable": False},
]


def _cross(a: tuple[float, float, float], b: tuple[float, float, float]) -> tuple[float, float, float]:
    return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])


def _sub(a: tuple[float, float, float], b: tuple[float, float, float]) -> tuple[float, float, float]:
    return (a[0] - b[0], a[1] - b[1], a[2] - b[2])


def _norm(v: tuple[float, float, float]) -> tuple[float, float, float]:
    length = math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2])
    return (0.0, 1.0, 0.0) if length < 1e-9 else (v[0] / length, v[1] / length, v[2] / length)


class MeshBuilder:
    def __init__(self) -> None:
        self.positions: list[tuple[float, float, float]] = []
        self.normals: list[tuple[float, float, float]] = []
        self.indices: list[int] = []

    def add_tri(self, a: tuple[float, float, float], b: tuple[float, float, float], c: tuple[float, float, float]) -> None:
        n = _norm(_cross(_sub(b, a), _sub(c, a)))
        base = len(self.positions)
        self.positions.extend([a, b, c])
        self.normals.extend([n, n, n])
        self.indices.extend([base, base + 1, base + 2])

    def add_quad(self, a: tuple[float, float, float], b: tuple[float, float, float], c: tuple[float, float, float], d: tuple[float, float, float]) -> None:
        self.add_tri(a, b, c)
        self.add_tri(a, c, d)

    def add_box(self, cx: float, cy: float, cz: float, sx: float, sy: float, sz: float) -> None:
        hx, hy, hz = sx * 0.5, sy * 0.5, sz * 0.5
        v000, v100, v110, v010 = (cx - hx, cy - hy, cz - hz), (cx + hx, cy - hy, cz - hz), (cx + hx, cy + hy, cz - hz), (cx - hx, cy + hy, cz - hz)
        v001, v101, v111, v011 = (cx - hx, cy - hy, cz + hz), (cx + hx, cy - hy, cz + hz), (cx + hx, cy + hy, cz + hz), (cx - hx, cy + hy, cz + hz)
        self.add_quad(v001, v101, v111, v011)
        self.add_quad(v100, v000, v010, v110)
        self.add_quad(v101, v100, v110, v111)
        self.add_quad(v000, v001, v011, v010)
        self.add_quad(v011, v111, v110, v010)
        self.add_quad(v000, v100, v101, v001)

    def add_lofted_profile(self, sections: list[tuple[float, float, float, float, float]]) -> None:
        rings: list[list[tuple[float, float, float]]] = []
        for z, yb, yt, wb, wt in sections:
            ym = yb + (yt - yb) * 0.55
            wm = max(wb, wt) * 1.02
            rings.append([(-wb, yb, z), (wb, yb, z), (wm, ym, z), (wt, yt, z), (-wt, yt, z), (-wm, ym, z)])
        for i in range(len(rings) - 1):
            r0, r1 = rings[i], rings[i + 1]
            for j in range(len(r0)):
                jn = (j + 1) % len(r0)
                self.add_quad(r0[j], r0[jn], r1[jn], r1[j])
        for j in range(1, len(rings[0]) - 1):
            self.add_tri(rings[0][0], rings[0][j + 1], rings[0][j])
        for j in range(1, len(rings[-1]) - 1):
            self.add_tri(rings[-1][0], rings[-1][j], rings[-1][j + 1])

    def add_wheel(self, cx: float, cy: float, cz: float, radius: float, width: float, segs: int = 18) -> None:
        hw = width * 0.5
        for i in range(segs):
            a0, a1 = (2.0 * math.pi * i) / segs, (2.0 * math.pi * (i + 1)) / segs
            y0, z0 = cy + radius * math.cos(a0), cz + radius * math.sin(a0)
            y1, z1 = cy + radius * math.cos(a1), cz + radius * math.sin(a1)
            self.add_quad((cx - hw, y0, z0), (cx + hw, y0, z0), (cx + hw, y1, z1), (cx - hw, y1, z1))
            self.add_tri((cx - hw, cy, cz), (cx - hw, y0, z0), (cx - hw, y1, z1))
            self.add_tri((cx + hw, cy, cz), (cx + hw, y1, z1), (cx + hw, y0, z0))


def hex_to_rgba(hex_str: str, alpha: float = 1.0) -> list[float]:
    h = hex_str.lstrip("#")
    return [int(h[0:2], 16) / 255.0, int(h[2:4], 16) / 255.0, int(h[4:6], 16) / 255.0, alpha]


def write_glb(out_path: str, parts: list[dict[str, Any]]) -> None:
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

    for part in parts:
        mb: MeshBuilder = part["mesh"]
        if not mb.positions:
            continue
        pos_bytes, norm_bytes, idx_bytes = bytearray(), bytearray(), bytearray()
        min_v, max_v = [float("inf")] * 3, [float("-inf")] * 3
        for x, y, z in mb.positions:
            pos_bytes.extend(struct.pack("<fff", x, y, z))
            min_v[0], min_v[1], min_v[2] = min(min_v[0], x), min(min_v[1], y), min(min_v[2], z)
            max_v[0], max_v[1], max_v[2] = max(max_v[0], x), max(max_v[1], y), max(max_v[2], z)
        for nx, ny, nz in mb.normals:
            norm_bytes.extend(struct.pack("<fff", nx, ny, nz))
        for i_val in mb.indices:
            idx_bytes.extend(struct.pack("<I", i_val))

        bv_pos = append_bytes(bytes(pos_bytes), 34962)
        bv_norm = append_bytes(bytes(norm_bytes), 34962)
        bv_idx = append_bytes(bytes(idx_bytes), 34963)

        acc_pos = len(accessors)
        accessors.append({"bufferView": bv_pos, "componentType": 5126, "count": len(mb.positions), "type": "VEC3", "min": min_v, "max": max_v})
        acc_norm = len(accessors)
        accessors.append({"bufferView": bv_norm, "componentType": 5126, "count": len(mb.normals), "type": "VEC3"})
        acc_idx = len(accessors)
        accessors.append({"bufferView": bv_idx, "componentType": 5125, "count": len(mb.indices), "type": "SCALAR"})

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
        meshes.append({"name": part["name"], "primitives": [{"attributes": {"POSITION": acc_pos, "NORMAL": acc_norm}, "indices": acc_idx, "material": mat_idx}]})

        node_def: dict[str, Any] = {"name": part["name"], "mesh": mesh_idx}
        if "translation" in part:
            node_def["translation"] = part["translation"]
        nodes.append(node_def)

    while len(bin_blob) % 4 != 0:
        bin_blob.append(0)

    gltf = {
        "asset": {"version": "2.0", "generator": "BioMorph Garage 30-Part Detachable Car Generator v1.2"},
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


def build_detachable_car(spec: dict[str, Any]) -> list[dict[str, Any]]:
    """Construct all 30 individually detachable car sub-parts."""
    w = spec["width"]
    hw = w * 0.5
    fz, rz = spec["front_z"], spec["rear_z"]
    wr, ww, wx = spec["wheel_radius"], spec["wheel_width"], spec["wheel_track"]
    zf, zr = spec["wheel_z_front"], spec["wheel_z_rear"]
    body_top = spec["body_sections"][2][2]
    hood_y = spec["body_sections"][-2][2]
    cab = spec["cabin_sections"]
    roof_y = max(s[2] for s in cab)
    paint_rgba = hex_to_rgba(spec["default_hex"])
    m_met, m_rough = spec["metallic"], spec["roughness"]
    dark_trim = [0.10, 0.11, 0.13, 1.0]
    glass_rgba = [0.06, 0.09, 0.15, 0.85]
    chrome_rgba = [0.82, 0.84, 0.88, 1.0]

    # --- 1. FRONT END ---
    hood = MeshBuilder()
    hood_sections = [
        (z, max(yb + 0.12, yt - 0.14), yt + 0.032, wb * 0.78, wt * 0.80)
        for (z, yb, yt, wb, wt) in spec["body_sections"][-3:]
    ]
    hood.add_lofted_profile(hood_sections)

    grille = MeshBuilder()
    grille.add_box(0.0, spec["headlight_y"] - 0.08, fz + 0.01, w * 0.44, 0.24, 0.08)

    front_bumper = MeshBuilder()
    front_bumper.add_box(0.0, spec["splitter_y"] + 0.16, fz - 0.04, w * 0.96, 0.26, 0.26)

    headlights = MeshBuilder()
    if spec.get("lightbar"):
        headlights.add_box(0.0, spec["headlight_y"], fz + 0.01, w * 0.88, 0.08, 0.08)
    else:
        for sx in (-w * 0.35, w * 0.35):
            headlights.add_box(sx, spec["headlight_y"], fz - 0.02, 0.34, 0.12, 0.14)
            # DRL / Fog strip below
            headlights.add_box(sx, spec["headlight_y"] - 0.18, fz, 0.24, 0.05, 0.08)

    windshield = MeshBuilder()
    a_z = cab[-1][0]
    b_z = cab[-2][0]
    windshield.add_lofted_profile([
        (b_z, body_top + 0.02, roof_y - 0.02, cab[-2][3] * 0.96, cab[-2][4] * 0.96),
        (a_z, hood_y + 0.02, hood_y + 0.12, cab[-1][3] * 0.98, cab[-1][4] * 0.96),
    ])
    # Wipers at base of windshield
    windshield.add_box(-0.22, hood_y + 0.06, a_z + 0.04, 0.45, 0.03, 0.04)
    windshield.add_box(0.26, hood_y + 0.06, a_z + 0.04, 0.45, 0.03, 0.04)

    front_splitter = MeshBuilder()
    front_splitter.add_box(0.0, spec["splitter_y"], fz - 0.02, w * 0.98, 0.06, 0.36)

    # --- 2. SIDE BODY ---
    fenders = MeshBuilder()
    fenders.add_lofted_profile(spec["body_sections"])

    door_len = spec.get("door_len", 1.05)
    door_h = spec.get("door_h", 0.50)
    door_y = spec["door_y"]
    door_hz = spec["door_hinge_z"]
    door_l, door_r = MeshBuilder(), MeshBuilder()
    door_l.add_box(-0.02, 0.0, -door_len * 0.5, 0.08, door_h, door_len)
    door_r.add_box(0.02, 0.0, -door_len * 0.5, 0.08, door_h, door_len)

    door_handles = MeshBuilder()
    for sx in (-hw - 0.04, hw + 0.04):
        door_handles.add_box(sx, door_y + 0.12, door_hz - door_len * 0.78, 0.04, 0.04, 0.16)

    side_skirts = MeshBuilder()
    for sx in (-hw + 0.02, hw - 0.02):
        side_skirts.add_box(sx, spec["splitter_y"] + 0.03, 0.0, 0.10, 0.09, abs(zf - zr) * 0.74)

    side_mirrors = MeshBuilder()
    for sx in (-hw - 0.11, hw + 0.11):
        side_mirrors.add_box(sx, door_y + 0.34, door_hz - 0.08, 0.20, 0.11, 0.14)

    pillars = MeshBuilder()
    for s_idx, sec in enumerate(cab):
        for sx in (-sec[4], sec[4]):
            pillars.add_box(sx, (body_top + sec[2]) * 0.5, sec[0], 0.08, max(0.22, sec[2] - body_top), 0.12)

    side_windows = MeshBuilder()
    mid_z = (cab[0][0] + cab[-1][0]) * 0.5
    win_len = abs(cab[-1][0] - cab[0][0]) * 0.78
    for sx in (-cab[1][3] * 0.94, cab[1][3] * 0.94):
        side_windows.add_box(sx, (body_top + roof_y) * 0.5, mid_z, 0.05, max(0.22, (roof_y - body_top) * 0.72), win_len)

    wheels, rims, calipers = MeshBuilder(), MeshBuilder(), MeshBuilder()
    for wz in (zf, zr):
        for sx in (-wx, wx):
            wheels.add_wheel(sx, wr, wz, wr, ww)
            rims.add_wheel(sx + (0.025 if sx > 0 else -0.025), wr, wz, wr * 0.62, ww * 0.92, segs=12)
            calipers.add_box(sx + (0.03 if sx > 0 else -0.03), wr + 0.06, wz + 0.12, 0.08, 0.15, 0.10)

    fuel_door = MeshBuilder()
    fuel_door.add_box(hw + 0.01, door_y + 0.16, zr + 0.22, 0.03, 0.16, 0.18)

    # --- 3. REAR END ---
    trunk_lid = MeshBuilder()
    trunk_lid.add_box(0.0, spec["body_sections"][0][2] + 0.02, rz + 0.45, w * 0.76, 0.10, 0.75)

    taillights = MeshBuilder()
    taillights.add_box(0.0, spec["taillight_y"], rz - 0.01, w * 0.86, 0.09, 0.08)
    # High-mounted brake light
    taillights.add_box(0.0, roof_y - 0.04, cab[0][0] - 0.06, 0.48, 0.04, 0.06)

    rear_bumper = MeshBuilder()
    rear_bumper.add_box(0.0, spec["splitter_y"] + 0.18, rz + 0.04, w * 0.96, 0.28, 0.26)

    rear_diffuser = MeshBuilder()
    rear_diffuser.add_box(0.0, spec["splitter_y"] + 0.02, rz + 0.06, w * 0.88, 0.14, 0.34)
    for fx in (-0.42, -0.18, 0.18, 0.42):
        rear_diffuser.add_box(fx, spec["splitter_y"] + 0.02, rz - 0.06, 0.04, 0.14, 0.22)

    exhaust_tips = MeshBuilder()
    for ex in (-0.48, -0.32, 0.32, 0.48):
        exhaust_tips.add_box(ex, spec["splitter_y"] + 0.03, rz - 0.12, 0.09, 0.09, 0.22)

    rear_windshield = MeshBuilder()
    rear_windshield.add_lofted_profile([
        (cab[0][0], body_top + 0.02, cab[0][2], cab[0][3] * 0.94, cab[0][4] * 0.94),
        (cab[1][0], body_top + 0.04, roof_y - 0.02, cab[1][3] * 0.94, cab[1][4] * 0.94),
    ])

    spoiler = MeshBuilder()
    sy = spec.get("spoiler_y", spec["body_sections"][0][2] + 0.18)
    spoiler.add_box(0.0, sy, rz + 0.18, w * 0.94, 0.06, 0.30)
    for sx in (-0.46, 0.46):
        spoiler.add_box(sx, sy - 0.14, rz + 0.22, 0.06, 0.26, 0.16)

    license_plate = MeshBuilder()
    license_plate.add_box(0.0, spec["splitter_y"] + 0.20, rz - 0.09, 0.52, 0.12, 0.03)

    # --- 4. ROOF & UNDERBODY ---
    roof_panel = MeshBuilder()
    roof_panel.add_box(0.0, roof_y + 0.01, (cab[0][0] + cab[-2][0]) * 0.5, cab[1][4] * 1.92, 0.06, abs(cab[-2][0] - cab[0][0]) * 0.95)

    sunroof = MeshBuilder()
    sunroof.add_box(0.0, roof_y + 0.035, (cab[0][0] + cab[-2][0]) * 0.5, cab[1][4] * 1.35, 0.03, abs(cab[-2][0] - cab[0][0]) * 0.62)

    shark_fin = MeshBuilder()
    shark_fin.add_box(0.0, roof_y + 0.09, cab[0][0] + 0.22, 0.05, 0.12, 0.22)

    roof_rails = MeshBuilder()
    rail_len = abs(cab[-2][0] - cab[0][0]) * 0.88
    rail_z = (cab[0][0] + cab[-2][0]) * 0.5
    for sx in (-cab[1][4] * 0.86, cab[1][4] * 0.86):
        roof_rails.add_box(sx, roof_y + 0.08, rail_z, 0.06, 0.06, rail_len)

    underbody = MeshBuilder()
    underbody.add_box(0.0, spec["splitter_y"] - 0.02, 0.0, w * 0.84, 0.05, abs(fz - rz) * 0.82)

    return [
        # Front
        {"name": "part_hood", "mesh": hood, "color": paint_rgba, "metallic": m_met, "roughness": m_rough},
        {"name": "part_grille", "mesh": grille, "color": dark_trim, "metallic": 0.6, "roughness": 0.35},
        {"name": "part_front_bumper", "mesh": front_bumper, "color": paint_rgba, "metallic": m_met, "roughness": m_rough},
        {"name": "part_headlights", "mesh": headlights, "color": [0.95, 0.98, 1.0, 1.0], "emissive": [0.85, 0.92, 1.0], "metallic": 0.1, "roughness": 0.1},
        {"name": "part_windshield", "mesh": windshield, "color": glass_rgba, "metallic": 0.9, "roughness": 0.08},
        {"name": "part_front_splitter", "mesh": front_splitter, "color": dark_trim, "metallic": 0.4, "roughness": 0.4},
        # Side
        {"name": "part_fenders", "mesh": fenders, "color": paint_rgba, "metallic": m_met, "roughness": m_rough},
        {"name": "part_door_left", "mesh": door_l, "color": paint_rgba, "metallic": m_met, "roughness": m_rough, "translation": [-hw, door_y, door_hz]},
        {"name": "part_door_right", "mesh": door_r, "color": paint_rgba, "metallic": m_met, "roughness": m_rough, "translation": [hw, door_y, door_hz]},
        {"name": "part_door_handles", "mesh": door_handles, "color": chrome_rgba, "metallic": 0.92, "roughness": 0.18},
        {"name": "part_side_skirts", "mesh": side_skirts, "color": dark_trim, "metallic": 0.35, "roughness": 0.45},
        {"name": "part_side_mirrors", "mesh": side_mirrors, "color": paint_rgba, "metallic": m_met, "roughness": m_rough},
        {"name": "part_pillars", "mesh": pillars, "color": dark_trim, "metallic": 0.5, "roughness": 0.35},
        {"name": "part_side_windows", "mesh": side_windows, "color": glass_rgba, "metallic": 0.9, "roughness": 0.08},
        {"name": "part_wheels", "mesh": wheels, "color": [0.08, 0.09, 0.11, 1.0], "metallic": 0.1, "roughness": 0.85},
        {"name": "part_rims", "mesh": rims, "color": chrome_rgba, "metallic": 0.94, "roughness": 0.16},
        {"name": "part_brake_calipers", "mesh": calipers, "color": [0.92, 0.15, 0.15, 1.0], "metallic": 0.65, "roughness": 0.25},
        {"name": "part_fuel_door", "mesh": fuel_door, "color": paint_rgba, "metallic": m_met, "roughness": m_rough},
        # Rear
        {"name": "part_trunk_lid", "mesh": trunk_lid, "color": paint_rgba, "metallic": m_met, "roughness": m_rough},
        {"name": "part_taillights", "mesh": taillights, "color": [0.95, 0.12, 0.15, 1.0], "emissive": [0.9, 0.08, 0.08], "metallic": 0.1, "roughness": 0.15},
        {"name": "part_rear_bumper", "mesh": rear_bumper, "color": paint_rgba, "metallic": m_met, "roughness": m_rough},
        {"name": "part_rear_diffuser", "mesh": rear_diffuser, "color": dark_trim, "metallic": 0.4, "roughness": 0.45},
        {"name": "part_exhaust_tips", "mesh": exhaust_tips, "color": chrome_rgba, "metallic": 0.95, "roughness": 0.15},
        {"name": "part_rear_windshield", "mesh": rear_windshield, "color": glass_rgba, "metallic": 0.9, "roughness": 0.08},
        {"name": "part_spoiler", "mesh": spoiler, "color": dark_trim, "metallic": 0.45, "roughness": 0.35},
        {"name": "part_license_plate", "mesh": license_plate, "color": [0.94, 0.95, 0.97, 1.0], "metallic": 0.2, "roughness": 0.5},
        # Roof & Underbody
        {"name": "part_roof_panel", "mesh": roof_panel, "color": paint_rgba, "metallic": m_met, "roughness": m_rough},
        {"name": "part_sunroof", "mesh": sunroof, "color": [0.05, 0.08, 0.14, 0.88], "metallic": 0.92, "roughness": 0.06},
        {"name": "part_shark_fin", "mesh": shark_fin, "color": dark_trim, "metallic": 0.5, "roughness": 0.3},
        {"name": "part_roof_rails", "mesh": roof_rails, "color": chrome_rgba, "metallic": 0.85, "roughness": 0.25},
        {"name": "part_underbody", "mesh": underbody, "color": [0.07, 0.08, 0.10, 1.0], "metallic": 0.25, "roughness": 0.75},
    ]


CAR_SPECS: dict[str, dict[str, Any]] = {
    "porsche_911_gt3": {
        "default_hex": "#D4AF37", "metallic": 0.85, "roughness": 0.22, "width": 1.90,
        "front_z": 2.25, "rear_z": -2.25, "wheel_radius": 0.35, "wheel_width": 0.28, "wheel_track": 0.84,
        "wheel_z_front": 1.32, "wheel_z_rear": -1.26, "splitter_y": 0.20, "headlight_y": 0.64, "taillight_y": 0.76,
        "spoiler": True, "spoiler_y": 1.24, "door_y": 0.60, "door_hinge_z": 0.62,
        "body_sections": [
            (-2.25, 0.30, 0.82, 0.88, 0.82), (-1.55, 0.22, 0.94, 0.96, 0.88), (-0.55, 0.20, 0.92, 0.94, 0.86),
            (0.75, 0.20, 0.84, 0.92, 0.84), (1.65, 0.22, 0.70, 0.88, 0.78), (2.25, 0.24, 0.50, 0.76, 0.62),
        ],
        "cabin_sections": [
            (-1.45, 0.88, 1.00, 0.74, 0.58), (-0.45, 0.88, 1.28, 0.76, 0.62),
            (0.35, 0.84, 1.26, 0.74, 0.60), (1.05, 0.76, 0.86, 0.70, 0.58),
        ],
    },
    "lamborghini_aventador": {
        "default_hex": "#F59E0B", "metallic": 0.88, "roughness": 0.18, "width": 2.04,
        "front_z": 2.40, "rear_z": -2.35, "wheel_radius": 0.35, "wheel_width": 0.30, "wheel_track": 0.90,
        "wheel_z_front": 1.38, "wheel_z_rear": -1.35, "splitter_y": 0.16, "headlight_y": 0.52, "taillight_y": 0.72,
        "spoiler": True, "spoiler_y": 1.12, "door_y": 0.52, "door_hinge_z": 0.70,
        "body_sections": [
            (-2.35, 0.24, 0.82, 0.98, 0.90), (-1.45, 0.18, 0.88, 1.02, 0.94), (0.00, 0.16, 0.82, 1.00, 0.92),
            (1.25, 0.17, 0.68, 0.96, 0.86), (2.00, 0.18, 0.48, 0.90, 0.76), (2.40, 0.20, 0.36, 0.80, 0.64),
        ],
        "cabin_sections": [
            (-1.25, 0.82, 0.98, 0.78, 0.58), (-0.20, 0.80, 1.14, 0.76, 0.58),
            (0.55, 0.72, 1.10, 0.72, 0.54), (1.35, 0.62, 0.70, 0.66, 0.52),
        ],
    },
    "ferrari_sf90": {
        "default_hex": "#DC2626", "metallic": 0.86, "roughness": 0.16, "width": 1.97,
        "front_z": 2.34, "rear_z": -2.30, "wheel_radius": 0.35, "wheel_width": 0.29, "wheel_track": 0.87,
        "wheel_z_front": 1.35, "wheel_z_rear": -1.30, "splitter_y": 0.18, "headlight_y": 0.56, "taillight_y": 0.74,
        "spoiler": False, "spoiler_y": 1.06, "door_y": 0.56, "door_hinge_z": 0.66,
        "body_sections": [
            (-2.30, 0.26, 0.86, 0.92, 0.84), (-1.40, 0.20, 0.92, 0.99, 0.90), (-0.15, 0.18, 0.86, 0.95, 0.86),
            (1.05, 0.19, 0.74, 0.94, 0.84), (1.85, 0.20, 0.56, 0.88, 0.74), (2.34, 0.22, 0.42, 0.74, 0.58),
        ],
        "cabin_sections": [
            (-1.15, 0.86, 1.02, 0.72, 0.54), (-0.15, 0.84, 1.19, 0.74, 0.56),
            (0.50, 0.78, 1.16, 0.70, 0.54), (1.20, 0.68, 0.76, 0.64, 0.50),
        ],
    },
    "mercedes_g63": {
        "default_hex": "#334155", "metallic": 0.72, "roughness": 0.30, "width": 1.98,
        "front_z": 2.35, "rear_z": -2.35, "wheel_radius": 0.44, "wheel_width": 0.30, "wheel_track": 0.88,
        "wheel_z_front": 1.42, "wheel_z_rear": -1.42, "splitter_y": 0.36, "headlight_y": 0.98, "taillight_y": 0.92,
        "spoiler": False, "spoiler_y": 1.96, "door_y": 0.88, "door_h": 0.62, "door_hinge_z": 0.75,
        "body_sections": [
            (-2.35, 0.42, 1.24, 0.96, 0.95), (-1.40, 0.38, 1.26, 0.99, 0.97), (0.90, 0.38, 1.24, 0.99, 0.97),
            (2.20, 0.40, 1.16, 0.96, 0.94), (2.35, 0.42, 1.12, 0.93, 0.90),
        ],
        "cabin_sections": [
            (-2.28, 1.24, 1.92, 0.92, 0.88), (-0.40, 1.24, 1.95, 0.92, 0.88),
            (0.68, 1.22, 1.92, 0.91, 0.86), (0.95, 1.18, 1.28, 0.91, 0.88),
        ],
    },
    "tesla_cybertruck": {
        "default_hex": "#CBD5E1", "metallic": 0.95, "roughness": 0.22, "width": 2.06,
        "front_z": 2.65, "rear_z": -2.65, "wheel_radius": 0.45, "wheel_width": 0.32, "wheel_track": 0.91,
        "wheel_z_front": 1.65, "wheel_z_rear": -1.58, "splitter_y": 0.38, "headlight_y": 1.02, "taillight_y": 1.20,
        "lightbar": True, "spoiler": False, "spoiler_y": 1.38, "door_y": 0.86, "door_h": 0.56, "door_hinge_z": 0.95,
        "body_sections": [
            (-2.65, 0.46, 1.32, 1.01, 0.96), (-0.80, 0.38, 1.26, 1.03, 0.98), (1.10, 0.38, 1.18, 1.03, 0.98),
            (2.45, 0.42, 1.02, 0.98, 0.92), (2.65, 0.45, 0.96, 0.94, 0.88),
        ],
        "cabin_sections": [
            (-2.55, 1.32, 1.34, 0.92, 0.88), (-0.10, 1.24, 1.84, 0.94, 0.74), (1.85, 1.06, 1.24, 0.92, 0.84),
        ],
    },
}


def compute_24_skeleton(slug: str, spec: dict[str, Any]) -> dict[str, Any]:
    brand_meta = {
        "porsche_911_gt3": ("chassis_porsche_911", "Porsche", "911 GT3 RS"),
        "lamborghini_aventador": ("chassis_lamborghini_aventador", "Lamborghini", "Aventador SVJ"),
        "ferrari_sf90": ("chassis_ferrari_sf90", "Ferrari", "SF90 Stradale"),
        "mercedes_g63": ("chassis_mercedes_g63", "Mercedes-AMG", "G63 G-Wagon"),
        "tesla_cybertruck": ("chassis_tesla_cybertruck", "Tesla", "Cybertruck"),
    }
    chassis_id, brand, model = brand_meta[slug]
    wx, wr, zf, zr = spec["wheel_track"], spec["wheel_radius"], spec["wheel_z_front"], spec["wheel_z_rear"]
    hw, front_z, rear_z = spec["width"] * 0.5, spec["front_z"], spec["rear_z"]
    cab = spec["cabin_sections"]
    c_sec, b_sec, a_sec = cab[0], cab[1], (cab[-2] if len(cab) >= 4 else cab[1])
    door_len, door_y, door_hz = spec.get("door_len", 1.05), spec["door_y"], spec["door_hinge_z"]
    door_latch_z = round(door_hz - door_len, 3)
    mirror_x, mirror_y, mirror_z = round(hw + 0.14, 3), round(door_y + 0.34, 3), round(door_hz - 0.08, 3)
    hood_z, hood_y = round(front_z - 0.32, 3), round(spec["body_sections"][-2][2] + 0.02, 3)
    roof_y = round(max(s[2] for s in cab), 3)
    spoiler_y = round(spec.get("spoiler_y", spec["body_sections"][0][2] + 0.08), 3)

    def r3(x: float, y: float, z: float) -> list[float]:
        return [round(x, 3), round(y, 3), round(z, 3)]

    keypoints = [
        {"id": "KP01", "name": "wheel_fl_center", "group": "wheels", "xyz": r3(-wx, wr, zf)},
        {"id": "KP02", "name": "wheel_fr_center", "group": "wheels", "xyz": r3(wx, wr, zf)},
        {"id": "KP03", "name": "wheel_rl_center", "group": "wheels", "xyz": r3(-wx, wr, zr)},
        {"id": "KP04", "name": "wheel_rr_center", "group": "wheels", "xyz": r3(wx, wr, zr)},
        {"id": "KP05", "name": "a_pillar_l_top", "group": "pillars", "xyz": r3(-a_sec[4], a_sec[2], a_sec[0])},
        {"id": "KP06", "name": "a_pillar_r_top", "group": "pillars", "xyz": r3(a_sec[4], a_sec[2], a_sec[0])},
        {"id": "KP07", "name": "b_pillar_l_top", "group": "pillars", "xyz": r3(-b_sec[4], b_sec[2], b_sec[0])},
        {"id": "KP08", "name": "b_pillar_r_top", "group": "pillars", "xyz": r3(b_sec[4], b_sec[2], b_sec[0])},
        {"id": "KP09", "name": "c_pillar_l_top", "group": "pillars", "xyz": r3(-c_sec[4], c_sec[2], c_sec[0])},
        {"id": "KP10", "name": "c_pillar_r_top", "group": "pillars", "xyz": r3(c_sec[4], c_sec[2], c_sec[0])},
        {"id": "KP11", "name": "headlight_l_center", "group": "lights", "xyz": r3(-spec["width"] * 0.36, spec["headlight_y"], front_z - 0.04)},
        {"id": "KP12", "name": "headlight_r_center", "group": "lights", "xyz": r3(spec["width"] * 0.36, spec["headlight_y"], front_z - 0.04)},
        {"id": "KP13", "name": "taillight_l_center", "group": "lights", "xyz": r3(-spec["width"] * 0.34, spec["taillight_y"], rear_z + 0.04)},
        {"id": "KP14", "name": "taillight_r_center", "group": "lights", "xyz": r3(spec["width"] * 0.34, spec["taillight_y"], rear_z + 0.04)},
        {"id": "KP15", "name": "mirror_l_tip", "group": "mirrors", "xyz": r3(-mirror_x, mirror_y, mirror_z)},
        {"id": "KP16", "name": "mirror_r_tip", "group": "mirrors", "xyz": r3(mirror_x, mirror_y, mirror_z)},
        {"id": "KP17", "name": "door_l_hinge", "group": "doors", "xyz": r3(-hw, door_y, door_hz)},
        {"id": "KP18", "name": "door_l_latch", "group": "doors", "xyz": r3(-hw, door_y, door_latch_z)},
        {"id": "KP19", "name": "door_r_hinge", "group": "doors", "xyz": r3(hw, door_y, door_hz)},
        {"id": "KP20", "name": "door_r_latch", "group": "doors", "xyz": r3(hw, door_y, door_latch_z)},
        {"id": "KP21", "name": "hood_ornament_mount", "group": "mounts", "xyz": r3(0.0, hood_y, hood_z)},
        {"id": "KP22", "name": "roof_center", "group": "mounts", "xyz": r3(0.0, roof_y, b_sec[0])},
        {"id": "KP23", "name": "spoiler_mount_center", "group": "mounts", "xyz": r3(0.0, spoiler_y, rear_z + 0.20)},
        {"id": "KP24", "name": "front_splitter_center", "group": "mounts", "xyz": r3(0.0, spec["splitter_y"], front_z - 0.05)},
    ]

    length_m = round(front_z - rear_z, 3)
    return {
        "chassis_id": chassis_id, "slug": slug, "brand": brand, "model": model,
        "standard": "BioMorph-24 (ApolloCar3D Subset)", "unit": "meters",
        "metrics": {
            "length_m": length_m, "body_width_m": round(spec["width"], 3), "mirror_width_m": round(mirror_x * 2.0, 3),
            "roof_height_m": roof_y, "wheelbase_m": round(zf - zr, 3), "track_width_m": round(wx * 2.0, 3),
            "door_length_m": round(door_len, 3),
            "roof_rake_deg": round(math.degrees(math.atan2(abs(b_sec[2] - c_sec[2]), max(0.1, abs(a_sec[0] - c_sec[0])))), 1),
            "aspect_ratio": round(length_m / max(0.5, roof_y), 2),
            "mass_index": round((roof_y * spec["width"]) / 4.2, 2),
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
        parts = build_detachable_car(spec)
        for out_root in (web_dir, godot_dir):
            write_glb(os.path.join(out_root, f"{slug}.glb"), parts)
        skel = compute_24_skeleton(slug, spec)
        skeletons_catalog[skel["chassis_id"]] = skel
        size_kb = os.path.getsize(os.path.join(web_dir, f"{slug}.glb")) / 1024.0
        print(f"Generated 31-part detachable {slug}.glb ({size_kb:.1f} KB)")

    for target_dir in (web_dir, godot_dir, backend_data_dir):
        with open(os.path.join(target_dir, "anchors_24.json"), "w", encoding="utf-8") as f:
            json.dump(skeletons_catalog, f, indent=2)
        with open(os.path.join(target_dir, "detachable_parts.json"), "w", encoding="utf-8") as f:
            json.dump(DETACHABLE_PARTS_REGISTRY, f, indent=2, ensure_ascii=False)
    print(f"Exported detachable_parts.json ({len(DETACHABLE_PARTS_REGISTRY)} detachable components) & anchors_24.json.")


if __name__ == "__main__":
    main()
