from __future__ import annotations

from io import BytesIO
from typing import Any

import httpx
from PIL import Image

from app.models.schemas import AnchorModSuggestion, CreatureProfile, VisionReport
from app.services.ai_pipeline import (
    analyze_creature_heuristic,
    colab_state,
    extract_dominant_palette,
)


ANIME_KEYWORDS = (
    "anime",
    "waifu",
    "miku",
    "genshin",
    "二次元",
    "动漫",
    "萌",
    "兽耳",
    "狐娘",
    "猫娘",
    "机娘",
    "初音",
    "角色",
    "立绘",
)


def _analyze_image_visual_stats(image_bytes: bytes | None) -> dict[str, Any]:
    """Compute real pixel statistics (brightness, saturation, aspect, 2D-flatness proxy) via Pillow."""
    stats = {
        "width": 512,
        "height": 512,
        "avg_brightness": 128.0,
        "avg_saturation": 0.35,
        "is_bright": False,
        "is_vivid": False,
        "env_guess_zh": "自然光或室内展示环境",
    }
    if not image_bytes:
        return stats
    try:
        img = Image.open(BytesIO(image_bytes)).convert("RGB")
        w, h = img.size
        small = img.resize((64, 64))
        hsv = small.convert("HSV")
        hsv_pixels = list(hsv.getdata())
        avg_s = sum(p[1] for p in hsv_pixels) / max(1, len(hsv_pixels)) / 255.0
        avg_v = sum(p[2] for p in hsv_pixels) / max(1, len(hsv_pixels))

        # Check outer border pixels to guess background brightness/tone
        border_v = []
        rgb_px = small.load()
        for x in range(64):
            for y in (0, 1, 62, 63):
                r, g, b = rgb_px[x, y]
                border_v.append((r + g + b) / 3.0)
        bg_bright = sum(border_v) / max(1, len(border_v))

        if bg_bright > 215:
            env = "浅色/雪地或纯白棚拍背景"
        elif bg_bright < 55:
            env = "暗调/夜景或深色赛博背景"
        elif avg_s > 0.48:
            env = "高饱和度彩色场景或二次元插画背景"
        else:
            env = "自然柔和光影环境"

        stats.update(
            {
                "width": w,
                "height": h,
                "avg_brightness": round(avg_v, 1),
                "avg_saturation": round(avg_s, 2),
                "is_bright": avg_v > 170,
                "is_vivid": avg_s > 0.45,
                "env_guess_zh": env,
            }
        )
    except Exception:
        pass
    return stats


