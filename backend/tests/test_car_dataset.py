from io import BytesIO
from fastapi.testclient import TestClient
from openpyxl import load_workbook
from PIL import Image

from app.main import app


client = TestClient(app)


def _sample_car_png_bytes(color: tuple[int, int, int] = (210, 35, 42)) -> bytes:
    img = Image.new("RGB", (320, 180), color=color)
    buf = BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def test_car_dataset_multi_angle_49_anchors_and_export_excel() -> None:
    # 1. Upload 4 angles (front, rear, side_left, top_roof) -> generate 3D model & 49 exterior anchors
    res = client.post(
        "/api/v1/dataset/generate-3d-anchors",
        files={
            "front": ("sf90_front.png", _sample_car_png_bytes(), "image/png"),
            "rear": ("sf90_rear.png", _sample_car_png_bytes(), "image/png"),
            "side_left": ("sf90_left.png", _sample_car_png_bytes(), "image/png"),
            "top_roof": ("sf90_roof.png", _sample_car_png_bytes(), "image/png"),
        },
        data={
            "brand_hint": "Ferrari",
            "model_hint": "SF90 Spider",
            "type_hint": "supercar",
            "body_style": "convertible",
            "year": "2025",
        },
    )
    assert res.status_code == 200
    draft = res.json()
    assert draft["brand"] == "Ferrari"
    assert draft["model_name"] == "SF90 Spider"
    assert draft["vehicle_type"] == "supercar"
    assert draft["base_chassis_id"] == "chassis_ferrari_sf90"
    assert len(draft["angle_images"]) == 4
    assert len(draft["anchors"]) == 49

    # Check 4-zone counts: Front 13, Side 17, Rear 15, Roof 4
    by_zone = {z: [a for a in draft["anchors"] if a["zone"] == z] for z in ("front", "side", "rear", "roof")}
    assert len(by_zone["front"]) == 13
    assert len(by_zone["side"]) == 17
    assert len(by_zone["rear"]) == 15
    assert len(by_zone["roof"]) == 4

    # Front anchor should be observed_from_photo; side_right (fuel door S13) should be inferred_needs_photo
    f01 = next(a for a in draft["anchors"] if a["id"] == "F01")
    s13 = next(a for a in draft["anchors"] if a["id"] == "S13")
    t04 = next(a for a in draft["anchors"] if a["id"] == "T04")
    assert f01["evidence_status"] == "observed_from_photo"
    assert s13["evidence_status"] == "inferred_needs_photo"
    assert t04["equipped"] is False  # Ferrari doesn't equip roof rails by default

    # 2. User edits an anchor coordinate & verifies
    draft["anchors"][0]["xyz"] = [0.0, 0.88, 1.42]
    draft["anchors"][0]["verified"] = True
    draft["anchors"][0]["note"] = "Hood front center verified from front photo"
    draft["verified"] = True

    save_res = client.post("/api/v1/dataset/records", json=draft)
    assert save_res.status_code == 200
    saved = save_res.json()
    assert saved["record_id"] == draft["record_id"]
    assert saved["verified"] is True

    # 3. Export Excel (.xlsx) and verify both sheets (car_dataset + 49-row anchors_long_format)
    xlsx_res = client.get("/api/v1/dataset/export/excel")
    assert xlsx_res.status_code == 200
    assert "spreadsheetml.sheet" in xlsx_res.headers["content-type"]

    wb = load_workbook(BytesIO(xlsx_res.content))
    assert "car_dataset" in wb.sheetnames
    assert "anchors_long_format" in wb.sheetnames
    assert wb["car_dataset"].max_row >= 2
    assert wb["anchors_long_format"].max_row >= 50  # header + 49 anchors

    # 4. Clean up test record
    del_res = client.delete(f"/api/v1/dataset/records/{saved['record_id']}")
    assert del_res.status_code == 200


def test_import_external_glb_and_serve_model() -> None:
    fake_glb = b"glTF\x02\x00\x00\x00\x14\x00\x00\x00\x00\x00\x00\x00JSON"
    res = client.post(
        "/api/v1/dataset/upload-glb",
        files={"file": ("nissan_qashqai_highres.glb", fake_glb, "model/gltf-binary")},
        data={"brand_hint": "Nissan", "model_hint": "Qashqai 2025", "type_hint": "suv"},
    )
    assert res.status_code == 200
    rec = res.json()
    assert rec["reconstruction_source"] == "imported_highres_glb"
    assert rec["brand"] == "Nissan"
    assert len(rec["anchors"]) == 49
    assert rec["glb_url"].endswith(f"{rec['record_id']}.glb")

    # Verify the uploaded GLB is immediately served back by FastAPI
    dl = client.get(f"/api/v1/dataset/models/{rec['record_id']}.glb")
    assert dl.status_code == 200
    assert dl.content[:4] == b"glTF"

