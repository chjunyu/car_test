from __future__ import annotations

from fastapi import APIRouter, Depends, Query

from app.core.security import AuthUser, get_current_user, require_roles
from app.models.schemas import (
    CreateOrderRequest,
    OrderResponse,
    QuoteOrderRequest,
    UpdateOrderStatusRequest,
)
from app.services.order_state import order_service

router = APIRouter(tags=["Orders & Staff"])


@router.post("/orders", response_model=OrderResponse)
async def create_order(
    payload: CreateOrderRequest,
    user: AuthUser = Depends(get_current_user),
) -> OrderResponse:
    return order_service.create_order(user.id, payload.build_id, payload.base_price)


@router.get("/orders/my", response_model=list[OrderResponse])
async def list_my_orders(user: AuthUser = Depends(get_current_user)) -> list[OrderResponse]:
    return order_service.list_orders(user_id=user.id)


@router.post("/orders/{order_id}/pay", response_model=OrderResponse)
async def pay_order_mock(order_id: str, user: AuthUser = Depends(get_current_user)) -> OrderResponse:
    return order_service.pay_order_mock(order_id, user.id)


@router.get("/staff/orders", response_model=list[OrderResponse])
async def staff_list_orders(
    status: str | None = Query(default=None),
    staff: AuthUser = Depends(require_roles("staff", "admin")),
) -> list[OrderResponse]:
    return order_service.list_orders(status_filter=status)


@router.patch("/staff/orders/{order_id}/quote", response_model=OrderResponse)
async def staff_quote_order(
    order_id: str,
    payload: QuoteOrderRequest,
    staff: AuthUser = Depends(require_roles("staff", "admin")),
) -> OrderResponse:
    return order_service.quote_order(order_id, payload.quoted_price, payload.quote_note)


@router.patch("/staff/orders/{order_id}/status", response_model=OrderResponse)
async def staff_advance_status(
    order_id: str,
    payload: UpdateOrderStatusRequest,
    staff: AuthUser = Depends(require_roles("staff", "admin")),
) -> OrderResponse:
    return order_service.advance_status(order_id, payload.status)