def _build_anchor_mod_plan(
    creature: CreatureProfile,
    subject_type: str,
    palette: list[str],
    anime_tags: list[str],
) -> list[AnchorModSuggestion]:
    """Translate extracted image features into concrete BioMorph-24 vehicle anchor modifications."""
    primary = palette[0] if palette else "#D4AF37"
    secondary = palette[1] if len(palette) > 1 else "#1E293B"
    accent = palette[2] if len(palette) > 2 else "#38BDF8"

    plan: list[AnchorModSuggestion] = [
        AnchorModSuggestion(
            visual_feature=f"主体主色调 ({primary}) 与表面质感 ({creature.texture_style})",
            target_part_id="part_hood",
            target_part_label="引擎盖 & 车身主漆",
            anchor_kp="KP21",
            modification_zh=f"将提取到的主色 {primary} 映射至车身主漆与引擎盖，搭配 {creature.texture_style} 金属清漆质感。",
            suggested_hex=primary,
        ),
        AnchorModSuggestion(
            visual_feature="眼部/瞳色与前脸神态特征",
            target_part_id="part_headlights",
            target_part_label="前大灯 / 日行灯 (DRL)",
            anchor_kp="KP11 / KP12",
            modification_zh=f"根据主体眼神凌厉度重塑矩阵大灯轮廓，日行灯采用点缀色 {accent} 发光灯带。",
            suggested_hex=accent,
        ),
    ]

    if subject_type == "anime_character":
        tag_hint = "、".join(anime_tags[:3]) if anime_tags else "二次元发型/配饰轮廓"
        plan.append(
            AnchorModSuggestion(
                visual_feature=f"动漫角色标志性轮廓 ({tag_hint})",
                target_part_id="part_spoiler",
                target_part_label="尾翼 / 车顶扰流造型",
                anchor_kp="KP22",
                modification_zh="将角色发型飘逸线条或头饰（如兽耳/丝带）抽象为双片式空气动力学尾翼与导流鳍片。",
                suggested_hex=secondary,
            )
        )
        plan.append(
            AnchorModSuggestion(
                visual_feature="服装撞色细节与腰线配饰",
                target_part_id="part_side_skirts",
                target_part_label="侧裙 & 车身侧面",
                anchor_kp="KP17 / KP18",
                modification_zh=f"提取角色服饰配色 {secondary} 应用于侧裙、后视镜壳与刹车卡钳撞色点缀。",
                suggested_hex=secondary,
            )
        )
    elif "winged" in creature.traits or "mythical" in creature.traits:
        plan.append(
            AnchorModSuggestion(
                visual_feature="羽翼 / 龙翼展开轮廓",
                target_part_id="part_spoiler",
                target_part_label="高下压力大尾翼",
                anchor_kp="KP22",
                modification_zh="在后备箱锚点 KP22 装配仿生羽翼式大尾翼与碳纤维风刀，强化高速下压力。",
                suggested_hex=secondary,
            )
        )
        plan.append(
            AnchorModSuggestion(
                visual_feature="鳞片 / 羽毛空气动力纹理",
                target_part_id="part_doors",
                target_part_label="曲面车门 & 翼子板",
                anchor_kp="KP17 / KP18",
                modification_zh="车门与前后翼子板采用仿生鳞甲/羽毛压纹与进气导流开孔。",
                suggested_hex=primary,
            )
        )
    elif "armored" in creature.traits or "heavy" in creature.traits:
        plan.append(
            AnchorModSuggestion(
                visual_feature="厚重装甲皮肤与宽厚体格",
                target_part_id="part_front_bumper",
                target_part_label="前保险杠 & 宽体轮眉",
                anchor_kp="KP24",
                modification_zh="前保险杠与四轮轮眉加宽加厚，采用哑光凯夫拉装甲折面与机甲加强筋。",
                suggested_hex=secondary,
            )
        )
    else:
        plan.append(
            AnchorModSuggestion(
                visual_feature="敏捷流线体型与捕食者姿态",
                target_part_id="part_rear_diffuser",
                target_part_label="后扩散器 & 尾翼",
                anchor_kp="KP23",
                modification_zh="降低车身悬架并加装多鳍片碳纤维后扩散器与低风阻小鸭尾，呈现低趴俯冲姿态。",
                suggested_hex=secondary,
            )
        )

    return plan


