from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

import httpx

from app.core.config import settings


class SupabaseRestClient:
    """Lightweight async/sync-safe client for Supabase PostgREST, Auth, and Storage APIs.

    Uses standard httpx so no heavy native dependencies are required.
    Automatically activates when SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are set.
    """

    def __init__(
        self,
        base_url: str | None = None,
        service_key: str | None = None,
        anon_key: str | None = None,
        transport: httpx.BaseTransport | None = None,
    ) -> None:
        self._base_url = (base_url if base_url is not None else settings.supabase_url).rstrip("/")
        self._service_key = service_key if service_key is not None else settings.supabase_service_role_key
        self._anon_key = anon_key if anon_key is not None else (settings.supabase_anon_key or self._service_key)
        self._transport = transport

    @property
    def enabled(self) -> bool:
        if not (self._base_url and self._service_key):
            return False
        lower_url = self._base_url.lower()
        lower_key = self._service_key.lower()
        if "your_project" in lower_url or "your-project" in lower_url or "your-supabase" in lower_key:
            return False
        return True

    def _client(self) -> httpx.Client:
        return httpx.Client(base_url=self._base_url, timeout=15.0, transport=self._transport)

    def _service_headers(self, extra: dict[str, str] | None = None) -> dict[str, str]:
        headers = {
            "apikey": self._service_key,
            "Authorization": f"Bearer {self._service_key}",
            "Content-Type": "application/json",
            "Prefer": "return=representation",
        }
        if extra:
            headers.update(extra)
        return headers

    # ------------------------------------------------------------------
    # Auth: Verify Supabase JWT & Resolve Profile Role
    # ------------------------------------------------------------------
    def verify_user_jwt(self, access_token: str) -> tuple[str, str]:
        """Validate Bearer JWT via Supabase Auth and fetch user role from public.profiles."""
        with self._client() as client:
            auth_res = client.get(
                "/auth/v1/user",
                headers={
                    "apikey": self._anon_key,
                    "Authorization": f"Bearer {access_token}",
                },
            )
            auth_res.raise_for_status()
            user_data = auth_res.json()
            user_id = str(user_data["id"])

            prof_res = client.get(
                "/rest/v1/profiles",
                params={"id": f"eq.{user_id}", "select": "role"},
                headers=self._service_headers(),
            )
            prof_res.raise_for_status()
            rows = prof_res.json()
            role = rows[0]["role"] if rows else "user"
            return user_id, role

    # ------------------------------------------------------------------
    # Storage: Upload Binary Assets (Creature Images / Previews / GLB)
    # ------------------------------------------------------------------
    def upload_storage_object(
        self,
        bucket: str,
        object_path: str,
        data: bytes,
        content_type: str = "image/png",
    ) -> str:
        clean_path = object_path.lstrip("/")
        with self._client() as client:
            res = client.post(
                f"/storage/v1/object/{bucket}/{clean_path}",
                content=data,
                headers={
                    "apikey": self._service_key,
                    "Authorization": f"Bearer {self._service_key}",
                    "Content-Type": content_type,
                    "x-upsert": "true",
                },
            )
            res.raise_for_status()
        return f"{self._base_url}/storage/v1/object/public/{bucket}/{clean_path}"

    # ------------------------------------------------------------------
    # Generic PostgREST CRUD Helpers
    # ------------------------------------------------------------------
    def select(self, table: str, params: dict[str, str] | None = None) -> list[dict[str, Any]]:
        with self._client() as client:
            res = client.get(f"/rest/v1/{table}", params=params or {}, headers=self._service_headers())
            res.raise_for_status()
            return res.json()

    def insert(self, table: str, payload: dict[str, Any] | list[dict[str, Any]]) -> list[dict[str, Any]]:
        with self._client() as client:
            res = client.post(f"/rest/v1/{table}", json=payload, headers=self._service_headers())
            res.raise_for_status()
            return res.json()

    def upsert(
        self,
        table: str,
        payload: dict[str, Any] | list[dict[str, Any]],
        on_conflict: str,
    ) -> list[dict[str, Any]]:
        with self._client() as client:
            res = client.post(
                f"/rest/v1/{table}",
                params={"on_conflict": on_conflict},
                json=payload,
                headers=self._service_headers({"Prefer": "resolution=merge-duplicates,return=representation"}),
            )
            res.raise_for_status()
            return res.json()

    def update(self, table: str, filters: dict[str, str], payload: dict[str, Any]) -> list[dict[str, Any]]:
        with self._client() as client:
            res = client.patch(
                f"/rest/v1/{table}",
                params=filters,
                json=payload,
                headers=self._service_headers(),
            )
            res.raise_for_status()
            return res.json()

    # ------------------------------------------------------------------
    # Domain Convenience Methods
    # ------------------------------------------------------------------
    def save_colab_settings(self, value: dict[str, Any]) -> list[dict[str, Any]]:
        return self.upsert(
            "system_settings",
            {"key": "colab_inference", "value": value, "updated_at": datetime.now(timezone.utc).isoformat()},
            on_conflict="key",
        )

    def get_colab_settings(self) -> dict[str, Any] | None:
        rows = self.select("system_settings", {"key": "eq.colab_inference", "select": "value"})
        return rows[0]["value"] if rows else None


supabase_client = SupabaseRestClient()
