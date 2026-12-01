import json
import httpx

from app.services.supabase_client import SupabaseRestClient


def test_supabase_client_auth_storage_and_postgrest() -> None:
    calls: list[tuple[str, str]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append((request.method, request.url.path))
        if request.url.path == "/auth/v1/user":
            assert request.headers["Authorization"] == "Bearer test-jwt"
            return httpx.Response(200, json={"id": "uuid-user-1"})
        if request.url.path == "/rest/v1/profiles":
            return httpx.Response(200, json=[{"role": "admin"}])
        if request.url.path.startswith("/storage/v1/object/creature-uploads/"):
            assert request.headers["x-upsert"] == "true"
            return httpx.Response(200, json={"Key": "creature-uploads/u1/eagle.png"})
        if request.url.path == "/rest/v1/system_settings" and request.method == "POST":
            body = json.loads(request.content.decode())
            assert body["key"] == "colab_inference"
            return httpx.Response(201, json=[body])
        if request.url.path == "/rest/v1/trait_vehicle_weights" and request.method == "PATCH":
            body = json.loads(request.content.decode())
            return httpx.Response(200, json=[{"id": 1, "trait_key": "winged", "part_id": "chassis_fighter_jet", "weight": body["weight"], "sample_count": 11, "is_locked": False}])
        return httpx.Response(404)

    client = SupabaseRestClient(
        base_url="https://demo.supabase.co",
        service_key="service-secret",
        anon_key="anon-key",
        transport=httpx.MockTransport(handler),
    )

    assert client.enabled is True

    uid, role = client.verify_user_jwt("test-jwt")
    assert uid == "uuid-user-1"
    assert role == "admin"

    public_url = client.upload_storage_object("creature-uploads", "u1/eagle.png", b"png-bytes", "image/png")
    assert public_url == "https://demo.supabase.co/storage/v1/object/public/creature-uploads/u1/eagle.png"

    saved = client.save_colab_settings({"sd_endpoint": "https://colab.trycloudflare.com", "force_fallback": False})
    assert saved[0]["key"] == "colab_inference"

    updated = client.update("trait_vehicle_weights", {"id": "eq.1"}, {"weight": 2.48})
    assert updated[0]["weight"] == 2.48

    assert len(calls) == 5
