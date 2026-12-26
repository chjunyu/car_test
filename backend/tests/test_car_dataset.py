from io import BytesIO
from fastapi.testclient import TestClient
from openpyxl import load_workbook
from PIL import Image

from app.main import app


client = TestClient(app)


def _sample_car_png_bytes() -> bytes:
    img = Image.new("RGB", (320, 180), color=(210, 35, 42))
    buf = BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def test_car_dataset_generate_edit_confirm_and_export_excel() -> None:
    # 1. Upload original car photo -> generate 3D model & 24 initial anchors
    res = client.post(
        "/api/v1/dataset/generate-3d-anchors",
        files={"file": ("ferrari_sf90_red.png", _sample_car_png_bytes(), "image/png")},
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
    assert len(draft["anchors"]) == 24

    # 2. User edits an anchor coordinate and marks verified
    draft["anchors"][0]["xyz"] = [-0.92, 0.36, 1.38]
    draft["anchors"][0]["verified"] = True
    draft["anchors"][0]["note"] = "Left front wheel verified"
    draft["verified"] = True

    save_res = client.post("/api/v1/dataset/records", json=draft)
    assert save_res.status_code == 200
    saved = save_res.json()
    assert saved["record_id"] == draft["record_id"]
    assert saved["verified"] is True
    assert saved["anchors"][0]["xyz"] == [-0.92, 0.36, 1.38]

    # 3. Verify record appears in library list
    list_res = client.get("/api/v1/dataset/records")
    assert list_res.status_code == 200
    ids = [r["record_id"] for r in list_res.json()]
    assert saved["record_id"] in ids

    # 4. Export Excel (.xlsx) and verify both AI-training sheets
    xlsx_res = client.get("/api/v1/dataset/export/excel")
    assert xlsx_res.status_code == 200
    assert "spreadsheetml.sheet" in xlsx_res.headers["content-type"]

    wb = load_workbook(BytesIO(xlsx_res.content))
    assert "car_dataset" in wb.sheetnames
    assert "anchors_long_format" in wb.sheetnames
    ws1 = wb["car_dataset"]
    ws2 = wb["anchors_long_format"]
    assert ws1.max_row >= 2
    assert ws2.max_row >= 25  # header + 24 anchors

    # 5. Clean up test record
    del_res = client.delete(f"/api/v1/dataset/records/{saved['record_id']}")
    assert del_res.status_code == 200
