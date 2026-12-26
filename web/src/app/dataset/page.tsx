"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Check,
  CheckCheck,
  Database,
  Download,
  Eye,
  Loader2,
  Plus,
  Save,
  Sparkles,
  Trash2,
  UploadCloud,
} from "lucide-react";
import { CarAnchorAnnotator3D } from "@/components/CarAnchorAnnotator3D";
import {
  deleteCarDatasetRecordApi,
  fetchAnchors24Catalog,
  generateCar3dAnchorsApi,
  getDatasetExcelDownloadUrl,
  listCarDatasetRecordsApi,
  resolveChassisGlbUrl,
  saveCarDatasetRecordApi,
  type AnalyzeCreatureResponse,
  type CarAnchorPoint,
  type CarDatasetRecord,
} from "@/lib/api";

const VEHICLE_TYPES = [
  { id: "supercar", label: "超跑 (Supercar)" },
  { id: "coupe", label: "双门轿跑 (Coupe)" },
  { id: "sports", label: "跑车 (Sports)" },
  { id: "sedan", label: "三厢轿车 (Sedan)" },
  { id: "suv", label: "SUV / 越野车" },
  { id: "pickup", label: "皮卡 (Pickup)" },
  { id: "hatchback", label: "两厢车 (Hatchback)" },
];

const BODY_STYLES = [
  { id: "standard", label: "原厂标准版 (Standard)" },
  { id: "widebody", label: "宽体版 (Widebody)" },
  { id: "gt_track", label: "赛道 GT 版 (Track)" },
  { id: "convertible", label: "敞篷版 (Convertible)" },
  { id: "offroad_pack", label: "越野套件版 (Off-Road)" },
];

const BASE_CHASSIS_OPTIONS = [
  { id: "chassis_porsche_911", label: "Porsche 911 Coupe 轮廓" },
  { id: "chassis_ferrari_sf90", label: "Ferrari SF90 超跑轮廓" },
  { id: "chassis_lamborghini_aventador", label: "Lamborghini 楔形超跑轮廓" },
  { id: "chassis_mercedes_g63", label: "Mercedes G63 方盒子 SUV 轮廓" },
  { id: "chassis_tesla_cybertruck", label: "Tesla Cybertruck 皮卡轮廓" },
];

const LOCAL_STORAGE_KEY = "biomorph_car_dataset_records_v1";