def extract_vision_features(
    filename: str,
    image_bytes: bytes | None,
    hint: str | None = None,
) -> tuple[CreatureProfile, VisionReport]:
    """Unified Image Feature Extraction:
    1) Primary: Calls live Colab GPU server (Qwen2.5-VL + WD14 Tagger v3 + SigLIP/DINOv2) when online.
    2) Fallback: Local multi-signal visual analysis + structured Chinese description + BioMorph-24 anchor plan.
    """
    # 1) Try live Colab VLM endpoint if registered & online
    if colab_state.vlm_endpoint and not colab_state.force_fallback and image_bytes:
        try:
            with httpx.Client(timeout=25.0) as client:
                resp = client.post(
                    f"{colab_state.vlm_endpoint}/vlm/analyze",
                    files={"file": (filename, image_bytes, "image/png")},
                    data={"hint": hint or ""},
                )
            if resp.status_code == 200:
                payload = resp.json()
                palette = payload.get("palette") or extract_dominant_palette(image_bytes)
                creature = CreatureProfile(
                    name=payload.get("species_or_character", "Bio Creature"),
                    category=payload.get("category", "other"),
                    confidence=float(payload.get("confidence", 0.95)),
                    traits=payload.get("traits") or ["agile", "high_speed"],
                    palette=palette,
                    texture_style=payload.get("texture_style", "metallic_bio"),
                )
                subject_type = payload.get("subject_type", "animal")
                anime_tags = payload.get("anime_tags") or []
                raw_plan = payload.get("anchor_mod_plan")
                anchor_plan = (
                    [AnchorModSuggestion(**item) for item in raw_plan]
                    if raw_plan
                    else _build_anchor_mod_plan(creature, subject_type, palette, anime_tags)
                )
                report = VisionReport(
                    subject_type=subject_type,
                    species_or_character=creature.name,
                    summary_zh=payload.get("summary_zh", f"识别到主体：{creature.name}"),
                    appearance_details=payload.get("appearance_details", ""),
                    pose_and_expression=payload.get("pose_and_expression", ""),
                    background_env=payload.get("background_env", ""),
                    style_modality=payload.get("style_modality", "photorealistic"),
                    anime_tags=anime_tags,
                    embedding_model=payload.get("embedding_model", "siglip-so400m + dinov2-base"),
                    extractor_used=payload.get("extractor_used", "colab_qwen2.5_vl + wd14_v3 + dinov2"),
                    anchor_mod_plan=anchor_plan,
                )
                return creature, report
        except Exception:
            pass

    # 2) Local structured fallback (works immediately without GPU)
    probe = f"{hint or ''} {filename}".lower()
    stats = _analyze_image_visual_stats(image_bytes)
    palette = extract_dominant_palette(image_bytes)
    is_anime = any(k in probe for k in ANIME_KEYWORDS)

    if is_anime:
        is_fox_girl = any(k in probe for k in ("fox", "狐", "白"))
        is_miku = any(k in probe for k in ("miku", "初音"))
        char_name = (
            "Anime White Fox Character (白狐二次元角色)"
            if is_fox_girl
            else "Cyber Idol Miku-Style (赛博歌姬动漫角色)"
            if is_miku
            else f"Anime Character ({hint.strip()})" if hint and hint.strip() else "Anime Character (二次元动漫角色)"
        )
        anime_tags = (
            ["1girl", "fox_ears", "white_hair", "fox_tail", "kimono_trim", "glowing_eyes"]
            if is_fox_girl
            else ["1girl", "twintails", "cyan_hair", "cyberpunk_outfit", "headphones"]
            if is_miku
            else ["anime_style", "cel_shading", "expressive_eyes", "stylized_hair", "vivid_palette"]
        )
        creature = CreatureProfile(
            name=char_name,
            category="fantasy",
            confidence=0.91,
            traits=["agile", "high_speed", "mythical"],
            palette=palette,
            texture_style="pearl_anime_metallic",
        )
        report = VisionReport(
            subject_type="anime_character",
            species_or_character=char_name,
            summary_zh=(
                f"图片主体识别为二次元动漫角色「{char_name}」。画面主色调为 {palette[0]}（辅色 {palette[1]} / 点缀 {palette[2]}），"
                f"色彩风格偏向二次元赛璐璐/插画质感，适合将其发色、瞳色与标志性服饰轮廓映射到车身漆面、发光日行灯与空气动力尾翼。"
            ),
            appearance_details=f"提取主色 {palette[0]} / {palette[1]} / {palette[2]}，分辨率 {stats['width']}×{stats['height']}，饱和度 {stats['avg_saturation']}",
            pose_and_expression="角色主体居中，具有鲜明的轮廓剪影与眼神焦点（连接 Colab Qwen2.5-VL + WD14 Tagger 后可精确识别具体角色名与微表情）",
            background_env=stats["env_guess_zh"],
            style_modality="anime_2d",
            anime_tags=anime_tags,
            embedding_model="siglip-so400m + wd14-eva02-v3 (fallback)",
            extractor_used="local_vision_fallback (connect Colab Notebook 06 for Qwen2.5-VL + WD14)",
            anchor_mod_plan=_build_anchor_mod_plan(creature, "anime_character", palette, anime_tags),
        )
        return creature, report

    # Animal / Mythical Creature path
    creature = analyze_creature_heuristic(filename, image_bytes, hint)
    subj_type = "mythical_creature" if creature.category == "fantasy" else "animal"
    trait_str = "、".join(creature.traits)
    report = VisionReport(
        subject_type=subj_type,
        species_or_character=creature.name,
        summary_zh=(
            f"图片主体识别为「{creature.name}」（类别：{creature.category}），核心生物特征包含：{trait_str}。"
            f"从图像像素中提取到主色 {palette[0]}、辅色 {palette[1]}、点缀色 {palette[2]}，"
            f"已自动生成对应的 BioMorph-24 车身锚点改造建议。"
        ),
        appearance_details=f"主色调 {palette[0]} / 辅色 {palette[1]} / 点缀 {palette[2]}，表面纹理倾向 {creature.texture_style}，画面平均亮度 {stats['avg_brightness']}",
        pose_and_expression="主体轮廓清晰，具备可提取的形态长宽比与边缘锐度特征（连接 Colab Qwen2.5-VL + DINOv2 后可输出精确品种、动作姿态与细粒度毛发/鳞片描述）",
        background_env=stats["env_guess_zh"],
        style_modality="illustration" if stats["is_vivid"] else "photorealistic",
        anime_tags=[],
        embedding_model="dinov2-base + siglip-so400m (fallback)",
        extractor_used="local_vision_fallback (connect Colab Notebook 06 for Qwen2.5-VL + DINOv2)",
        anchor_mod_plan=_build_anchor_mod_plan(creature, subj_type, palette, []),
    )
    return creature, report
