from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_list_five_brand_24pt_skeletons() -> None:
    res = client.get("/api/v1/ai/skeletons")
    assert res.status_code == 200
    data = res.json()
    assert len(data) == 5
    for skel in data:
        assert skel["standard"] == "BioMorph-24 (ApolloCar3D Subset)"
        assert skel["unit"] == "meters"
        assert len(skel["keypoints"]) == 24
        assert "wheelbase_m" in skel["metrics"]
        assert "door_length_m" in skel["metrics"]


def test_pnp_alignment_with_four_wheel_and_pillar_keypoints() -> None:
    res = client.post(
        "/api/v1/ai/pnp-align",
        json={
            "chassis_id": "chassis_porsche_911",
            "image_width": 1280,
            "image_height": 720,
            "keypoints_2d": [
                {"keypoint_id": "KP01", "u": 480, "v": 440},
                {"keypoint_id": "KP02", "u": 800, "v": 440},
                {"keypoint_id": "KP05", "u": 530, "v": 290},
                {"keypoint_id": "KP06", "u": 750, "v": 290},
                {"keypoint_id": "KP21", "u": 640, "v": 380},
            ],
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["chassis_id"] == "chassis_porsche_911"
    assert body["matched_keypoints"] == 5
    assert len(body["translation_m"]) == 3
    assert "hood_ornament_mount" in body["mount_anchors"]
    assert "spoiler_mount_center" in body["mount_anchors"]


def test_detachable_parts_and_single_part_redesign() -> None:
    parts_res = client.get("/api/v1/ai/detachable-parts")
    assert parts_res.status_code == 200
    parts = parts_res.json()
    assert len(parts) == 31
    zones = {p["zone"] for p in parts}
    assert zones == {"front", "side", "rear", "roof_underbody"}

    redesign = client.post(
        "/api/v1/ai/redesign-part",
        json={
            "chassis_id": "chassis_porsche_911",
            "part_id": "part_hood",
            "prompt": "dragon scale carbon fiber vented hood",
            "creature_name": "Crimson Dragon",
        },
    )
    assert redesign.status_code == 200
    rb = redesign.json()
    assert rb["part_id"] == "part_hood"
    assert rb["suggested_material"] == "carbon"
    assert rb["anchor_kp"] == "KP21"