export default function CarDatasetStudioPage() {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  // Form hints before generating 3D + anchors
  const [brandHint, setBrandHint] = useState("");
  const [modelHint, setModelHint] = useState("");
  const [typeHint, setTypeHint] = useState("coupe");
  const [bodyStyleHint, setBodyStyleHint] = useState("standard");
  const [yearHint, setYearHint] = useState(2025);

  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [xray, setXray] = useState(true);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Active editable record + selected anchor
  const [draft, setDraft] = useState<CarDatasetRecord | null>(null);
  const [selectedAnchorId, setSelectedAnchorId] = useState<string | null>("KP01");

  // Saved Dataset Library
  const [records, setRecords] = useState<CarDatasetRecord[]>([]);
  const [backendOnline, setBackendOnline] = useState(true);

  const loadRecords = async () => {
    try {
      const list = await listCarDatasetRecordsApi();
      setRecords(list);
      setBackendOnline(true);
    } catch {
      setBackendOnline(false);
      try {
        const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
        if (raw) setRecords(JSON.parse(raw));
      } catch {
        setRecords([]);
      }
    }
  };

  useEffect(() => {
    loadRecords();
  }, []);

  const handleFileChange = (selected: File | null) => {
    setFile(selected);
    if (selected) {
      setPreviewUrl(URL.createObjectURL(selected));
    } else {
      setPreviewUrl(null);
    }
  };

  const handleGenerate3DAndAnchors = async () => {
    setGenerating(true);
    setStatusMsg(null);
    try {
      let uploadFile = file;
      if (!uploadFile) {
        const canvas = document.createElement("canvas");
        canvas.width = 160;
        canvas.height = 96;
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.fillStyle = "#CBD5E1";
          ctx.fillRect(0, 0, 160, 96);
        }
        const blob = await new Promise<Blob>((r) => canvas.toBlob((b) => r(b || new Blob()), "image/png"));
        uploadFile = new File([blob], `${brandHint || "car"}_${modelHint || "model"}.png`, { type: "image/png" });
      }

      const generated = await generateCar3dAnchorsApi(uploadFile, {
        brand_hint: brandHint,
        model_hint: modelHint,
        type_hint: typeHint,
        body_style: bodyStyleHint,
        year: yearHint,
      });
      setDraft(generated);
      setSelectedAnchorId(generated.anchors[0]?.id ?? null);
      setBackendOnline(true);
      setStatusMsg("已根据原版汽车图片生成 3D 模型并自动标注 24 个语义特征锚点，请在右侧确认或精调 XYZ 坐标。");
    } catch {
      // Offline local fallback using static anchors_24.json
      setBackendOnline(false);
      const catalog = await fetchAnchors24Catalog();
      const chassisId =
        typeHint === "suv"
          ? "chassis_mercedes_g63"
          : typeHint === "pickup"
            ? "chassis_tesla_cybertruck"
            : typeHint === "supercar"
              ? "chassis_ferrari_sf90"
              : "chassis_porsche_911";
      const skel = catalog[chassisId] || Object.values(catalog)[0];
      const anchors: CarAnchorPoint[] = (skel?.keypoints ?? []).map((kp) => ({
        id: kp.id,
        name: kp.name,
        group: kp.group,
        xyz: [kp.xyz[0], kp.xyz[1], kp.xyz[2]],
        verified: false,
        note: "",
      }));
      const localDraft: CarDatasetRecord = {
        record_id: `car_${Date.now().toString(36)}`,
        created_at: new Date().toISOString(),
        brand: brandHint.trim() || "Custom",
        model_name: modelHint.trim() || file?.name.replace(/\.[^.]+$/, "") || "Reference Car",
        vehicle_type: typeHint,
        body_style: bodyStyleHint,
        year: yearHint,
        primary_hex: "#E2E8F0",
        secondary_hex: "#1E293B",
        base_chassis_id: chassisId,
        glb_url: resolveChassisGlbUrl(chassisId),
        image_filename: file?.name || "reference_car.png",
        image_aspect_ratio: 1.6,
        wheelbase_m: skel?.metrics.wheelbase_m ?? 2.58,
        body_width_m: skel?.metrics.body_width_m ?? 1.88,
        roof_height_m: skel?.metrics.roof_height_m ?? 1.3,
        aspect_ratio: skel?.metrics.aspect_ratio ?? 3.45,
        verified: false,
        notes: "Local offline draft — start FastAPI (:8000) to export real multi-sheet Excel (.xlsx).",
        anchors,
      };
      setDraft(localDraft);
      setSelectedAnchorId(anchors[0]?.id ?? null);
      setStatusMsg("后端离线 — 已在本地生成 3D 模型与 24 个锚点供标注（启动 FastAPI 可直接写入 .xlsx 文件）。");
    } finally {
      setGenerating(false);
    }
  };

  const selectedAnchor = useMemo(
    () => draft?.anchors.find((a) => a.id === selectedAnchorId) ?? null,
    [draft, selectedAnchorId]
  );

  const verifiedCount = useMemo(
    () => (draft ? draft.anchors.filter((a) => a.verified).length : 0),
    [draft]
  );

  const updateSelectedAnchor = (patch: Partial<CarAnchorPoint>) => {
    if (!draft || !selectedAnchorId) return;
    setDraft({
      ...draft,
      anchors: draft.anchors.map((a) => (a.id === selectedAnchorId ? { ...a, ...patch } : a)),
    });
  };

  const updateSelectedAxis = (axisIdx: 0 | 1 | 2, val: number) => {
    if (!selectedAnchor) return;
    const nextXyz: [number, number, number] = [...selectedAnchor.xyz];
    nextXyz[axisIdx] = Number(val.toFixed(3));
    updateSelectedAnchor({ xyz: nextXyz, verified: true });
  };

  const handleVerifyAllAnchors = () => {
    if (!draft) return;
    setDraft({
      ...draft,
      verified: true,
      anchors: draft.anchors.map((a) => ({ ...a, verified: true })),
    });
    setStatusMsg("已一键确认全部特征锚点！");
  };

  const handleAddCustomAnchor = () => {
    if (!draft) return;
    const nextNum = draft.anchors.length + 1;
    const newId = `KP${String(nextNum).padStart(2, "0")}`;
    const newAnchor: CarAnchorPoint = {
      id: newId,
      name: `custom_feature_${nextNum}`,
      group: "custom",
      xyz: [0.0, 1.0, 0.0],
      verified: false,
      note: "用户自定义特征锚点",
    };
    setDraft({ ...draft, anchors: [...draft.anchors, newAnchor] });
    setSelectedAnchorId(newId);
  };

  const handleSwitchBaseChassis = (chassisId: string) => {
    if (!draft) return;
    setDraft({
      ...draft,
      base_chassis_id: chassisId,
      glb_url: resolveChassisGlbUrl(chassisId),
    });
  };

  const handleSaveToExcelDataset = async () => {
    if (!draft) return;
    setSaving(true);
    setStatusMsg(null);
    const payload: CarDatasetRecord = { ...draft, verified: true };
    try {
      const saved = await saveCarDatasetRecordApi(payload);
      setDraft(saved);
      await loadRecords();
      setStatusMsg(
        `已确认并写入 Excel 数据集 (car_dataset.xlsx)！车型：${saved.brand} ${saved.model_name} (${saved.vehicle_type})，下次可直接引用。`
      );
    } catch {
      const next = [payload, ...records.filter((r) => r.record_id !== payload.record_id)];
      setRecords(next);
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(next));
      setStatusMsg("后端离线 — 已保存到浏览器本地库；启动 FastAPI 后可自动同步生成 .xlsx 文件。");
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteRecord = async (recordId: string) => {
    try {
      await deleteCarDatasetRecordApi(recordId);
      await loadRecords();
    } catch {
      const next = records.filter((r) => r.record_id !== recordId);
      setRecords(next);
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(next));
    }
  };

  const handleReferenceInGarage = (rec: CarDatasetRecord) => {
    const buildId = `ref_${rec.record_id}`;
    const mockBuild: AnalyzeCreatureResponse = {
      upload_id: rec.record_id,
      creature: {
        name: `${rec.brand} ${rec.model_name} (${rec.vehicle_type})`,
        category: "other",
        confidence: 1.0,
        traits: [rec.vehicle_type, rec.body_style],
        palette: [rec.primary_hex, rec.secondary_hex, "#38BDF8"],
        texture_style: "oem_reference",
      },
      vehicle_config: {
        chassis_id: rec.base_chassis_id,
        parts: {
          wheel: "wheel_turbine_01",
          spoiler: "spoiler_wing_sharp_02",
          headlight: "light_hawk_led_01",
          bodykit: "kit_aero_carbon_01",
          ornament_glb_url: null,
        },
        paint: {
          primary_hex: rec.primary_hex,
          secondary_hex: rec.secondary_hex,
          metallic: 0.82,
          roughness: 0.22,
          wrap_texture_url: null,
        },
        suspension_offset: 0,
      },
      aero_metrics: { drag_coefficient: 0.28, downforce_newtons: 320, aero_grade: "A" },
      generation_prompt: `OEM reference vehicle ${rec.brand} ${rec.model_name}`,
      estimated_price: 30700,
    };
    sessionStorage.setItem(`biomorph_build_${buildId}`, JSON.stringify(mockBuild));
    router.push(`/garage/${buildId}`);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="text-xs font-semibold uppercase tracking-wider text-gold-400">
            OEM Reference Digitization • 3D Anchor Annotation • AI Training Dataset
          </span>
          <h1 className="text-2xl font-bold text-white">原版汽车 3D 建档、特征锚点标注 &amp; Excel 数据集</h1>
          <p className="mt-1 text-sm text-slate-400">
            上传原版车图片 → 生成 3D 模型与 24 个语义特征锚点 → 人工确认/精调车型与锚点 → 存入 Excel（.xlsx）供后期 AI 训练，并支持下次直接引用型号。
          </p>
        </div>

        <a
          href={getDatasetExcelDownloadUrl()}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-bold text-carbon-950 transition hover:bg-emerald-400"
        >
          <Download className="h-4 w-4" />
          下载 Excel 数据集 (.xlsx)
        </a>
      </div>

      {statusMsg && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-300">
          {statusMsg}
        </div>
      )}

      {/* Main 3-Column Studio */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Step 1: Upload Original Car Photo & Vehicle Type/Style Metadata */}
        <div className="glass-panel space-y-4 rounded-2xl p-5 lg:col-span-3">
          <h2 className="text-sm font-bold text-white">1. 上传原版车图 &amp; 车型信息</h2>

          <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-700 bg-carbon-900/60 p-4 text-center transition hover:border-gold-500/60">
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => handleFileChange(e.target.files?.[0] ?? null)}
            />
            {previewUrl ? (
              <img src={previewUrl} alt="Original car preview" className="max-h-36 rounded-lg object-contain" />
            ) : (
              <>
                <UploadCloud className="mb-2 h-8 w-8 text-gold-400" />
                <p className="text-xs font-medium text-slate-200">点击上传原版汽车图片</p>
                <p className="mt-0.5 text-[10px] text-slate-500">PNG / JPG / WebP</p>
              </>
            )}
          </label>

          <div className="space-y-2.5 text-xs">
            <div>
              <label className="text-[11px] text-slate-400">品牌 (Brand)</label>
              <input
                type="text"
                value={draft ? draft.brand : brandHint}
                onChange={(e) =>
                  draft ? setDraft({ ...draft, brand: e.target.value }) : setBrandHint(e.target.value)
                }
                placeholder="如 Porsche / Ferrari / BMW / Toyota"
                className="mt-1 w-full rounded-lg border border-slate-700 bg-carbon-900 px-2.5 py-1.5 text-white focus:border-gold-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="text-[11px] text-slate-400">型号 / 款式 (Model Name)</label>
              <input
                type="text"
                value={draft ? draft.model_name : modelHint}
                onChange={(e) =>
                  draft ? setDraft({ ...draft, model_name: e.target.value }) : setModelHint(e.target.value)
                }
                placeholder="如 911 GT3 / SF90 / M4 Competition"
                className="mt-1 w-full rounded-lg border border-slate-700 bg-carbon-900 px-2.5 py-1.5 text-white focus:border-gold-500 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[11px] text-slate-400">车辆类型 (Type)</label>
                <select
                  value={draft ? draft.vehicle_type : typeHint}
                  onChange={(e) =>
                    draft ? setDraft({ ...draft, vehicle_type: e.target.value }) : setTypeHint(e.target.value)
                  }
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-carbon-900 px-2 py-1.5 text-white focus:border-gold-500 focus:outline-none"
                >
                  {VEHICLE_TYPES.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-[11px] text-slate-400">款式风格 (Style)</label>
                <select
                  value={draft ? draft.body_style : bodyStyleHint}
                  onChange={(e) =>
                    draft ? setDraft({ ...draft, body_style: e.target.value }) : setBodyStyleHint(e.target.value)
                  }
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-carbon-900 px-2 py-1.5 text-white focus:border-gold-500 focus:outline-none"
                >
                  {BODY_STYLES.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[11px] text-slate-400">年份 (Year)</label>
                <input
                  type="number"
                  value={draft ? draft.year : yearHint}
                  onChange={(e) => {
                    const y = parseInt(e.target.value, 10) || 2025;
                    if (draft) setDraft({ ...draft, year: y });
                    else setYearHint(y);
                  }}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-carbon-900 px-2.5 py-1.5 text-white focus:border-gold-500 focus:outline-none"
                />
              </div>
              {draft && (
                <div>
                  <label className="text-[11px] text-slate-400">原车漆色 (Color)</label>
                  <div className="mt-1 flex items-center gap-2">
                    <input
                      type="color"
                      value={draft.primary_hex}
                      onChange={(e) => setDraft({ ...draft, primary_hex: e.target.value })}
                      className="h-7 w-9 cursor-pointer rounded border border-slate-700 bg-transparent"
                    />
                    <span className="font-mono text-[10px] text-slate-300">{draft.primary_hex}</span>
                  </div>
                </div>
              )}
            </div>

            {draft && (
              <div>
                <label className="text-[11px] text-slate-400">3D 基础车身轮廓</label>
                <select
                  value={draft.base_chassis_id}
                  onChange={(e) => handleSwitchBaseChassis(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-carbon-900 px-2 py-1.5 text-white focus:border-gold-500 focus:outline-none"
                >
                  {BASE_CHASSIS_OPTIONS.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={handleGenerate3DAndAnchors}
            disabled={generating}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-gold-500 py-2.5 text-xs font-bold text-carbon-950 transition hover:bg-gold-400 disabled:opacity-50"
          >
            {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            {generating ? "生成 3D & 锚点中..." : "生成 3D 模型 & 自动标注锚点"}
          </button>
        </div>

        {/* Step 2: Interactive 3D Model + All Feature Anchors Viewport */}
        <div className="space-y-4 lg:col-span-5">
          <div className="glass-panel space-y-3 rounded-2xl p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-white">2. 3D 模型与特征锚点标注预览</h2>
              <button
                type="button"
                onClick={() => setXray((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                  xray ? "bg-cyan-500/20 text-cyan-300 ring-1 ring-cyan-500/50" : "bg-slate-800 text-slate-300"
                }`}
              >
                <Eye className="h-3.5 w-3.5" />
                {xray ? "透视模式: 开 (X-Ray)" : "实体车身"}
              </button>
            </div>

            {draft ? (
              <>
                <CarAnchorAnnotator3D
                  glbUrl={draft.glb_url}
                  primaryHex={draft.primary_hex}
                  anchors={draft.anchors}
                  selectedAnchorId={selectedAnchorId}
                  xray={xray}
                  onSelectAnchor={setSelectedAnchorId}
                />
                <div className="grid grid-cols-4 gap-2 rounded-xl bg-carbon-900/90 p-3 text-center text-xs">
                  <div>
                    <span className="text-[10px] text-slate-500">轴距 Wheelbase</span>
                    <p className="font-mono font-bold text-cyan-300">{draft.wheelbase_m}m</p>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-500">车宽 Width</span>
                    <p className="font-mono font-bold text-white">{draft.body_width_m}m</p>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-500">车高 Height</span>
                    <p className="font-mono font-bold text-yellow-300">{draft.roof_height_m}m</p>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-500">长高比 Aspect</span>
                    <p className="font-mono font-bold text-gold-400">{draft.aspect_ratio}</p>
                  </div>
                </div>
              </>
            ) : (
              <div className="flex h-[430px] flex-col items-center justify-center rounded-xl border border-slate-800 bg-carbon-950/70 text-center text-slate-500">
                <Database className="mb-3 h-10 w-10 opacity-40" />
                <p className="text-sm">请先在左侧上传原版汽车图片并点击「生成 3D 模型 &amp; 自动标注锚点」</p>
                <p className="mt-1 text-xs">也可以在下方已建档车型库中点击「编辑」直接修改历史车型</p>
              </div>
            )}
          </div>
        </div>

        {/* Step 3: Anchor Confirmation, XYZ Editing & Save to Excel */}
        <div className="glass-panel flex flex-col justify-between space-y-4 rounded-2xl p-5 lg:col-span-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-white">3. 锚点确认与坐标修改</h2>
              {draft && (
                <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[11px] text-emerald-300">
                  已确认 {verifiedCount}/{draft.anchors.length}
                </span>
              )}
            </div>

            {draft ? (
              <>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={handleVerifyAllAnchors}
                    className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/15 py-1.5 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/25"
                  >
                    <CheckCheck className="h-3.5 w-3.5" /> 全部确认 (Verify All)
                  </button>
                  <button
                    type="button"
                    onClick={handleAddCustomAnchor}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 hover:border-gold-500"
                  >
                    <Plus className="h-3.5 w-3.5" /> 新增锚点
                  </button>
                </div>

                {/* Scrollable Anchor List */}
                <div className="max-h-44 space-y-1 overflow-y-auto pr-1">
                  {draft.anchors.map((a) => {
                    const isSel = a.id === selectedAnchorId;
                    return (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() => setSelectedAnchorId(a.id)}
                        className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs transition ${
                          isSel
                            ? "bg-gold-500/20 text-gold-300 ring-1 ring-gold-500/60"
                            : "bg-carbon-900/70 text-slate-300 hover:bg-slate-800"
                        }`}
                      >
                        <span className="truncate">
                          <strong className="font-mono">{a.id}</strong>{" "}
                          <span className="text-[11px] text-slate-400">{a.name}</span>
                        </span>
                        <span className="flex items-center gap-1.5">
                          <span className="font-mono text-[10px] text-slate-500">
                            [{a.xyz[0].toFixed(2)},{a.xyz[1].toFixed(2)},{a.xyz[2].toFixed(2)}]
                          </span>
                          {a.verified && <Check className="h-3.5 w-3.5 text-emerald-400" />}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Selected Anchor Fine XYZ Editor */}
                {selectedAnchor && (
                  <div className="space-y-2.5 rounded-xl border border-slate-800 bg-carbon-950/90 p-3 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-gold-400">
                        精调锚点 {selectedAnchor.id}
                      </span>
                      <button
                        type="button"
                        onClick={() => updateSelectedAnchor({ verified: !selectedAnchor.verified })}
                        className={`rounded-md px-2 py-0.5 text-[10px] font-semibold ${
                          selectedAnchor.verified
                            ? "bg-emerald-500 text-carbon-950"
                            : "border border-slate-700 bg-slate-800 text-slate-300"
                        }`}
                      >
                        {selectedAnchor.verified ? "✓ 已确认" : "点击确认此锚点"}
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-[10px] text-slate-500">语义名称 (Name)</label>
                        <input
                          type="text"
                          value={selectedAnchor.name}
                          onChange={(e) => updateSelectedAnchor({ name: e.target.value })}
                          className="mt-0.5 w-full rounded border border-slate-700 bg-carbon-900 px-2 py-1 text-[11px] text-white"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] text-slate-500">备注 (Note)</label>
                        <input
                          type="text"
                          value={selectedAnchor.note}
                          onChange={(e) => updateSelectedAnchor({ note: e.target.value })}
                          placeholder="可选标注说明"
                          className="mt-0.5 w-full rounded border border-slate-700 bg-carbon-900 px-2 py-1 text-[11px] text-white"
                        />
                      </div>
                    </div>

                    {(
                      [
                        { idx: 0 as const, label: "X 左右 (m)", min: -1.6, max: 1.6, color: "text-rose-400" },
                        { idx: 1 as const, label: "Y 高度 (m)", min: 0.0, max: 2.6, color: "text-emerald-400" },
                        { idx: 2 as const, label: "Z 前后 (m)", min: -3.2, max: 3.2, color: "text-cyan-400" },
                      ]
                    ).map(({ idx, label, min, max, color }) => (
                      <div key={idx} className="flex items-center gap-2">
                        <span className={`w-16 text-[10px] font-semibold ${color}`}>{label}</span>
                        <input
                          type="range"
                          min={min}
                          max={max}
                          step={0.01}
                          value={selectedAnchor.xyz[idx]}
                          onChange={(e) => updateSelectedAxis(idx, parseFloat(e.target.value))}
                          className="flex-1 accent-gold-500"
                        />
                        <input
                          type="number"
                          step={0.01}
                          value={selectedAnchor.xyz[idx]}
                          onChange={(e) => updateSelectedAxis(idx, parseFloat(e.target.value) || 0)}
                          className="w-16 rounded border border-slate-700 bg-carbon-900 px-1.5 py-0.5 text-right font-mono text-[11px] text-white"
                        />
                      </div>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <p className="py-12 text-center text-xs text-slate-500">生成 3D 锚点后，这里会显示全部 24+ 个可修改坐标。</p>
            )}
          </div>

          {draft && (
            <button
              type="button"
              onClick={handleSaveToExcelDataset}
              disabled={saving}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 py-3 text-xs font-bold text-carbon-950 transition hover:bg-emerald-400 disabled:opacity-50"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              {saving ? "写入 Excel 中..." : "确认车型与锚点 → 存入 Excel 数据集 (.xlsx)"}
            </button>
          )}
        </div>
      </div>

      {/* Bottom: Saved Car Models Library (Reference Anytime + Excel Dataset Preview) */}
      <div className="glass-panel space-y-4 rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-white">
              已建档汽车型号库 / AI 训练数据集 ({records.length} 条记录)
            </h2>
            <p className="text-xs text-slate-400">
              {backendOnline
                ? "实时同步写入 backend/app/data/car_dataset.xlsx（含 car_dataset 主表 + anchors_long_format 逐锚点训练表）"
                : "当前为离线浏览模式（启动 FastAPI 后自动写入 .xlsx）"}
            </p>
          </div>
          <a
            href={getDatasetExcelDownloadUrl()}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25"
          >
            <Download className="h-3.5 w-3.5" /> 导出最新 Excel (.xlsx)
          </a>
        </div>

        {records.length === 0 ? (
          <div className="rounded-xl border border-slate-800 bg-carbon-950/60 py-10 text-center text-xs text-slate-500">
            还没有已建档的车型。上传第一张原版汽车图片并确认入库后，这里会列出车型并自动生成 Excel 训练数据集。
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 text-[11px] uppercase text-slate-400">
                <tr>
                  <th className="py-2 pr-3">品牌 / 型号</th>
                  <th className="py-2 pr-3">类型 / 款式</th>
                  <th className="py-2 pr-3">主色</th>
                  <th className="py-2 pr-3">尺寸 (轴距/宽/高)</th>
                  <th className="py-2 pr-3">已确认锚点</th>
                  <th className="py-2 text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {records.map((rec) => {
                  const vCount = rec.anchors.filter((a) => a.verified).length;
                  return (
                    <tr key={rec.record_id} className="hover:bg-slate-900/50">
                      <td className="py-2.5 pr-3">
                        <p className="font-bold text-white">
                          {rec.brand} {rec.model_name}
                        </p>
                        <p className="font-mono text-[10px] text-slate-500">
                          {rec.year} • {rec.record_id}
                        </p>
                      </td>
                      <td className="py-2.5 pr-3">
                        <span className="rounded bg-gold-500/15 px-2 py-0.5 text-[10px] font-semibold text-gold-300">
                          {rec.vehicle_type}
                        </span>{" "}
                        <span className="text-[11px] text-slate-400">{rec.body_style}</span>
                      </td>
                      <td className="py-2.5 pr-3">
                        <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-slate-300">
                          <span
                            className="h-3.5 w-3.5 rounded-full border border-white/25"
                            style={{ backgroundColor: rec.primary_hex }}
                          />
                          {rec.primary_hex}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-[11px] text-cyan-300">
                        {rec.wheelbase_m}m / {rec.body_width_m}m / {rec.roof_height_m}m
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-[11px] text-emerald-300">
                        {vCount} / {rec.anchors.length}
                      </td>
                      <td className="py-2.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleReferenceInGarage(rec)}
                            className="inline-flex items-center gap-1 rounded-lg bg-gold-500 px-2.5 py-1 text-[11px] font-bold text-carbon-950 hover:bg-gold-400"
                          >
                            引用此型号 <ArrowRight className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setDraft(rec);
                              setSelectedAnchorId(rec.anchors[0]?.id ?? null);
                              window.scrollTo({ top: 0, behavior: "smooth" });
                            }}
                            className="rounded-lg border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] text-slate-200 hover:border-gold-500"
                          >
                            编辑
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteRecord(rec.record_id)}
                            className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-1 text-rose-300 hover:bg-rose-500/20"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
