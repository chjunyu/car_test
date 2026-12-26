#!/usr/bin/env python3
"""Generate 5 high-precision, flush-fitted, multi-part detachable glTF 2.0 binary (.glb)
car models + BioMorph-24 (ApolloCar3D-24) metric skeletons + detachable_parts.json.

Precision Geometry Fixes (v2.1):
- Exact surface height/width interpolation `sample_profile(sections, z)` so headlights,
  tail lights, mirrors, doors, roof panel, and spoiler pylons seat 100% FLUSH (zero gaps!)
- Contoured curved side doors (`part_door_left` / `part_door_right`) hugging body curvature
- Wheel-well arch clearance + sculpted wheel-arch trim rings (tires never clipped by body)
- Vehicle-specific equipment flags: no roof rails on Ferrari/Porsche/Lambo, no exhaust on Tesla EV,
  rear wiper & mud flaps only on SUV!
"""

from __future__ import annotations

import json
import math
import os
import struct
from typing import Any


DETACHABLE_PARTS_REGISTRY: list[dict[str, Any]] = [
    # 1. 车头部分（前脸）
    {"id": "part_hood", "zone": "front", "label_zh": "引擎盖 / 车盖", "label_en": "Hood / Bonnet", "explode_vec": [0.0, 0.72, 0.45], "anchor_kp": "KP21", "paintable": True},
    {"id": "part_front_bumper", "zone": "front", "label_zh": "前保险杠", "label_en": "Front Bumper", "explode_vec": [0.0, -0.08, 0.85], "anchor_kp": "KP24", "paintable": True},
    {"id": "part_front_splitter", "zone": "front", "label_zh": "前唇 / 下扰流板", "label_en": "Front Lip / Splitter", "explode_vec": [0.0, -0.28, 0.98], "anchor_kp": "KP24", "paintable": False},
    {"id": "part_grille", "zone": "front", "label_zh": "进气格栅 / 中网", "label_en": "Front Grille", "explode_vec": [0.0, 0.04, 0.95], "anchor_kp": "KP24", "paintable": False},
    {"id": "part_front_emblem", "zone": "front", "label_zh": "车标 / Logo", "label_en": "Emblem / Badge", "explode_vec": [0.0, 0.22, 1.05], "anchor_kp": "KP21", "paintable": False},
    {"id": "part_front_plate", "zone": "front", "label_zh": "前牌照框 / 车牌", "label_en": "Front License Plate", "explode_vec": [0.0, -0.14, 1.08], "anchor_kp": "KP24", "paintable": False},
    {"id": "part_headlights", "zone": "front", "label_zh": "前大灯 / 前转向灯", "label_en": "Headlights & Signals", "explode_vec": [0.0, 0.22, 0.95], "anchor_kp": "KP11", "paintable": False},
    {"id": "part_drl", "zone": "front", "label_zh": "日间行车灯 (DRL)", "label_en": "Daytime Running Lights", "explode_vec": [0.0, 0.10, 1.02], "anchor_kp": "KP11", "paintable": False},
    {"id": "part_fog_lights", "zone": "front", "label_zh": "前雾灯", "label_en": "Fog Lights", "explode_vec": [0.0, -0.12, 1.02], "anchor_kp": "KP24", "paintable": False},
    {"id": "part_windshield", "zone": "front", "label_zh": "前挡风玻璃", "label_en": "Front Windshield", "explode_vec": [0.0, 0.78, 0.35], "anchor_kp": "KP05", "paintable": False},
    {"id": "part_wipers", "zone": "front", "label_zh": "雨刮器", "label_en": "Wipers", "explode_vec": [0.0, 0.52, 0.55], "anchor_kp": "KP05", "paintable": False},
    {"id": "part_front_sensors", "zone": "front", "label_zh": "前雷达探头 / 前置摄像头", "label_en": "Front Sensors & Camera", "explode_vec": [0.0, 0.0, 1.12], "anchor_kp": "KP24", "paintable": False},
    # 2. 车身侧面
    {"id": "part_front_fender", "zone": "side", "label_zh": "前翼子板 / 叶子板", "label_en": "Front Fenders", "explode_vec": [0.0, 0.18, 0.42], "anchor_kp": "KP01", "paintable": True},
    {"id": "part_rear_fender", "zone": "side", "label_zh": "后翼子板 / 叶子板", "label_en": "Rear Fenders", "explode_vec": [0.0, 0.18, -0.42], "anchor_kp": "KP03", "paintable": True},
    {"id": "part_wheel_arch_trim", "zone": "side", "label_zh": "轮眉", "label_en": "Wheel Arch Trim", "explode_vec": [0.0, 0.12, 0.0], "anchor_kp": "KP01", "paintable": False},
    {"id": "part_door_left", "zone": "side", "label_zh": "左侧车门", "label_en": "Left Door", "explode_vec": [-0.75, 0.0, 0.0], "anchor_kp": "KP17", "paintable": True},
    {"id": "part_door_right", "zone": "side", "label_zh": "右侧车门", "label_en": "Right Door", "explode_vec": [0.75, 0.0, 0.0], "anchor_kp": "KP19", "paintable": True},
    {"id": "part_door_handles", "zone": "side", "label_zh": "门把手", "label_en": "Door Handles", "explode_vec": [0.0, 0.12, 0.0], "anchor_kp": "KP18", "paintable": False},
    {"id": "part_side_molding", "zone": "side", "label_zh": "防擦条 / 车身饰条", "label_en": "Side Molding / Trim", "explode_vec": [0.0, -0.08, 0.0], "anchor_kp": "KP17", "paintable": False},
    {"id": "part_side_skirts", "zone": "side", "label_zh": "侧裙", "label_en": "Side Skirts", "explode_vec": [0.0, -0.32, 0.0], "anchor_kp": "KP01", "paintable": False},
    {"id": "part_side_mirrors", "zone": "side", "label_zh": "侧后视镜（含转向灯）", "label_en": "Side Mirrors", "explode_vec": [0.0, 0.38, 0.25], "anchor_kp": "KP15", "paintable": True},
    {"id": "part_pillars", "zone": "side", "label_zh": "A / B / C / D 柱", "label_en": "A / B / C Pillars", "explode_vec": [0.0, 0.62, 0.0], "anchor_kp": "KP07", "paintable": True},
    {"id": "part_side_windows", "zone": "side", "label_zh": "侧车窗 + 小三角窗", "label_en": "Side & Quarter Windows", "explode_vec": [0.0, 0.52, 0.0], "anchor_kp": "KP07", "paintable": False},
    {"id": "part_window_trim", "zone": "side", "label_zh": "车窗压条", "label_en": "Window Trim", "explode_vec": [0.0, 0.68, 0.0], "anchor_kp": "KP07", "paintable": False},
    {"id": "part_fuel_door", "zone": "side", "label_zh": "加油口 / 充电口盖", "label_en": "Fuel / Charging Port", "explode_vec": [0.48, 0.10, -0.18], "anchor_kp": "KP04", "paintable": True},
    {"id": "part_wheels", "zone": "side", "label_zh": "轮胎", "label_en": "Tires", "explode_vec": [0.0, -0.26, 0.0], "anchor_kp": "KP01", "paintable": False},
    {"id": "part_rims", "zone": "side", "label_zh": "轮毂 + 中心盖", "label_en": "Rims & Center Caps", "explode_vec": [0.0, -0.26, 0.0], "anchor_kp": "KP01", "paintable": False},
    {"id": "part_brake_calipers", "zone": "side", "label_zh": "刹车卡钳 & 刹车盘", "label_en": "Brake Calipers & Rotors", "explode_vec": [0.0, -0.20, 0.0], "anchor_kp": "KP01", "paintable": False},
    {"id": "part_mud_flaps", "zone": "side", "label_zh": "挡泥板", "label_en": "Mud Flaps", "explode_vec": [0.0, -0.32, -0.22], "anchor_kp": "KP03", "paintable": False},
    # 3. 车尾部分（车屁股）
    {"id": "part_trunk_lid", "zone": "rear", "label_zh": "后备箱盖 / 尾门", "label_en": "Trunk Lid / Tailgate", "explode_vec": [0.0, 0.62, -0.58], "anchor_kp": "KP23", "paintable": True},
    {"id": "part_spoiler", "zone": "rear", "label_zh": "尾翼 / 扰流板", "label_en": "Spoiler / Rear Wing", "explode_vec": [0.0, 0.85, -0.75], "anchor_kp": "KP23", "paintable": False},
    {"id": "part_rear_windshield", "zone": "rear", "label_zh": "后挡风玻璃", "label_en": "Rear Windshield", "explode_vec": [0.0, 0.72, -0.45], "anchor_kp": "KP09", "paintable": False},
    {"id": "part_rear_wiper", "zone": "rear", "label_zh": "后雨刮器", "label_en": "Rear Wiper", "explode_vec": [0.0, 0.45, -0.78], "anchor_kp": "KP09", "paintable": False},
    {"id": "part_taillights", "zone": "rear", "label_zh": "尾灯 / 刹车灯 / 倒车灯", "label_en": "Taillights & Signals", "explode_vec": [0.0, 0.18, -0.92], "anchor_kp": "KP13", "paintable": False},
    {"id": "part_chmsl", "zone": "rear", "label_zh": "高位刹车灯", "label_en": "High-Mount Stop Lamp", "explode_vec": [0.0, 0.65, -0.72], "anchor_kp": "KP09", "paintable": False},
    {"id": "part_rear_fog", "zone": "rear", "label_zh": "后雾灯 / 反光片", "label_en": "Rear Fog & Reflectors", "explode_vec": [0.0, -0.10, -1.02], "anchor_kp": "KP13", "paintable": False},
    {"id": "part_rear_bumper", "zone": "rear", "label_zh": "后保险杠", "label_en": "Rear Bumper", "explode_vec": [0.0, -0.08, -0.88], "anchor_kp": "KP13", "paintable": True},
    {"id": "part_rear_diffuser", "zone": "rear", "label_zh": "后扩散器", "label_en": "Rear Diffuser", "explode_vec": [0.0, -0.28, -1.02], "anchor_kp": "KP13", "paintable": False},
    {"id": "part_exhaust_tips", "zone": "rear", "label_zh": "排气管 / 尾喉", "label_en": "Exhaust Pipes / Tips", "explode_vec": [0.0, -0.24, -1.12], "anchor_kp": "KP13", "paintable": False},
    {"id": "part_rear_badge", "zone": "rear", "label_zh": "车尾标识 / 车型字母", "label_en": "Model Badges / Lettering", "explode_vec": [0.0, 0.14, -1.08], "anchor_kp": "KP13", "paintable": False},
    {"id": "part_license_plate", "zone": "rear", "label_zh": "后牌照框 / 车牌", "label_en": "Rear License Plate", "explode_vec": [0.0, -0.04, -1.08], "anchor_kp": "KP13", "paintable": False},
    {"id": "part_rear_sensors", "zone": "rear", "label_zh": "倒车影像 / 后雷达探头", "label_en": "Rear Camera & Sensors", "explode_vec": [0.0, -0.12, -1.12], "anchor_kp": "KP13", "paintable": False},
    # 4. 车顶与底部
    {"id": "part_roof_panel", "zone": "roof_underbody", "label_zh": "车顶面板", "label_en": "Roof Panel", "explode_vec": [0.0, 0.88, 0.0], "anchor_kp": "KP22", "paintable": True},
    {"id": "part_sunroof", "zone": "roof_underbody", "label_zh": "天窗 / 全景天幕", "label_en": "Panoramic Sunroof", "explode_vec": [0.0, 1.12, 0.0], "anchor_kp": "KP22", "paintable": False},
    {"id": "part_shark_fin", "zone": "roof_underbody", "label_zh": "鲨鱼鳍天线", "label_en": "Shark Fin Antenna", "explode_vec": [0.0, 1.28, -0.18], "anchor_kp": "KP22", "paintable": False},
    {"id": "part_roof_rails", "zone": "roof_underbody", "label_zh": "车顶行李架", "label_en": "Roof Rails", "explode_vec": [0.0, 1.18, 0.0], "anchor_kp": "KP22", "paintable": False},
    {"id": "part_underbody", "zone": "roof_underbody", "label_zh": "底盘护板", "label_en": "Underbody Panel", "explode_vec": [0.0, -0.55, 0.0], "anchor_kp": "KP01", "paintable": False},
]


