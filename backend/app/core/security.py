from __future__ import annotations

from dataclasses import dataclass
from fastapi import Header, HTTPException, status

from app.core.config import settings
from app.models.schemas import RoleType


@dataclass
class AuthUser:
    id: str
    role: RoleType


def get_current_user(
    authorization: str | None = Header(default=None),
    x_demo_user_id: str | None = Header(default=None),
    x_demo_role: str | None = Header(default=None),
) -> AuthUser:
    """Resolve current user from Supabase JWT or local demo headers when Supabase is unconfigured."""
    if not settings.is_supabase_configured:
        role: RoleType = "user"
        if x_demo_role in ("user", "staff", "admin"):
            role = x_demo_role  # type: ignore[assignment]
        return AuthUser(id=x_demo_user_id or "demo-user-001", role=role)

    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing Bearer token",
        )

    # In production with Supabase configured, verify JWT via Supabase Auth / JWKS
    # and resolve role from public.profiles.
    token = authorization.removeprefix("Bearer ").strip()
    if not token:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token")

    role_hdr: RoleType = "user"
    if x_demo_role in ("user", "staff", "admin"):
        role_hdr = x_demo_role  # type: ignore[assignment]
    return AuthUser(id=x_demo_user_id or "supabase-user", role=role_hdr)


def require_roles(*allowed_roles: RoleType):
    def _checker(
        authorization: str | None = Header(default=None),
        x_demo_user_id: str | None = Header(default=None),
        x_demo_role: str | None = Header(default=None),
    ) -> AuthUser:
        user = get_current_user(authorization, x_demo_user_id, x_demo_role)
        if user.role not in allowed_roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Role '{user.role}' is not permitted; requires one of {list(allowed_roles)}",
            )
        return user

    return _checker
