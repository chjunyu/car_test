"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, CreditCard, DollarSign, Package, RefreshCw, Truck } from "lucide-react";
import {
  advanceOrderStatusApi,
  listStaffOrdersApi,
  payOrderMockApi,
  quoteOrderApi,
  type OrderItem,
  type OrderStatus,
} from "@/lib/api";

const NEXT_STAGE: Partial<Record<OrderStatus, OrderStatus>> = {
  paid_mock: "in_production",
  in_production: "ready_to_install",
  ready_to_install: "shipped",
  shipped: "completed",
};

const DEMO_ORDERS: OrderItem[] = [
  {
    id: "ord_demo_01",
    order_no: "BMG-20261201-EAGL",
    user_id: "demo-user-001",
    build_id: "demo-eagle",
    status: "pending_quote",
    base_price: 25200,
    quoted_price: null,
    quote_note: null,
    paid_at: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: "ord_demo_02",
    order_no: "BMG-20261201-SHRK",
    user_id: "demo-user-002",
    build_id: "demo-shark",
    status: "in_production",
    base_price: 19500,
    quoted_price: 21200,
    quote_note: "Includes custom hydro-metallic wrap",
    paid_at: new Date().toISOString(),
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
];

export default function StaffDashboardPage() {
  const [orders, setOrders] = useState<OrderItem[]>([]);
  const [filter, setFilter] = useState<string>("all");
  const [quoteTarget, setQuoteTarget] = useState<OrderItem | null>(null);
  const [quotePrice, setQuotePrice] = useState<string>("");
  const [quoteNote, setQuoteNote] = useState<string>("");
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const loadOrders = async () => {
    try {
      const data = await listStaffOrdersApi();
      setOrders(data.length > 0 ? data : DEMO_ORDERS);
    } catch {
      setOrders(DEMO_ORDERS);
      setStatusMsg("Backend offline — displaying interactive demo Sell Dashboard orders.");
    }
  };

  useEffect(() => {
    loadOrders();
  }, []);

  const handleQuoteSubmit = async () => {
    if (!quoteTarget) return;
    const numPrice = parseFloat(quotePrice);
    if (Number.isNaN(numPrice) || numPrice <= 0) return;

    try {
      const updated = await quoteOrderApi(quoteTarget.id, numPrice, quoteNote);
      setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
    } catch {
      setOrders((prev) =>
        prev.map((o) =>
          o.id === quoteTarget.id
            ? { ...o, quoted_price: numPrice, quote_note: quoteNote, status: "quoted" }
            : o
        )
      );
    }
    setQuoteTarget(null);
    setQuotePrice("");
    setQuoteNote("");
  };

  const handleMockPay = async (order: OrderItem) => {
    try {
      const updated = await payOrderMockApi(order.id, order.user_id);
      setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
    } catch {
      setOrders((prev) => prev.map((o) => (o.id === order.id ? { ...o, status: "paid_mock" } : o)));
    }
  };

  const handleAdvance = async (order: OrderItem) => {
    const next = NEXT_STAGE[order.status];
    if (!next) return;
    try {
      const updated = await advanceOrderStatusApi(order.id, next);
      setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
    } catch {
      setOrders((prev) => prev.map((o) => (o.id === order.id ? { ...o, status: next } : o)));
    }
  };

  const visibleOrders = filter === "all" ? orders : orders.filter((o) => o.status === filter);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white">Staff Sell Dashboard</h1>
          <p className="mt-1 text-sm text-slate-400">
            Manage custom bio-vehicle quotes and fulfillment lifecycle: Production → Ready to Install → Shipped →
            Completed.
          </p>
        </div>
        <button
          type="button"
          onClick={loadOrders}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-carbon-900 px-3 py-2 text-xs font-medium text-slate-200 hover:border-gold-500"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Refresh Orders
        </button>
      </div>

      {statusMsg && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-300">
          {statusMsg}
        </div>
      )}

      {/* Stage Filter Pills */}
      <div className="flex flex-wrap gap-2">
        {[
          "all",
          "pending_quote",
          "quoted",
          "paid_mock",
          "in_production",
          "ready_to_install",
          "shipped",
          "completed",
        ].map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setFilter(st)}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              filter === st ? "bg-gold-500 text-carbon-950" : "bg-carbon-900 text-slate-400 hover:text-white"
            }`}
          >
            {st.replaceAll("_", " ")}
          </button>
        ))}
      </div>

      {/* Orders Table */}
      <div className="glass-panel overflow-x-auto rounded-2xl">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-800 text-[11px] uppercase text-slate-400">
            <tr>
              <th className="px-4 py-3">Order No</th>
              <th className="px-4 py-3">Build ID</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Base / Quoted</th>
              <th className="px-4 py-3">Staff Note</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/80">
            {visibleOrders.map((order) => (
              <tr key={order.id} className="hover:bg-slate-800/30">
                <td className="px-4 py-3 font-mono font-semibold text-white">{order.order_no}</td>
                <td className="px-4 py-3 text-slate-300">{order.build_id}</td>
                <td className="px-4 py-3">
                  <span className="rounded-full bg-cyan-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-cyan-300">
                    {order.status.replaceAll("_", " ")}
                  </span>
                </td>
                <td className="px-4 py-3">
                  <span className="text-slate-400">${order.base_price.toLocaleString()}</span>
                  {order.quoted_price && (
                    <span className="ml-2 font-bold text-gold-400">→ ${order.quoted_price.toLocaleString()}</span>
                  )}
                </td>
                <td className="px-4 py-3 text-slate-400">{order.quote_note || "—"}</td>
                <td className="px-4 py-3 text-right">
                  <div className="inline-flex gap-2">
                    {order.status === "pending_quote" && (
                      <button
                        type="button"
                        onClick={() => {
                          setQuoteTarget(order);
                          setQuotePrice(String(order.base_price));
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-gold-500 px-2.5 py-1.5 font-semibold text-carbon-950 hover:bg-gold-400"
                      >
                        <DollarSign className="h-3.5 w-3.5" /> Set Quote
                      </button>
                    )}
                    {order.status === "quoted" && (
                      <button
                        type="button"
                        onClick={() => handleMockPay(order)}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-2.5 py-1.5 font-semibold text-carbon-950 hover:bg-emerald-400"
                      >
                        <CreditCard className="h-3.5 w-3.5" /> Mock User Pay
                      </button>
                    )}
                    {NEXT_STAGE[order.status] && (
                      <button
                        type="button"
                        onClick={() => handleAdvance(order)}
                        className="inline-flex items-center gap-1 rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-2.5 py-1.5 font-semibold text-cyan-300 hover:bg-cyan-500/25"
                      >
                        {order.status === "ready_to_install" ? (
                          <Truck className="h-3.5 w-3.5" />
                        ) : order.status === "shipped" ? (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        ) : (
                          <Package className="h-3.5 w-3.5" />
                        )}
                        → {NEXT_STAGE[order.status]?.replaceAll("_", " ")}
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Quote Modal */}
      {quoteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="glass-panel w-full max-w-md space-y-4 rounded-2xl p-6">
            <h2 className="text-base font-bold text-white">Send Quote for {quoteTarget.order_no}</h2>
            <div className="space-y-1">
              <label className="text-xs text-slate-400">Quoted Price (USD)</label>
              <input
                type="number"
                value={quotePrice}
                onChange={(e) => setQuotePrice(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-carbon-900 px-3 py-2 text-sm text-white"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-slate-400">Staff Quote Note</label>
              <textarea
                rows={3}
                value={quoteNote}
                onChange={(e) => setQuoteNote(e.target.value)}
                placeholder="Include custom bio-wrap, aero wing calibration, or delivery estimate..."
                className="w-full rounded-lg border border-slate-700 bg-carbon-900 px-3 py-2 text-sm text-white"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setQuoteTarget(null)}
                className="rounded-lg bg-slate-800 px-4 py-2 text-xs font-medium text-slate-300"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleQuoteSubmit}
                className="rounded-lg bg-gold-500 px-4 py-2 text-xs font-semibold text-carbon-950"
              >
                Send Quote to User
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