def _cross(a: tuple[float, float, float], b: tuple[float, float, float]) -> tuple[float, float, float]:
    return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])


def _sub(a: tuple[float, float, float], b: tuple[float, float, float]) -> tuple[float, float, float]:
    return (a[0] - b[0], a[1] - b[1], a[2] - b[2])


def _norm(v: tuple[float, float, float]) -> tuple[float, float, float]:
    length = math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2])
    return (0.0, 1.0, 0.0) if length < 1e-9 else (v[0] / length, v[1] / length, v[2] / length)


def sample_profile(sections: list[tuple[float, float, float, float, float]], z_target: float) -> tuple[float, float, float, float]:
    """Linearly interpolate (y_bottom, y_top, half_width_bottom, half_width_top) at exact Z."""
    if z_target <= sections[0][0]:
        _, yb, yt, wb, wt = sections[0]
        return yb, yt, wb, wt
    if z_target >= sections[-1][0]:
        _, yb, yt, wb, wt = sections[-1]
        return yb, yt, wb, wt
    for i in range(len(sections) - 1):
        z0 = sections[i][0]
        z1 = sections[i + 1][0]
        if z0 <= z_target <= z1:
            t = (z_target - z0) / max(1e-6, z1 - z0)
            yb = sections[i][1] + (sections[i + 1][1] - sections[i][1]) * t
            yt = sections[i][2] + (sections[i + 1][2] - sections[i][2]) * t
            wb = sections[i][3] + (sections[i + 1][3] - sections[i][3]) * t
            wt = sections[i][4] + (sections[i + 1][4] - sections[i][4]) * t
            return yb, yt, wb, wt
    _, yb, yt, wb, wt = sections[-1]
    return yb, yt, wb, wt


def _catmull_rom(p0: float, p1: float, p2: float, p3: float, t: float) -> float:
    t2, t3 = t * t, t * t * t
    return 0.5 * ((2.0 * p1) + (-p0 + p2) * t + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * t2 + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * t3)


