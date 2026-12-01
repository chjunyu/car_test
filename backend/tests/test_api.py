from io import BytesIO
from PIL import Image
from fastapi.testclient import TestClient

from app.core.config import settings
from app.main import app

client = TestClient(app)


def _sample_png_bytes() -> bytes:
    img = Image.new("RGB", (64, 64), color=(212, 175, 55))
    buf = BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def test_health() -> None:
    res = client.get("/health")
    assert res.status_code == 200
    assert res.json()["status"] == "ok"


def test_analyze_creature_and_hitl_weight_update() -> None:
    res = client.post(
        "/api/v1/ai/analyze-creature",
        files={"file": ("golden_eagle.png", _sample_png_bytes(), "image/png")},
        data={"creature_hint": "eagle"},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["creature"]["name"] == "Golden Eagle"
    assert body["vehicle_config"]["chassis_id"] == "chassis_fighter_jet"
    assert body["aero_metrics"]["aero_grade"] in ("S", "A", "B", "C")

    # Fetch weight before rating
    weights_before = client.get("/api/v1/admin/weights", headers={"x-demo-role": "admin"}).json()
    target = next(w for w in weights_before if w["trait_key"] == "winged" and w["part_id"] == "chassis_fighter_jet")
    old_w = target["weight"]

    # Submit 5-star rating -> weight should increase by +0.08
    rate_res = client.post(
        "/api/v1/ai/builds/bld_test/rate",
        json={"traits": ["winged"], "part_ids": ["chassis_fighter_jet"], "rating": 5},
    )
    assert rate_res.status_code == 200
    assert rate_res.json()[0]["weight"] == round(old_w + 0.08, 4)

    # Admin locks weight -> subsequent rating should NOT change weight
    lock_res = client.patch(
        f"/api/v1/admin/weights/{target['id']}",
        headers={"x-demo-role": "admin"},
        json={"is_locked": True},
    )
    assert lock_res.status_code == 200
    assert lock_res.json()["is_locked"] is True

    locked_rate = client.post(
        "/api/v1/ai/builds/bld_test/rate",
        json={"traits": ["winged"], "part_ids": ["chassis_fighter_jet"], "rating": 1},
    )
    assert locked_rate.status_code == 200
    assert locked_rate.json() == []


def test_colab_heartbeat_and_fallback_routing() -> None:
    # Without Colab heartbeat -> should fail-safe to fallback cache
    fallback_job = client.post(
        "/api/v1/ai/generate-concept",
        json={"creature_name": "Shark", "prompt": "shark sports car", "job_type": "concept_image"},
    )
    assert fallback_job.status_code == 200
    assert fallback_job.json()["fallback_used"] is True
    assert fallback_job.json()["route_used"] == "fallback_cache"

    # Register Colab heartbeat -> should route to colab
    hb = client.post(
        "/api/v1/admin/colab/heartbeat",
        headers={"x-colab-secret": settings.colab_heartbeat_secret},
        json={"sd_endpoint": "https://demo.trycloudflare.com"},
    )
    assert hb.status_code == 200
    assert hb.json()["colab_online"] is True

    live_job = client.post(
        "/api/v1/ai/generate-concept",
        json={"creature_name": "Dragon", "prompt": "dragon hover flyer", "job_type": "concept_image"},
    )
    assert live_job.status_code == 200
    assert live_job.json()["fallback_used"] is False
    assert live_job.json()["route_used"] == "colab"


def test_order_quote_and_fulfillment_state_machine() -> None:
    # User creates order
    create_res = client.post(
        "/api/v1/orders",
        headers={"x-demo-user-id": "user-42", "x-demo-role": "user"},
        json={"build_id": "bld_123", "base_price": 18500},
    )
    assert create_res.status_code == 200
    order_id = create_res.json()["id"]

    # Normal user cannot quote
    forbidden = client.patch(
        f"/api/v1/staff/orders/{order_id}/quote",
        headers={"x-demo-role": "user"},
        json={"quoted_price": 19900},
    )
    assert forbidden.status_code == 403

    # Staff quotes order
    quoted = client.patch(
        f"/api/v1/staff/orders/{order_id}/quote",
        headers={"x-demo-role": "staff"},
        json={"quoted_price": 19900, "quote_note": "Includes carbon aero wrap"},
    )
    assert quoted.status_code == 200
    assert quoted.json()["status"] == "quoted"

    # User completes mock payment
    paid = client.post(
        f"/api/v1/orders/{order_id}/pay",
        headers={"x-demo-user-id": "user-42", "x-demo-role": "user"},
    )
    assert paid.status_code == 200
    assert paid.json()["status"] == "paid_mock"

    # Staff advances fulfillment: in_production -> ready_to_install -> shipped -> completed
    for next_st in ("in_production", "ready_to_install", "shipped", "completed"):
        step = client.patch(
            f"/api/v1/staff/orders/{order_id}/status",
            headers={"x-demo-role": "staff"},
            json={"status": next_st},
        )
        assert step.status_code == 200
        assert step.json()["status"] == next_st
