from __future__ import annotations

from datetime import datetime, timezone
from uuid import uuid4
from fastapi import HTTPException, status

from app.models.schemas import OrderResponse, OrderStatus
from app.services.supabase_client import supabase_client


ALLOWED_TRANSITIONS: dict[OrderStatus, set[OrderStatus]] = {
    "pending_quote": {"quoted", "cancelled"},
    "quoted": {"pending_quote", "paid_mock", "cancelled"},
    "paid_mock": {"in_production"},
    "in_production": {"ready_to_install"},
    "ready_to_install": {"shipped"},
    "shipped": {"completed"},
    "completed": set(),
    "cancelled": set(),
}


class OrderStateService:
    """Order quote & fulfillment state machine backed by Supabase `public.orders` when configured."""

    def __init__(self) -> None:
        self._orders: dict[str, OrderResponse] = {}

    def create_order(self, user_id: str, build_id: str, base_price: float) -> OrderResponse:
        now = datetime.now(timezone.utc)
        order_no = f"BMG-{now.strftime('%Y%m%d')}-{uuid4().hex[:4].upper()}"

        if supabase_client.enabled:
            rows = supabase_client.insert(
                "orders",
                {
                    "order_no": order_no,
                    "user_id": user_id,
                    "build_id": build_id,
                    "status": "pending_quote",
                    "base_price": base_price,
                },
            )
            return OrderResponse(**rows[0])

        order_id = f"ord_{uuid4().hex[:10]}"
        order = OrderResponse(
            id=order_id,
            order_no=order_no,
            user_id=user_id,
            build_id=build_id,
            status="pending_quote",
            base_price=base_price,
            created_at=now,
            updated_at=now,
        )
        self._orders[order_id] = order
        return order

    def list_orders(self, user_id: str | None = None, status_filter: str | None = None) -> list[OrderResponse]:
        if supabase_client.enabled:
            params: dict[str, str] = {"order": "created_at.desc"}
            if user_id:
                params["user_id"] = f"eq.{user_id}"
            if status_filter:
                params["status"] = f"eq.{status_filter}"
            rows = supabase_client.select("orders", params)
            return [OrderResponse(**r) for r in rows]

        items = list(self._orders.values())
        if user_id:
            items = [o for o in items if o.user_id == user_id]
        if status_filter:
            items = [o for o in items if o.status == status_filter]
        return items

    def get_order(self, order_id: str) -> OrderResponse:
        if supabase_client.enabled:
            rows = supabase_client.select("orders", {"id": f"eq.{order_id}"})
            if not rows:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Order not found")
            return OrderResponse(**rows[0])

        order = self._orders.get(order_id)
        if not order:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Order not found")
        return order

    def quote_order(self, order_id: str, quoted_price: float, quote_note: str | None) -> OrderResponse:
        order = self.get_order(order_id)
        self._assert_transition(order.status, "quoted")
        now = datetime.now(timezone.utc)

        if supabase_client.enabled:
            rows = supabase_client.update(
                "orders",
                {"id": f"eq.{order_id}"},
                {
                    "quoted_price": quoted_price,
                    "quote_note": quote_note,
                    "status": "quoted",
                    "updated_at": now.isoformat(),
                },
            )
            return OrderResponse(**rows[0])

        order.quoted_price = quoted_price
        order.quote_note = quote_note
        order.status = "quoted"
        order.updated_at = now
        return order

    def pay_order_mock(self, order_id: str, user_id: str) -> OrderResponse:
        order = self.get_order(order_id)
        if order.user_id != user_id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Cannot pay another user's order")
        self._assert_transition(order.status, "paid_mock")
        now = datetime.now(timezone.utc)

        if supabase_client.enabled:
            rows = supabase_client.update(
                "orders",
                {"id": f"eq.{order_id}"},
                {"status": "paid_mock", "paid_at": now.isoformat(), "updated_at": now.isoformat()},
            )
            return OrderResponse(**rows[0])

        order.status = "paid_mock"
        order.paid_at = now
        order.updated_at = now
        return order

    def advance_status(self, order_id: str, next_status: OrderStatus) -> OrderResponse:
        order = self.get_order(order_id)
        self._assert_transition(order.status, next_status)
        now = datetime.now(timezone.utc)

        if supabase_client.enabled:
            rows = supabase_client.update(
                "orders",
                {"id": f"eq.{order_id}"},
                {"status": next_status, "updated_at": now.isoformat()},
            )
            return OrderResponse(**rows[0])

        order.status = next_status
        order.updated_at = now
        return order

    @staticmethod
    def _assert_transition(current: OrderStatus, target: OrderStatus) -> None:
        if target not in ALLOWED_TRANSITIONS[current]:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Invalid order transition: '{current}' -> '{target}'",
            )


order_service = OrderStateService()