def subdivide_sections(
    sections: list[tuple[float, float, float, float, float]],
    steps_per_seg: int = 5,
    angular: bool = False,
) -> list[tuple[float, float, float, float, float]]:
    if len(sections) < 2:
        return sections
    out: list[tuple[float, float, float, float, float]] = []
    n = len(sections)
    for i in range(n - 1):
        s0, s1, s2, s3 = sections[max(0, i - 1)], sections[i], sections[i + 1], sections[min(n - 1, i + 2)]
        count = 2 if angular else steps_per_seg
        for k in range(count):
            t = k / float(count)
            vals = tuple((s1[m] + (s2[m] - s1[m]) * t) if angular else _catmull_rom(s0[m], s1[m], s2[m], s3[m], t) for m in range(5))
            out.append(vals)  # type: ignore[arg-type]
    out.append(sections[-1])
    return out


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

    def add_cylinder_z(self, cx: float, cy: float, cz: float, radius: float, length: float, segs: int = 16) -> None:
        hl = length * 0.5
        for i in range(segs):
            a0, a1 = (2.0 * math.pi * i) / segs, (2.0 * math.pi * (i + 1)) / segs
            x0, y0 = cx + radius * math.cos(a0), cy + radius * math.sin(a0)
            x1, y1 = cx + radius * math.cos(a1), cy + radius * math.sin(a1)
            self.add_quad((x0, y0, cz - hl), (x1, y1, cz - hl), (x1, y1, cz + hl), (x0, y0, cz + hl))
            self.add_tri((cx, cy, cz - hl), (x1, y1, cz - hl), (x0, y0, cz - hl))
            self.add_tri((cx, cy, cz + hl), (x0, y0, cz + hl), (x1, y1, cz + hl))

    def add_curved_door_panel(
        self,
        body_sections: list[tuple[float, float, float, float, float]],
        side: float,
        z_hinge: float,
        door_len: float,
        pivot_x: float,
        pivot_y: float,
        steps: int = 10,
    ) -> None:
        """Build a sleek contoured automotive door panel hugging the exact body flank curvature
        in local pivot coordinates (hinge at z=0, extending to -door_len)."""
        thickness = 0.045
        outer_cols: list[list[tuple[float, float, float]]] = []
        inner_cols: list[list[tuple[float, float, float]]] = []

        for i in range(steps + 1):
            t = i / float(steps)
            z_world = z_hinge - t * door_len
            z_local = -t * door_len
            yb, yt, wb, wt = sample_profile(body_sections, z_world)
            h = max(0.18, yt - yb)
            wm = max(wb, wt) * 1.045
            # 5 vertical profile points from lower sill up to beltline window sill
            y_pts = [
                yb + h * 0.14,
                yb + h * 0.36,
                yb + h * 0.62,
                yb + h * 0.84,
                yt - h * 0.02,
            ]
            # Slight sculptural character crease at mid-height
            x_pts = [
                wb * 1.005,
                wm * 1.015,
                wm * 1.022,
                wm * 0.995,
                wt * 0.975,
            ]
            o_col = [(side * x_pts[k] - pivot_x, y_pts[k] - pivot_y, z_local) for k in range(5)]
            i_col = [(side * (x_pts[k] - thickness) - pivot_x, y_pts[k] - pivot_y, z_local) for k in range(5)]
            outer_cols.append(o_col)
            inner_cols.append(i_col)

        for i in range(steps):
            for k in range(4):
                p00, p01 = outer_cols[i][k], outer_cols[i][k + 1]
                p11, p10 = outer_cols[i + 1][k + 1], outer_cols[i + 1][k]
                if side > 0:
                    self.add_quad(p00, p01, p11, p10)
                else:
                    self.add_quad(p00, p10, p11, p01)
                q00, q01 = inner_cols[i][k], inner_cols[i][k + 1]
                q11, q10 = inner_cols[i + 1][k + 1], inner_cols[i + 1][k]
                if side > 0:
                    self.add_quad(q00, q10, q11, q01)
                else:
                    self.add_quad(q00, q01, q11, q10)
            # Top & bottom door edges
            self.add_quad(outer_cols[i][4], inner_cols[i][4], inner_cols[i + 1][4], outer_cols[i + 1][4])
            self.add_quad(outer_cols[i][0], outer_cols[i + 1][0], inner_cols[i + 1][0], inner_cols[i][0])

        # Front & rear door shut-line edges
        for k in range(4):
            self.add_quad(outer_cols[0][k], inner_cols[0][k], inner_cols[0][k + 1], outer_cols[0][k + 1])
            self.add_quad(outer_cols[steps][k], outer_cols[steps][k + 1], inner_cols[steps][k + 1], inner_cols[steps][k])

    def add_wheel_arch(self, side: float, cx: float, cy: float, cz: float, radius: float, segs: int = 18) -> None:
        """Sculpted semi-circular wheel arch trim framing the upper half of each tire."""
        r_in = radius + 0.025
        r_out = radius + 0.085
        x_in = cx + side * 0.08
        x_out = cx + side * 0.165
        for i in range(segs):
            a0 = -0.15 + (math.pi + 0.30) * (i / float(segs))
            a1 = -0.15 + (math.pi + 0.30) * ((i + 1) / float(segs))
            y0i, z0i = cy + r_in * math.sin(a0), cz + r_in * math.cos(a0)
            y1i, z1i = cy + r_in * math.sin(a1), cz + r_in * math.cos(a1)
            y0o, z0o = cy + r_out * math.sin(a0), cz + r_out * math.cos(a0)
            y1o, z1o = cy + r_out * math.sin(a1), cz + r_out * math.cos(a1)
            self.add_quad((x_out, y0i, z0i), (x_out, y0o, z0o), (x_out, y1o, z1o), (x_out, y1i, z1i))
            self.add_quad((x_in, y0o, z0o), (x_out, y0o, z0o), (x_out, y1o, z1o), (x_in, y1o, z1o))

    def add_smooth_loft(
        self,
        sections: list[tuple[float, float, float, float, float]],
        steps_per_seg: int = 5,
        angular: bool = False,
        dome_height: float = 0.032,
        wheel_cutouts: list[tuple[float, float]] | None = None,
    ) -> None:
        dense = subdivide_sections(sections, steps_per_seg=steps_per_seg, angular=angular)
        rings: list[list[tuple[float, float, float]]] = []

        for z, yb, yt, wb, wt in dense:
            # Lift lower sill cleanly over front/rear wheel wells so body never clips tires!
            yb_eff = yb
            wb_eff = wb
            if wheel_cutouts:
                for wz, wr in wheel_cutouts:
                    dz = abs(z - wz)
                    if dz < wr + 0.08:
                        arch_h = math.sqrt(max(0.0, (wr + 0.08) ** 2 - dz * dz))
                        yb_eff = max(yb_eff, min(yt - 0.14, wr * 0.25 + arch_h))
                        wb_eff = min(wb_eff, wb * 0.88)

            h = max(0.04, yt - yb_eff)
            wm = max(wb_eff, wt) * (1.01 if angular else 1.04)
            ring = [
                (-wb_eff * 0.88, yb_eff, z),
                (wb_eff * 0.88, yb_eff, z),
                (wb_eff * 1.00, yb_eff + h * 0.14, z),
                (wm, yb_eff + h * 0.46, z),
                (wm * 0.985, yb_eff + h * 0.74, z),
                (wt * 0.96, yt - h * 0.06, z),
                (wt * 0.50, yt + dome_height * 0.65, z),
                (0.0, yt + dome_height, z),
                (-wt * 0.50, yt + dome_height * 0.65, z),
                (-wt * 0.96, yt - h * 0.06, z),
                (-wm * 0.985, yb_eff + h * 0.74, z),
                (-wm, yb_eff + h * 0.46, z),
                (-wb_eff * 1.00, yb_eff + h * 0.14, z),
            ]
            rings.append(ring)

        num_rings, ring_len = len(rings), len(rings[0])
        base = len(self.positions)
        for r in rings:
            self.positions.extend(r)
        accum_normals = [[0.0, 0.0, 0.0] for _ in range(num_rings * ring_len)]

        for i in range(num_rings - 1):
            for j in range(ring_len):
                jn = (j + 1) % ring_len
                i00, i01 = i * ring_len + j, i * ring_len + jn
                i11, i10 = (i + 1) * ring_len + jn, (i + 1) * ring_len + j
                p00, p01, p11, p10 = rings[i][j], rings[i][jn], rings[i + 1][jn], rings[i + 1][j]
                n1 = _cross(_sub(p01, p00), _sub(p11, p00))
                n2 = _cross(_sub(p11, p00), _sub(p10, p00))
                for idx_v, n_vec in ((i00, n1), (i01, n1), (i11, n1), (i00, n2), (i11, n2), (i10, n2)):
                    accum_normals[idx_v][0] += n_vec[0]
                    accum_normals[idx_v][1] += n_vec[1]
                    accum_normals[idx_v][2] += n_vec[2]
                self.indices.extend([base + i00, base + i01, base + i11, base + i00, base + i11, base + i10])

        for an in accum_normals:
            self.normals.append(_norm((an[0], an[1], an[2])))

        for j in range(1, ring_len - 1):
            self.add_tri(rings[0][0], rings[0][j + 1], rings[0][j])
            self.add_tri(rings[-1][0], rings[-1][j], rings[-1][j + 1])

    def add_chamfered_tire(self, cx: float, cy: float, cz: float, radius: float, width: float, segs: int = 36) -> None:
        hw = width * 0.5
        r_inner, r_shoulder = radius * 0.64, radius * 0.96
        profile = [
            (-hw * 0.92, r_inner), (-hw, r_inner + (radius - r_inner) * 0.45), (-hw * 0.95, r_shoulder),
            (-hw * 0.78, radius), (hw * 0.78, radius), (hw * 0.95, r_shoulder),
            (hw, r_inner + (radius - r_inner) * 0.45), (hw * 0.92, r_inner),
        ]
        rings = [
            [(cx + dx, cy + rad * math.cos((2.0 * math.pi * i) / segs), cz + rad * math.sin((2.0 * math.pi * i) / segs)) for i in range(segs)]
            for dx, rad in profile
        ]
        for i in range(len(rings) - 1):
            for j in range(segs):
                jn = (j + 1) % segs
                self.add_quad(rings[i][j], rings[i + 1][j], rings[i + 1][jn], rings[i][jn])

    def add_multispoke_rim(self, cx: float, cy: float, cz: float, radius: float, width: float, spokes: int = 10) -> None:
        side = 1.0 if cx >= 0 else -1.0
        face_x = cx + side * (width * 0.42)
        r_rim, r_hub = radius * 0.65, radius * 0.22
        segs = 28
        for i in range(segs):
            a0, a1 = (2.0 * math.pi * i) / segs, (2.0 * math.pi * (i + 1)) / segs
            self.add_quad(
                (face_x, cy + r_rim * 0.88 * math.cos(a0), cz + r_rim * 0.88 * math.sin(a0)),
                (face_x, cy + r_rim * math.cos(a0), cz + r_rim * math.sin(a0)),
                (face_x, cy + r_rim * math.cos(a1), cz + r_rim * math.sin(a1)),
                (face_x, cy + r_rim * 0.88 * math.cos(a1), cz + r_rim * 0.88 * math.sin(a1)),
            )
        for i in range(16):
            a0, a1 = (2.0 * math.pi * i) / 16, (2.0 * math.pi * (i + 1)) / 16
            self.add_tri((face_x + side * 0.015, cy, cz), (face_x, cy + r_hub * math.cos(a0), cz + r_hub * math.sin(a0)), (face_x, cy + r_hub * math.cos(a1), cz + r_hub * math.sin(a1)))
        spoke_w = 0.022
        for s in range(spokes):
            ang = (2.0 * math.pi * s) / spokes
            dy, dz = math.cos(ang), math.sin(ang)
            py, pz = -dz * spoke_w, dy * spoke_w
            iy, iz = cy + dy * (r_hub * 0.85), cz + dz * (r_hub * 0.85)
            oy, oz = cy + dy * (r_rim * 0.94), cz + dz * (r_rim * 0.94)
            self.add_quad((face_x, iy - py, iz - pz), (face_x, oy - py * 0.7, oz - pz * 0.7), (face_x, oy + py * 0.7, oz + pz * 0.7), (face_x, iy + py, iz + pz))

    def add_brake_disc_and_caliper(self, cx: float, cy: float, cz: float, radius: float, width: float) -> None:
        side = 1.0 if cx >= 0 else -1.0
        disc_x = cx + side * (width * 0.24)
        self.add_box(disc_x + side * 0.03, cy + radius * 0.14, cz + radius * 0.34, 0.07, radius * 0.42, radius * 0.22)


