"use client";

import { useEffect, useState } from "react";
import { Cpu, Lock, RefreshCw, Save, Unlock } from "lucide-react";
import {
  getColabStatusApi,
  listAdminWeightsApi,
  updateAdminWeightApi,
  type ColabStatus,
  type WeightEntry,
} from "@/lib/api";

const DEMO_WEIGHTS: WeightEntry[] = [
  { id: 1, trait_key: "winged", part_id: "chassis_fighter_jet", weight: 2.4, sample_count: 10, is_locked: false },
  { id: 2, trait_key: "high_speed", part_id: "chassis_aero_coupe", weight: 2.1, sample_count: 10, is_locked: false },
  { id: 3, trait_key: "aquatic", part_id: "chassis_aero_coupe", weight: 2.2, sample_count: 10, is_locked: false },
  { id: 4, trait_key: "armored", part_id: "chassis_armored_suv", weight: 2.8, sample_count: 10, is_locked: true },
  { id: 5, trait_key: "mythical", part_id: "chassis_cyber_flyer", weight: 2.6, sample_count: 10, is_locked: false },
];

export default function AdminPage() {
  const [weights, setWeights] = useState<WeightEntry[]>([]);
  const [drafts, setDrafts] = useState<Record<number, number>>({});
  const [colab, setColab] = useState<ColabStatus | null>(null);
  const [search, setSearch] = useState("");
  const [notice, setNotice] = useState<string | null>(null);

  const loadAll = async () => {
    try {
      const [w, c] = await Promise.all([listAdminWeightsApi(), getColabStatusApi()]);
      setWeights(w);
      setColab(c);
      setNotice(null);
    } catch {
      setWeights(DEMO_WEIGHTS);
      setColab({
        sd_endpoint: null,
        vlm_endpoint: null,
        last_heartbeat: null,
        force_fallback: false,
        colab_online: false,
      });
      setNotice("FastAPI backend offline — showing local Admin preview. Start backend on :8000 for live updates.");
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const saveWeight = async (entry: WeightEntry) => {
    const newVal = drafts[entry.id] ?? entry.weight;
    try {
      const updated = await updateAdminWeightApi(entry.id, { weight: newVal });
      setWeights((prev) => prev.map((w) => (w.id === updated.id ? updated : w)));
    } catch {
      setWeights((prev) => prev.map((w) => (w.id === entry.id ? { ...w, weight: newVal } : w)));
    }
  };

  const toggleLock = async (entry: WeightEntry) => {
    const nextLocked = !entry.is_locked;
    try {
      const updated = await updateAdminWeightApi(entry.id, { is_locked: nextLocked });
      setWeights((prev) => prev.map((w) => (w.id === updated.id ? updated : w)));
    } catch {
      setWeights((prev) => prev.map((w) => (w.id === entry.id ? { ...w, is_locked: nextLocked } : w)));
    }
  };

  const filtered = weights.filter(
    (w) =>
      w.trait_key.toLowerCase().includes(search.toLowerCase()) ||
      w.part_id.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white">Admin AI Control & Colab Ops</h1>
          <p className="mt-1 text-sm text-slate-400">
            Audit and override Human-in-the-Loop (HITL) trait-to-vehicle weights, lock sensitive parameters, and monitor
            Google Colab GPU tunnel health.
          </p>
        </div>
        <button
          type="button"
          onClick={loadAll}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-carbon-900 px-3 py-2 text-xs font-medium text-slate-200 hover:border-gold-500"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </button>
      </div>

      {notice && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-300">
          {notice}
        </div>
      )}

      {/* Colab GPU Runtime Card */}
      <div className="glass-panel flex flex-wrap items-center justify-between gap-4 rounded-2xl p-5">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-800 text-gold-400">
            <Cpu className="h-5 w-5" />
          </div>
          <div>
            <p className="text-sm font-bold text-white">Google Colab Live GPU Tunnel</p>
            <p className="text-xs text-slate-400">
              Endpoint: <span className="font-mono text-slate-300">{colab?.sd_endpoint || "Offline (Auto Fallback Cache Active)"}</span>
            </p>
          </div>
        </div>
        <span
          className={`rounded-full px-3 py-1 text-xs font-semibold ${
            colab?.colab_online
              ? "bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/40"
              : "bg-amber-500/15 text-amber-300 ring-1 ring-amber-500/40"
          }`}
        >
          {colab?.colab_online ? "Colab GPU Online" : "Fail-Safe Cache Mode"}
        </span>
      </div>

      {/* Weight Matrix Table */}
      <div className="glass-panel space-y-4 rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-bold text-white">Trait → Vehicle Part Weight Matrix</h2>
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by trait or part_id..."
            className="w-64 rounded-lg border border-slate-700 bg-carbon-900 px-3 py-1.5 text-xs text-white focus:border-gold-500 focus:outline-none"
          />
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 text-[11px] uppercase text-slate-400">
              <tr>
                <th className="px-3 py-2.5">Trait Key</th>
                <th className="px-3 py-2.5">Target Part ID</th>
                <th className="px-3 py-2.5">Samples</th>
                <th className="px-3 py-2.5">Weight (-5.0 to +5.0)</th>
                <th className="px-3 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {filtered.map((entry) => {
                const draftVal = drafts[entry.id] ?? entry.weight;
                return (
                  <tr key={entry.id} className="hover:bg-slate-800/30">
                    <td className="px-3 py-3 font-mono text-gold-400">#{entry.trait_key}</td>
                    <td className="px-3 py-3 font-mono text-slate-200">{entry.part_id}</td>
                    <td className="px-3 py-3 text-slate-400">{entry.sample_count}</td>
                    <td className="px-3 py-3">
                      <div className="flex items-center gap-2">
                        <input
                          type="range"
                          min={-5}
                          max={5}
                          step={0.1}
                          value={draftVal}
                          onChange={(e) =>
                            setDrafts((prev) => ({ ...prev, [entry.id]: parseFloat(e.target.value) }))
                          }
                          className="w-28 accent-gold-500"
                        />
                        <span className="w-12 font-mono font-bold text-white">{draftVal.toFixed(2)}</span>
                      </div>
                    </td>
                    <td className="px-3 py-3 text-right">
                      <div className="inline-flex gap-2">
                        <button
                          type="button"
                          onClick={() => saveWeight(entry)}
                          className="inline-flex items-center gap-1 rounded-lg bg-gold-500 px-2.5 py-1.5 font-semibold text-carbon-950 hover:bg-gold-400"
                        >
                          <Save className="h-3.5 w-3.5" /> Save
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleLock(entry)}
                          className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 font-semibold ${
                            entry.is_locked
                              ? "bg-red-500/20 text-red-300 ring-1 ring-red-500/40"
                              : "bg-slate-800 text-slate-300 hover:bg-slate-700"
                          }`}
                        >
                          {entry.is_locked ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
                          {entry.is_locked ? "Locked" : "Unlocked"}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