def hex_to_rgba(hex_str: str, alpha: float = 1.0) -> list[float]:
    h = hex_str.lstrip("#")
    return [int(h[0:2], 16) / 255.0, int(h[2:4], 16) / 255.0, int(h[4:6], 16) / 255.0, alpha]


def write_glb(out_path: str, parts: list[dict[str, Any]]) -> None:
    bin_blob = bytearray()
    buffer_views, accessors, materials, meshes, nodes = [], [], [], [], []

    def append_bytes(data: bytes, target: int | None = None) -> int:
        while len(bin_blob) % 4 != 0:
            bin_blob.append(0)
        offset = len(bin_blob)
        bin_blob.extend(data)
        bv: dict[str, Any] = {"buffer": 0, "byteOffset": offset, "byteLength": len(data)}
        if target is not None:
            bv["target"] = target
        buffer_views.append(bv)
        return len(buffer_views) - 1

    for part in parts:
        mb: MeshBuilder = part["mesh"]
        if not mb.positions:
            continue
        pos_b, norm_b, idx_b = bytearray(), bytearray(), bytearray()
        min_v, max_v = [float("inf")] * 3, [float("-inf")] * 3
        for x, y, z in mb.positions:
            pos_b.extend(struct.pack("<fff", x, y, z))
            min_v[0], min_v[1], min_v[2] = min(min_v[0], x), min(min_v[1], y), min(min_v[2], z)
            max_v[0], max_v[1], max_v[2] = max(max_v[0], x), max(max_v[1], y), max(max_v[2], z)
        for nx, ny, nz in mb.normals:
            norm_b.extend(struct.pack("<fff", nx, ny, nz))
        for iv in mb.indices:
            idx_b.extend(struct.pack("<I", iv))

        bv_p = append_bytes(bytes(pos_b), 34962)
        bv_n = append_bytes(bytes(norm_b), 34962)
        bv_i = append_bytes(bytes(idx_b), 34963)
        acc_p = len(accessors); accessors.append({"bufferView": bv_p, "componentType": 5126, "count": len(mb.positions), "type": "VEC3", "min": min_v, "max": max_v})
        acc_n = len(accessors); accessors.append({"bufferView": bv_n, "componentType": 5126, "count": len(mb.normals), "type": "VEC3"})
        acc_i = len(accessors); accessors.append({"bufferView": bv_i, "componentType": 5125, "count": len(mb.indices), "type": "SCALAR"})

        mat_def: dict[str, Any] = {
            "name": f"Mat_{part['name']}",
            "pbrMetallicRoughness": {"baseColorFactor": part["color"], "metallicFactor": part.get("metallic", 0.5), "roughnessFactor": part.get("roughness", 0.35)},
        }
        if "emissive" in part:
            mat_def["emissiveFactor"] = part["emissive"]
        if part["color"][3] < 1.0:
            mat_def["alphaMode"] = "BLEND"
        mat_idx = len(materials); materials.append(mat_def)
        mesh_idx = len(meshes); meshes.append({"name": part["name"], "primitives": [{"attributes": {"POSITION": acc_p, "NORMAL": acc_n}, "indices": acc_i, "material": mat_idx}]})
        node_def: dict[str, Any] = {"name": part["name"], "mesh": mesh_idx}
        if "translation" in part:
            node_def["translation"] = part["translation"]
        nodes.append(node_def)

    while len(bin_blob) % 4 != 0:
        bin_blob.append(0)
    gltf = {
        "asset": {"version": "2.0", "generator": "BioMorph Garage Precision Flush-Fit Car Generator v2.1"},
        "scene": 0, "scenes": [{"name": "VehicleScene", "nodes": list(range(len(nodes)))}],
        "nodes": nodes, "meshes": meshes, "materials": materials,
        "accessors": accessors, "bufferViews": buffer_views, "buffers": [{"byteLength": len(bin_blob)}],
    }
    json_b = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    while len(json_b) % 4 != 0:
        json_b += b" "
    total = 12 + 8 + len(json_b) + 8 + len(bin_blob)
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    with open(out_path, "wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, total) + struct.pack("<II", len(json_b), 0x4E4F534A) + json_b + struct.pack("<II", len(bin_blob), 0x004E4942) + bytes(bin_blob))


def build_detachable_car(spec: dict[str, Any]) -> list[dict[str, Any]]:
    """Construct flush-fitted, curved-door, zero-gap automotive parts."""
    bsec = spec["body_sections"]
    csec = spec["cabin_sections"]
    w = spec["width"]
    hw = w * 0.5
    fz, rz = spec["front_z"], spec["rear_z"]
    wr, ww, wx = spec["wheel_radius"], spec["wheel_width"], spec["wheel_track"]
    zf, zr = spec["wheel_z_front"], spec["wheel_z_rear"]
    angular = bool(spec.get("angular", False))
    paint_rgba = hex_to_rgba(spec["default_hex"])
    m_met, m_rough = spec["metallic"], spec["roughness"]
    dark_trim = [0.08, 0.09, 0.11, 1.0]
    glass_rgba = [0.05, 0.08, 0.13, 0.86]
    chrome_rgba = [0.85, 0.87, 0.90, 1.0]

    # Sample EXACT body surface heights so nothing ever floats!
    _, nose_top, nose_wb, nose_wt = sample_profile(bsec, fz - 0.12)
    nose_yb, _, _, _ = sample_profile(bsec, fz - 0.04)
    rear_yb, rear_top, rear_wb, rear_wt = sample_profile(bsec, rz + 0.14)
    _, deck_top, _, _ = sample_profile(bsec, rz + 0.24)
    _, hood_base_y, _, _ = sample_profile(bsec, csec[-1][0])
    _, mid_body_top, _, _ = sample_profile(bsec, 0.0)
    roof_y = max(s[2] for s in csec)

    # --- 1. FRONT END (All flush-mounted to exact nose contour) ---
    hood = MeshBuilder()
    hood_sections = [(z, max(yb + 0.12, yt - 0.10), yt + 0.028, wb * 0.74, wt * 0.76) for (z, yb, yt, wb, wt) in bsec[-3:]]
    hood.add_smooth_loft(hood_sections, steps_per_seg=6, angular=angular, dome_height=0.04)

    front_bumper = MeshBuilder()
    front_bumper.add_smooth_loft([
        (fz - 0.28, nose_yb, nose_top - 0.02, hw * 0.95, hw * 0.92),
        (fz - 0.05, nose_yb + 0.01, nose_top - 0.06, nose_wb * 0.96, nose_wt * 0.95),
        (fz + 0.04, nose_yb + 0.03, nose_top - 0.10, nose_wb * 0.84, nose_wt * 0.80),
    ], steps_per_seg=4, angular=angular, dome_height=0.01)

    front_splitter = MeshBuilder()
    front_splitter.add_box(0.0, nose_yb - 0.01, fz - 0.02, w * 0.96, 0.04, 0.34)

    grille = MeshBuilder()
    grille_y = (nose_yb + nose_top) * 0.48
    grille.add_box(0.0, grille_y, fz + 0.015, nose_wb * 0.95, max(0.12, (nose_top - nose_yb) * 0.45), 0.06)

    front_emblem = MeshBuilder()
    front_emblem.add_cylinder_z(0.0, nose_top - 0.02, fz - 0.08, 0.055, 0.03, segs=16)

    front_plate = MeshBuilder()
    front_plate.add_box(0.0, nose_yb + 0.08, fz + 0.04, 0.48, 0.10, 0.025)

    # Flush Headlights + DRL + Fog Lights seated right inside nose_top
    hl_y = nose_top - 0.06
    headlights, drl, fog_lights = MeshBuilder(), MeshBuilder(), MeshBuilder()
    if spec.get("lightbar"):
        headlights.add_box(0.0, hl_y, fz + 0.01, nose_wt * 1.85, 0.06, 0.06)
        drl.add_box(0.0, hl_y - 0.045, fz + 0.02, nose_wt * 1.90, 0.022, 0.04)
    else:
        for sx in (-nose_wt * 0.72, nose_wt * 0.72):
            headlights.add_box(sx, hl_y, fz - 0.08, 0.30, 0.085, 0.16)
            drl.add_box(sx, hl_y - 0.055, fz - 0.02, 0.28, 0.022, 0.06)
            fog_lights.add_box(sx * 0.98, nose_yb + 0.08, fz + 0.01, 0.16, 0.05, 0.05)

    front_sensors = MeshBuilder()
    for sx in (-0.32, 0.0, 0.32):
        front_sensors.add_cylinder_z(sx, nose_yb + 0.12, fz + 0.035, 0.018, 0.02, segs=10)

    windshield = MeshBuilder()
    a_z, b_z = csec[-1][0], csec[-2][0]
    windshield.add_smooth_loft([
        (b_z, mid_body_top, csec[-2][2], csec[-2][3] * 0.97, csec[-2][4] * 0.97),
        (a_z, hood_base_y, csec[-1][2], csec[-1][3] * 0.98, csec[-1][4] * 0.97),
    ], steps_per_seg=5, angular=angular, dome_height=0.025)

    wipers = MeshBuilder()
    wipers.add_box(-0.22, hood_base_y + 0.05, a_z + 0.02, 0.44, 0.022, 0.028)
    wipers.add_box(0.24, hood_base_y + 0.05, a_z + 0.02, 0.44, 0.022, 0.028)

    # --- 2. SIDE BODY (Wheel-cutout fenders + Curved contoured flush doors!) ---
    wheel_cutouts = [(zf, wr), (zr, wr)]
    front_fender = MeshBuilder()
    front_fender.add_smooth_loft(bsec[2:], steps_per_seg=6, angular=angular, dome_height=0.03, wheel_cutouts=[(zf, wr)])

    rear_fender = MeshBuilder()
    rear_fender.add_smooth_loft(bsec[:3], steps_per_seg=6, angular=angular, dome_height=0.03, wheel_cutouts=[(zr, wr)])

    wheel_arch_trim = MeshBuilder()
    for wz in (zf, zr):
        wheel_arch_trim.add_wheel_arch(-1.0, -wx, wr, wz, wr)
        wheel_arch_trim.add_wheel_arch(1.0, wx, wr, wz, wr)

    # Contoured Curved Doors — True 2-Door (Coupe/Supercar) vs 4-Door (SUV/Sedan/Pickup)!
    num_doors = spec.get("num_doors", 2)
    door_hz = spec["door_hinge_z"]
    door_l, door_r = MeshBuilder(), MeshBuilder()
    rear_door_l, rear_door_r = MeshBuilder(), MeshBuilder()

    if num_doors == 4:
        front_len = spec.get("front_door_len", 0.88)
        rear_len = spec.get("rear_door_len", 0.78)
        seam_gap = 0.025
        rear_hz = door_hz - front_len - seam_gap
        door_len = front_len

        door_yb, door_yt, _, _ = sample_profile(bsec, door_hz - front_len * 0.5)
        door_y = (door_yb + door_yt) * 0.5
        door_l.add_curved_door_panel(bsec, -1.0, door_hz, front_len, -hw, door_y, steps=8)
        door_r.add_curved_door_panel(bsec, 1.0, door_hz, front_len, hw, door_y, steps=8)

        rdoor_yb, rdoor_yt, _, _ = sample_profile(bsec, rear_hz - rear_len * 0.5)
        rdoor_y = (rdoor_yb + rdoor_yt) * 0.5
        rear_door_l.add_curved_door_panel(bsec, -1.0, rear_hz, rear_len, -hw, rdoor_y, steps=8)
        rear_door_r.add_curved_door_panel(bsec, 1.0, rear_hz, rear_len, hw, rdoor_y, steps=8)
    else:
        door_len = spec.get("door_len", 1.08)
        door_yb, door_yt, _, _ = sample_profile(bsec, door_hz - door_len * 0.5)
        door_y = (door_yb + door_yt) * 0.5
        rdoor_y, rear_hz, rear_len, rdoor_yt = door_y, door_hz, 0.0, door_yt
        door_l.add_curved_door_panel(bsec, -1.0, door_hz, door_len, -hw, door_y, steps=10)
        door_r.add_curved_door_panel(bsec, 1.0, door_hz, door_len, hw, door_y, steps=10)

    door_handles, side_molding, side_skirts, side_mirrors = MeshBuilder(), MeshBuilder(), MeshBuilder(), MeshBuilder()
    for side in (-1.0, 1.0):
        # Front door handle
        door_handles.add_box(side * (hw + 0.025), door_yt - 0.14, door_hz - door_len * 0.78, 0.028, 0.032, 0.16)
        if num_doors == 4:
            # Rear door handle + crisp dark B-pillar vertical door-split seam
            door_handles.add_box(side * (hw + 0.025), rdoor_yt - 0.14, rear_hz - rear_len * 0.78, 0.028, 0.032, 0.16)
            total_span = door_len + rear_len + 0.025
            side_molding.add_box(side * (hw + 0.018), door_yb + 0.12, door_hz - total_span * 0.5, 0.024, 0.04, total_span * 0.94)
        else:
            side_molding.add_box(side * (hw + 0.018), door_yb + 0.12, door_hz - door_len * 0.5, 0.024, 0.04, door_len * 0.92)
        side_skirts.add_box(side * (hw - 0.02), door_yb + 0.01, (zf + zr) * 0.5, 0.10, 0.065, abs(zf - zr) - wr * 2.15)
        # Mirror stalk + sculpted mirror housing seated at A-pillar base
        side_mirrors.add_box(side * (hw + 0.02), door_yt + 0.04, door_hz - 0.08, 0.09, 0.035, 0.05)
        side_mirrors.add_box(side * (hw + 0.10), door_yt + 0.08, door_hz - 0.10, 0.16, 0.09, 0.12)

    pillars = MeshBuilder()
    for sec in csec:
        z_p, _, top_p, wb_p, wt_p = sec
        _, base_p, _, _ = sample_profile(bsec, z_p)
        h_p = max(0.08, top_p - base_p)
        for sx in (-1.0, 1.0):
            pillars.add_box(sx * (wb_p + wt_p) * 0.48, base_p + h_p * 0.5, z_p, 0.06, h_p, 0.09)

    side_windows = MeshBuilder()
    side_windows.add_smooth_loft(csec, steps_per_seg=5, angular=angular, dome_height=0.02)

    window_trim = MeshBuilder()
    for i in range(len(csec) - 1):
        z0, _, y0, _, w0 = csec[i]
        z1, _, y1, _, w1 = csec[i + 1]
        for sx in (-1.0, 1.0):
            window_trim.add_box(sx * (w0 + w1) * 0.5, (y0 + y1) * 0.5 - 0.02, (z0 + z1) * 0.5, 0.025, 0.025, abs(z1 - z0))

    fuel_door = MeshBuilder()
    _, fq_top, _, fq_wt = sample_profile(bsec, zr + 0.18)
    fuel_door.add_box(fq_wt + 0.02, fq_top - 0.14, zr + 0.18, 0.022, 0.14, 0.16)

    wheels, rims, calipers = MeshBuilder(), MeshBuilder(), MeshBuilder()
    for wz in (zf, zr):
        for sx in (-wx, wx):
            wheels.add_chamfered_tire(sx, wr, wz, wr, ww, segs=36)
            rims.add_multispoke_rim(sx, wr, wz, wr, ww, spokes=10)
            calipers.add_brake_disc_and_caliper(sx, wr, wz, wr, ww)

    mud_flaps = MeshBuilder()
    if spec.get("has_mud_flaps"):
        for wz in (zf, zr):
            for sx in (-wx, wx):
                mud_flaps.add_box(sx, wr * 0.35, wz - wr - 0.05, ww * 0.9, 0.22, 0.03)

    # --- 3. REAR END (Zero-Gap Connected Spoiler + Flush Lights & Diffuser) ---
    trunk_lid = MeshBuilder()
    trunk_lid.add_smooth_loft([
        (rz + 0.06, rear_top - 0.06, rear_top + 0.025, rear_wt * 0.80, rear_wt * 0.78),
        (rz + 0.72, deck_top - 0.06, deck_top + 0.03, rear_wt * 0.84, rear_wt * 0.82),
    ], steps_per_seg=4, angular=angular, dome_height=0.02)

    spoiler = MeshBuilder()
    if spec.get("has_spoiler", True):
        # Pylons ALWAYS start embedded inside deck_top (-0.05m) up to sy -> ZERO FLOATING GAP!
        sy = spec.get("spoiler_y", deck_top + 0.26)
        pylon_h = max(0.14, (sy - deck_top) + 0.06)
        pylon_cy = deck_top - 0.03 + pylon_h * 0.5
        sp_z = rz + 0.24
        spoiler.add_box(0.0, sy, sp_z, w * 0.94, 0.042, 0.26)
        for sx in (-w * 0.47, w * 0.47):
            spoiler.add_box(sx, sy + 0.01, sp_z, 0.028, 0.16, 0.32)
        for sx in (-0.42, 0.42):
            spoiler.add_box(sx, pylon_cy, sp_z + 0.04, 0.045, pylon_h, 0.14)

    rear_windshield = MeshBuilder()
    rear_windshield.add_smooth_loft([
        (csec[0][0], mid_body_top, csec[0][2], csec[0][3] * 0.96, csec[0][4] * 0.96),
        (csec[1][0], mid_body_top + 0.02, csec[1][2], csec[1][3] * 0.96, csec[1][4] * 0.96),
    ], steps_per_seg=4, angular=angular, dome_height=0.02)

    rear_wiper = MeshBuilder()
    if spec.get("has_rear_wiper"):
        rear_wiper.add_box(0.0, csec[0][1] + 0.12, csec[0][0] - 0.05, 0.36, 0.024, 0.03)

    taillights = MeshBuilder()
    tl_y = rear_top - 0.08
    taillights.add_box(0.0, tl_y, rz - 0.01, rear_wt * 1.86, 0.075, 0.06)

    chmsl = MeshBuilder()
    chmsl.add_box(0.0, csec[0][2] - 0.02, csec[0][0] - 0.03, 0.44, 0.032, 0.04)

    rear_fog = MeshBuilder()
    for sx in (-rear_wb * 0.62, rear_wb * 0.62):
        rear_fog.add_box(sx, rear_yb + 0.10, rz - 0.02, 0.18, 0.035, 0.03)

    rear_bumper = MeshBuilder()
    rear_bumper.add_smooth_loft([
        (rz - 0.04, rear_yb + 0.02, tl_y - 0.04, rear_wb * 0.90, rear_wt * 0.88),
        (rz + 0.20, rear_yb, tl_y, hw * 0.95, hw * 0.93),
    ], steps_per_seg=4, angular=angular, dome_height=0.01)

    rear_diffuser = MeshBuilder()
    rear_diffuser.add_box(0.0, rear_yb + 0.01, rz + 0.04, rear_wb * 1.72, 0.11, 0.28)
    for fx in (-0.42, -0.21, 0.0, 0.21, 0.42):
        rear_diffuser.add_box(fx, rear_yb + 0.01, rz - 0.06, 0.032, 0.12, 0.18)

    exhaust_tips = MeshBuilder()
    if spec.get("has_exhaust", True):
        for ex in (-0.46, -0.30, 0.30, 0.46):
            exhaust_tips.add_cylinder_z(ex, rear_yb + 0.03, rz - 0.09, 0.044, 0.22, segs=16)

    rear_badge = MeshBuilder()
    rear_badge.add_box(0.0, tl_y - 0.08, rz - 0.03, 0.34, 0.035, 0.02)

    license_plate = MeshBuilder()
    license_plate.add_box(0.0, rear_yb + 0.16, rz - 0.05, 0.50, 0.11, 0.025)

    rear_sensors = MeshBuilder()
    for sx in (-0.36, 0.0, 0.36):
        rear_sensors.add_cylinder_z(sx, rear_yb + 0.12, rz - 0.05, 0.018, 0.02, segs=10)

    # --- 4. ROOF & UNDERBODY (Flush-fitted roof skin; Roof Rails ONLY on SUV/Truck!) ---
    roof_panel = MeshBuilder()
    roof_panel.add_smooth_loft([
        (csec[0][0], csec[0][2] - 0.04, csec[0][2] + 0.015, csec[0][4] * 0.96, csec[0][4] * 0.92),
        (csec[1][0], csec[1][2] - 0.04, csec[1][2] + 0.02, csec[1][4] * 0.96, csec[1][4] * 0.93),
        (csec[-2][0], csec[-2][2] - 0.04, csec[-2][2] + 0.015, csec[-2][4] * 0.95, csec[-2][4] * 0.91),
    ], steps_per_seg=4, angular=angular, dome_height=0.022)

    sunroof = MeshBuilder()
    sunroof.add_box(0.0, roof_y + 0.022, (csec[1][0] + csec[-2][0]) * 0.5, csec[1][4] * 1.28, 0.022, max(0.42, abs(csec[-2][0] - csec[1][0]) * 0.88))

    shark_fin = MeshBuilder()
    shark_fin.add_box(0.0, csec[1][2] + 0.06, csec[1][0] - 0.25, 0.038, 0.095, 0.19)

    roof_rails = MeshBuilder()
    if spec.get("has_roof_rails", False):
        rail_len = abs(csec[-2][0] - csec[0][0]) * 0.86
        rail_z = (csec[0][0] + csec[-2][0]) * 0.5
        for sx in (-csec[1][4] * 0.85, csec[1][4] * 0.85):
            roof_rails.add_box(sx, roof_y + 0.055, rail_z, 0.048, 0.048, rail_len)

    underbody = MeshBuilder()
    underbody.add_box(0.0, door_yb - 0.01, 0.0, w * 0.80, 0.045, abs(fz - rz) * 0.80)

    return [
        # Front
        {"name": "part_hood", "mesh": hood, "color": paint_rgba, "metallic": m_met, "roughness": m_rough},
        {"name": "part_front_bumper", "mesh": front_bumper, "color": paint_rgba, "metallic": m_met, "roughness": m_rough},
        {"name": "part_front_splitter", "mesh": front_splitter, "color": dark_trim, "metallic": 0.45, "roughness": 0.36},
        {"name": "part_grille", "mesh": grille, "color": dark_trim, "metallic": 0.65, "roughness": 0.32},
        {"name": "part_front_emblem", "mesh": front_emblem, "color": chrome_rgba, "metallic": 0.96, "roughness": 0.12},
        {"name": "part_front_plate", "mesh": front_plate, "color": [0.94, 0.95, 0.97, 1.0], "metallic": 0.2, "roughness": 0.5},
        {"name": "part_headlights", "mesh": headlights, "color": [0.95, 0.98, 1.0, 1.0], "emissive": [0.85, 0.92, 1.0], "metallic": 0.1, "roughness": 0.1},
        {"name": "part_drl", "mesh": drl, "color": [0.92, 0.98, 1.0, 1.0], "emissive": [0.9, 0.96, 1.0], "metallic": 0.1, "roughness": 0.1},
        {"name": "part_fog_lights", "mesh": fog_lights, "color": [0.98, 0.95, 0.82, 1.0], "emissive": [0.85, 0.8, 0.55], "metallic": 0.1, "roughness": 0.15},
        {"name": "part_windshield", "mesh": windshield, "color": glass_rgba, "metallic": 0.92, "roughness": 0.06},
        {"name": "part_wipers", "mesh": wipers, "color": dark_trim, "metallic": 0.3, "roughness": 0.6},
        {"name": "part_front_sensors", "mesh": front_sensors, "color": dark_trim, "metallic": 0.5, "roughness": 0.3},
        # Side
        {"name": "part_front_fender", "mesh": front_fender, "color": paint_rgba, "metallic": m_met, "roughness": m_rough},
        {"name": "part_rear_fender", "mesh": rear_fender, "color": paint_rgba, "metallic": m_met, "roughness": m_rough},
        {"name": "part_wheel_arch_trim", "mesh": wheel_arch_trim, "color": dark_trim, "metallic": 0.3, "roughness": 0.55},
        {"name": "part_door_left", "mesh": door_l, "color": paint_rgba, "metallic": m_met, "roughness": m_rough, "translation": [-hw, door_y, door_hz]},
        {"name": "part_door_right", "mesh": door_r, "color": paint_rgba, "metallic": m_met, "roughness": m_rough, "translation": [hw, door_y, door_hz]},
        {"name": "part_rear_door_left", "mesh": rear_door_l, "color": paint_rgba, "metallic": m_met, "roughness": m_rough, "translation": [-hw, rdoor_y, rear_hz]},
        {"name": "part_rear_door_right", "mesh": rear_door_r, "color": paint_rgba, "metallic": m_met, "roughness": m_rough, "translation": [hw, rdoor_y, rear_hz]},
        {"name": "part_door_handles", "mesh": door_handles, "color": chrome_rgba, "metallic": 0.94, "roughness": 0.15},
        {"name": "part_side_molding", "mesh": side_molding, "color": dark_trim, "metallic": 0.5, "roughness": 0.35},
        {"name": "part_side_skirts", "mesh": side_skirts, "color": dark_trim, "metallic": 0.4, "roughness": 0.4},
        {"name": "part_side_mirrors", "mesh": side_mirrors, "color": paint_rgba, "metallic": m_met, "roughness": m_rough},
        {"name": "part_pillars", "mesh": pillars, "color": dark_trim, "metallic": 0.55, "roughness": 0.30},
        {"name": "part_side_windows", "mesh": side_windows, "color": glass_rgba, "metallic": 0.92, "roughness": 0.06},
        {"name": "part_window_trim", "mesh": window_trim, "color": chrome_rgba, "metallic": 0.94, "roughness": 0.15},
        {"name": "part_fuel_door", "mesh": fuel_door, "color": paint_rgba, "metallic": m_met, "roughness": m_rough},
        {"name": "part_wheels", "mesh": wheels, "color": [0.07, 0.08, 0.10, 1.0], "metallic": 0.08, "roughness": 0.86},
        {"name": "part_rims", "mesh": rims, "color": chrome_rgba, "metallic": 0.95, "roughness": 0.14},
        {"name": "part_brake_calipers", "mesh": calipers, "color": [0.92, 0.15, 0.15, 1.0], "metallic": 0.65, "roughness": 0.25},
        {"name": "part_mud_flaps", "mesh": mud_flaps, "color": dark_trim, "metallic": 0.15, "roughness": 0.8},
        # Rear
        {"name": "part_trunk_lid", "mesh": trunk_lid, "color": paint_rgba, "metallic": m_met, "roughness": m_rough},
        {"name": "part_spoiler", "mesh": spoiler, "color": dark_trim, "metallic": 0.5, "roughness": 0.30},
        {"name": "part_rear_windshield", "mesh": rear_windshield, "color": glass_rgba, "metallic": 0.92, "roughness": 0.06},
        {"name": "part_rear_wiper", "mesh": rear_wiper, "color": dark_trim, "metallic": 0.3, "roughness": 0.6},
        {"name": "part_taillights", "mesh": taillights, "color": [0.95, 0.12, 0.15, 1.0], "emissive": [0.9, 0.08, 0.08], "metallic": 0.1, "roughness": 0.15},
        {"name": "part_chmsl", "mesh": chmsl, "color": [0.95, 0.1, 0.1, 1.0], "emissive": [0.95, 0.08, 0.08], "metallic": 0.1, "roughness": 0.15},
        {"name": "part_rear_fog", "mesh": rear_fog, "color": [0.92, 0.14, 0.14, 1.0], "emissive": [0.75, 0.05, 0.05], "metallic": 0.1, "roughness": 0.2},
        {"name": "part_rear_bumper", "mesh": rear_bumper, "color": paint_rgba, "metallic": m_met, "roughness": m_rough},
        {"name": "part_rear_diffuser", "mesh": rear_diffuser, "color": dark_trim, "metallic": 0.45, "roughness": 0.42},
        {"name": "part_exhaust_tips", "mesh": exhaust_tips, "color": chrome_rgba, "metallic": 0.96, "roughness": 0.12},
        {"name": "part_rear_badge", "mesh": rear_badge, "color": chrome_rgba, "metallic": 0.96, "roughness": 0.12},
        {"name": "part_license_plate", "mesh": license_plate, "color": [0.94, 0.95, 0.97, 1.0], "metallic": 0.2, "roughness": 0.5},
        {"name": "part_rear_sensors", "mesh": rear_sensors, "color": dark_trim, "metallic": 0.5, "roughness": 0.3},
        # Roof & Underbody
        {"name": "part_roof_panel", "mesh": roof_panel, "color": paint_rgba, "metallic": m_met, "roughness": m_rough},
        {"name": "part_sunroof", "mesh": sunroof, "color": [0.05, 0.08, 0.14, 0.88], "metallic": 0.94, "roughness": 0.05},
        {"name": "part_shark_fin", "mesh": shark_fin, "color": dark_trim, "metallic": 0.5, "roughness": 0.28},
        {"name": "part_roof_rails", "mesh": roof_rails, "color": chrome_rgba, "metallic": 0.88, "roughness": 0.22},
        {"name": "part_underbody", "mesh": underbody, "color": [0.06, 0.07, 0.09, 1.0], "metallic": 0.25, "roughness": 0.78},
    ]


CAR_SPECS: dict[str, dict[str, Any]] = {
    "porsche_911_gt3": {
        "default_hex": "#F1F5F9", "metallic": 0.85, "roughness": 0.18, "width": 1.90,
        "front_z": 2.25, "rear_z": -2.25, "wheel_radius": 0.35, "wheel_width": 0.28, "wheel_track": 0.84,
        "wheel_z_front": 1.32, "wheel_z_rear": -1.26, "splitter_y": 0.19, "headlight_y": 0.60, "taillight_y": 0.76,
        "has_spoiler": True, "spoiler_y": 1.14, "has_roof_rails": False, "has_exhaust": True, "has_rear_wiper": False, "has_mud_flaps": False,
        "door_y": 0.58, "door_hinge_z": 0.62,
        "body_sections": [
            (-2.25, 0.28, 0.82, 0.88, 0.82), (-1.55, 0.20, 0.94, 0.96, 0.88), (-0.55, 0.18, 0.92, 0.94, 0.86),
            (0.75, 0.18, 0.84, 0.92, 0.84), (1.65, 0.20, 0.70, 0.88, 0.78), (2.25, 0.22, 0.52, 0.76, 0.62),
        ],
        "cabin_sections": [
            (-1.45, 0.88, 1.00, 0.74, 0.58), (-0.45, 0.88, 1.28, 0.76, 0.62),
            (0.35, 0.84, 1.26, 0.74, 0.60), (1.05, 0.76, 0.86, 0.70, 0.58),
        ],
    },
    "lamborghini_aventador": {
        "default_hex": "#F1F5F9", "metallic": 0.88, "roughness": 0.15, "width": 2.04,
        "front_z": 2.40, "rear_z": -2.35, "wheel_radius": 0.35, "wheel_width": 0.30, "wheel_track": 0.90,
        "wheel_z_front": 1.38, "wheel_z_rear": -1.35, "splitter_y": 0.15, "headlight_y": 0.48, "taillight_y": 0.72,
        "has_spoiler": True, "spoiler_y": 1.08, "has_roof_rails": False, "has_exhaust": True, "has_rear_wiper": False, "has_mud_flaps": False,
        "door_y": 0.50, "door_hinge_z": 0.70,
        "body_sections": [
            (-2.35, 0.22, 0.82, 0.98, 0.90), (-1.45, 0.17, 0.88, 1.02, 0.94), (0.00, 0.15, 0.82, 1.00, 0.92),
            (1.25, 0.16, 0.68, 0.96, 0.86), (2.00, 0.17, 0.48, 0.90, 0.76), (2.40, 0.19, 0.38, 0.80, 0.64),
        ],
        "cabin_sections": [
            (-1.25, 0.82, 0.98, 0.78, 0.58), (-0.20, 0.80, 1.14, 0.76, 0.58),
            (0.55, 0.72, 1.10, 0.72, 0.54), (1.35, 0.62, 0.70, 0.66, 0.52),
        ],
    },
    "ferrari_sf90": {
        "default_hex": "#DC2626", "metallic": 0.86, "roughness": 0.15, "width": 1.97,
        "front_z": 2.34, "rear_z": -2.30, "wheel_radius": 0.35, "wheel_width": 0.29, "wheel_track": 0.87,
        "wheel_z_front": 1.35, "wheel_z_rear": -1.30, "splitter_y": 0.17, "headlight_y": 0.52, "taillight_y": 0.74,
        "has_spoiler": False, "spoiler_y": 1.02, "has_roof_rails": False, "has_exhaust": True, "has_rear_wiper": False, "has_mud_flaps": False,
        "door_y": 0.54, "door_hinge_z": 0.66,
        "body_sections": [
            (-2.30, 0.24, 0.86, 0.92, 0.84), (-1.40, 0.19, 0.92, 0.99, 0.90), (-0.15, 0.17, 0.86, 0.95, 0.86),
            (1.05, 0.18, 0.74, 0.94, 0.84), (1.85, 0.19, 0.56, 0.88, 0.74), (2.34, 0.21, 0.44, 0.74, 0.58),
        ],
        "cabin_sections": [
            (-1.15, 0.86, 1.02, 0.72, 0.54), (-0.15, 0.84, 1.19, 0.74, 0.56),
            (0.50, 0.78, 1.16, 0.70, 0.54), (1.20, 0.68, 0.76, 0.64, 0.50),
        ],
    },
    "mercedes_g63": {
        "default_hex": "#334155", "metallic": 0.76, "roughness": 0.26, "width": 1.98,
        "front_z": 2.35, "rear_z": -2.35, "wheel_radius": 0.44, "wheel_width": 0.30, "wheel_track": 0.88,
        "wheel_z_front": 1.42, "wheel_z_rear": -1.42, "splitter_y": 0.36, "headlight_y": 0.98, "taillight_y": 0.92,
        "has_spoiler": False, "spoiler_y": 1.96, "has_roof_rails": True, "has_exhaust": True, "has_rear_wiper": True, "has_mud_flaps": True,
        "num_doors": 4, "door_y": 0.86, "door_h": 0.62, "door_hinge_z": 0.82, "front_door_len": 0.86, "rear_door_len": 0.82,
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
        "default_hex": "#CBD5E1", "metallic": 0.95, "roughness": 0.20, "width": 2.06, "angular": True,
        "front_z": 2.65, "rear_z": -2.65, "wheel_radius": 0.45, "wheel_width": 0.32, "wheel_track": 0.91,
        "wheel_z_front": 1.65, "wheel_z_rear": -1.58, "splitter_y": 0.38, "headlight_y": 0.96, "taillight_y": 1.20,
        "lightbar": True, "has_spoiler": False, "spoiler_y": 1.38, "has_roof_rails": True, "has_exhaust": False, "has_rear_wiper": False, "has_mud_flaps": True,
        "num_doors": 4, "door_y": 0.86, "door_h": 0.56, "door_hinge_z": 1.05, "front_door_len": 0.96, "rear_door_len": 0.90,
        "body_sections": [
            (-2.65, 0.46, 1.32, 1.01, 0.96), (-0.80, 0.38, 1.26, 1.03, 0.98), (1.10, 0.38, 1.18, 1.03, 0.98),
            (2.45, 0.42, 1.02, 0.98, 0.92), (2.65, 0.45, 0.96, 0.94, 0.88),
        ],
        "cabin_sections": [
            (-2.55, 1.32, 1.34, 0.92, 0.88), (-0.10, 1.24, 1.84, 0.94, 0.74), (1.85, 1.06, 1.24, 0.92, 0.84),
        ],
    },
    "crossover_suv": {
        "default_hex": "#1864C8", "metallic": 0.82, "roughness": 0.20, "width": 1.86,
        "front_z": 2.22, "rear_z": -2.22, "wheel_radius": 0.37, "wheel_width": 0.26, "wheel_track": 0.83,
        "wheel_z_front": 1.34, "wheel_z_rear": -1.32, "splitter_y": 0.25, "headlight_y": 0.84, "taillight_y": 0.96,
        "has_spoiler": False, "spoiler_y": 1.58, "has_roof_rails": True, "has_exhaust": False, "has_rear_wiper": True, "has_mud_flaps": True,
        "num_doors": 4, "door_y": 0.72, "door_h": 0.56, "door_hinge_z": 0.84, "front_door_len": 0.86, "rear_door_len": 0.78,
        "body_sections": [
            (-2.22, 0.32, 1.04, 0.88, 0.82), (-1.55, 0.27, 1.08, 0.93, 0.88), (-0.40, 0.25, 1.04, 0.93, 0.88),
            (0.85, 0.25, 0.98, 0.92, 0.87), (1.75, 0.27, 0.88, 0.88, 0.80), (2.22, 0.30, 0.76, 0.78, 0.66),
        ],
        "cabin_sections": [
            (-2.02, 1.04, 1.54, 0.76, 0.66), (-0.95, 1.06, 1.62, 0.80, 0.70),
            (0.20, 1.02, 1.60, 0.80, 0.68), (1.02, 0.94, 1.08, 0.76, 0.64),
        ],
    },
    "modern_sedan": {
        "default_hex": "#3B82F6", "metallic": 0.84, "roughness": 0.18, "width": 1.86,
        "front_z": 2.34, "rear_z": -2.34, "wheel_radius": 0.35, "wheel_width": 0.25, "wheel_track": 0.83,
        "wheel_z_front": 1.40, "wheel_z_rear": -1.40, "splitter_y": 0.20, "headlight_y": 0.68, "taillight_y": 0.82,
        "has_spoiler": False, "spoiler_y": 0.96, "has_roof_rails": False, "has_exhaust": True, "has_rear_wiper": False, "has_mud_flaps": False,
        "num_doors": 4, "door_y": 0.62, "door_h": 0.48, "door_hinge_z": 0.88, "front_door_len": 0.88, "rear_door_len": 0.82,
        "body_sections": [
            (-2.34, 0.26, 0.92, 0.88, 0.82), (-1.55, 0.21, 0.96, 0.93, 0.88), (0.00, 0.20, 0.94, 0.93, 0.88),
            (1.10, 0.20, 0.86, 0.92, 0.86), (1.90, 0.21, 0.74, 0.86, 0.76), (2.34, 0.23, 0.60, 0.76, 0.64),
        ],
        "cabin_sections": [
            (-1.60, 0.94, 1.10, 0.76, 0.62), (-0.65, 0.94, 1.44, 0.78, 0.66),
            (0.28, 0.90, 1.42, 0.76, 0.64), (1.10, 0.82, 0.94, 0.72, 0.60),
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
        "crossover_suv": ("chassis_crossover_suv", "Urban", "Crossover SUV (5-Door)"),
        "modern_sedan": ("chassis_modern_sedan", "Modern", "4-Door Sedan"),
    }
    chassis_id, brand, model = brand_meta[slug]
    wx, wr, zf, zr = spec["wheel_track"], spec["wheel_radius"], spec["wheel_z_front"], spec["wheel_z_rear"]
    hw, front_z, rear_z = spec["width"] * 0.5, spec["front_z"], spec["rear_z"]
    cab = spec["cabin_sections"]
    c_sec, b_sec, a_sec = cab[0], cab[1], (cab[-2] if len(cab) >= 4 else cab[1])
    door_len, door_y, door_hz = spec.get("door_len", 1.08), spec["door_y"], spec["door_hinge_z"]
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
        {"id": "KP11", "name": "headlight_l_center", "group": "lights", "xyz": r3(-spec["width"] * 0.34, spec["headlight_y"], front_z - 0.08)},
        {"id": "KP12", "name": "headlight_r_center", "group": "lights", "xyz": r3(spec["width"] * 0.34, spec["headlight_y"], front_z - 0.08)},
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
        {"id": "KP23", "name": "spoiler_mount_center", "group": "mounts", "xyz": r3(0.0, spoiler_y, rear_z + 0.24)},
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
        active_count = sum(1 for p in parts if p["mesh"].positions)
        for out_root in (web_dir, godot_dir):
            write_glb(os.path.join(out_root, f"{slug}.glb"), parts)
        skel = compute_24_skeleton(slug, spec)
        skeletons_catalog[skel["chassis_id"]] = skel
        size_kb = os.path.getsize(os.path.join(web_dir, f"{slug}.glb")) / 1024.0
        print(f"Generated flush-fit {slug}.glb ({size_kb:.1f} KB, {active_count} active parts)")

    for target_dir in (web_dir, godot_dir, backend_data_dir):
        with open(os.path.join(target_dir, "anchors_24.json"), "w", encoding="utf-8") as f:
            json.dump(skeletons_catalog, f, indent=2)
        with open(os.path.join(target_dir, "detachable_parts.json"), "w", encoding="utf-8") as f:
            json.dump(DETACHABLE_PARTS_REGISTRY, f, indent=2, ensure_ascii=False)
    print(f"Exported {len(DETACHABLE_PARTS_REGISTRY)} detachable components & anchors_24.json.")


if __name__ == "__main__":
    main()
