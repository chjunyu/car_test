"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Box,
  Camera,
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
  X,
} from "lucide-react";
import { CarAnchorAnnotator3D } from "@/components/CarAnchorAnnotator3D";
import {
  deleteCarDatasetRecordApi,
  generateCar3dAnchorsApi,
  getDatasetExcelDownloadUrl,
  listCarDatasetRecordsApi,
  resolveChassisGlbUrl,
  saveCarDatasetRecordApi,
  uploadExternalGlbApi,
  type AnalyzeCreatureResponse,
  type CarAnchorPoint,
  type CarAngleKey,
  type CarDatasetRecord,
} from "@/lib/api";

const ANGLE_SLOTS: Array<{ key: CarAngleKey; label: string; hint: string }> = [
  { key: "front", label: "正前脸 (Front)", hint: "覆盖车头13项" },
  { key: "rear", label: "正车尾 (Rear)", hint: "覆盖车尾15项" },
  { key: "side_left", label: "左侧面 (Left)", hint: "覆盖左侧17项" },
  { key: "side_right", label: "右侧面 (Right)", hint: "油箱/充电口等" },
  { key: "front_34", label: "45°斜视 (3/4)", hint: "立体过渡比例" },
  { key: "top_roof", label: "车顶俯视 (Roof)", hint: "天窗/天线/行李架" },
];

const ZONE_TABS: Array<{ id: "all" | "front" | "side" | "rear" | "roof"; label: string }> = [
  { id: "all", label: "全部" },
  { id: "front", label: "1. 车头" },
  { id: "side", label: "2. 侧面" },
  { id: "rear", label: "3. 车尾" },
  { id: "roof", label: "4. 车顶" },
];

const VEHICLE_TYPES = [
  { id: "auto", label: "自动识别车型 (Auto-Detect)" },
  { id: "suv", label: "城市 SUV / Crossover (如逍客/RAV4)" },
  { id: "offroad", label: "硬派越野 SUV (如大G/牧马人)" },
  { id: "sedan", label: "三厢轿车 (Sedan)" },
  { id: "hatchback", label: "两厢车 (Hatchback)" },
  { id: "coupe", label: "双门轿跑 (Coupe)" },
  { id: "supercar", label: "超跑 (Supercar)" },
  { id: "pickup", label: "皮卡 (Pickup)" },
];

const BODY_STYLES = [
  { id: "standard", label: "原厂标准版 (Standard)" },
  { id: "widebody", label: "宽体版 (Widebody)" },
  { id: "gt_track", label: "赛道 GT 版 (Track)" },
  { id: "convertible", label: "敞篷版 (Convertible)" },
  { id: "offroad_pack", label: "越野套件版 (Off-Road)" },
];

const BASE_CHASSIS_OPTIONS = [
  { id: "chassis_crossover_suv", label: "城市流线 SUV 轮廓 (Qashqai / RAV4)" },
  { id: "chassis_modern_sedan", label: "现代 4 门三厢轿车轮廓" },
  { id: "chassis_mercedes_g63", label: "硬派方盒子越野 SUV 轮廓 (G63)" },
  { id: "chassis_tesla_cybertruck", label: "皮卡轮廓 (Cybertruck)" },
  { id: "chassis_porsche_911", label: "双门轿跑轮廓 (Porsche 911)" },
  { id: "chassis_ferrari_sf90", label: "低趴超跑轮廓 (Ferrari SF90)" },
  { id: "chassis_lamborghini_aventador", label: "楔形超跑轮廓 (Lamborghini)" },
];

const LOCAL_STORAGE_KEY = "biomorph_car_dataset_records_v2";

export default function CarDatasetStudioPage() {
  const router = useRouter();
  const [angleFiles, setAngleFiles] = useState<Partial<Record<CarAngleKey, File>>>({});
  const [anglePreviews, setAnglePreviews] = useState<Partial<Record<CarAngleKey, string>>>({});

  // Form metadata
  const [brandHint, setBrandHint] = useState("");
  const [modelHint, setModelHint] = useState("");
  const [typeHint, setTypeHint] = useState("auto");
  const [bodyStyleHint, setBodyStyleHint] = useState("standard");
  const [yearHint, setYearHint] = useState(2025);

  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [xray, setXray] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Active editable record + zone filter + selected anchor
  const [draft, setDraft] = useState<CarDatasetRecord | null>(null);
  const [activeZone, setActiveZone] = useState<"all" | "front" | "side" | "rear" | "roof">("front");
  const [selectedAnchorId, setSelectedAnchorId] = useState<string | null>("F01");

  // Saved Dataset Library
  const [records, setRecords] = useState<CarDatasetRecord[]>([]);
  const [backendOnline, setBackendOnline] = useState(true);

  const uploadedAngleCount = Object.keys(angleFiles).length;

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

  const handleAngleFileChange = (angle: CarAngleKey, file: File | null) => {
    setAngleFiles((prev) => {
      const next = { ...prev };
      if (file) next[angle] = file;
      else delete next[angle];
      return next;
    });
    setAnglePreviews((prev) => {
      const next = { ...prev };
      if (file) next[angle] = URL.createObjectURL(file);
      else delete next[angle];
      return next;
    });
  };

  const handleGenerate3DAndAnchors = async () => {
    setGenerating(true);
    setStatusMsg(null);
    try {
      const filesToSend: Partial<Record<CarAngleKey, File>> = { ...angleFiles };
      if (Object.keys(filesToSend).length === 0) {
        const canvas = document.createElement("canvas");
        canvas.width = 160;
        canvas.height = 96;
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.fillStyle = "#CBD5E1";
          ctx.fillRect(0, 0, 160, 96);
        }
        const blob = await new Promise<Blob>((r) => canvas.toBlob((b) => r(b || new Blob()), "image/png"));
        filesToSend.front_34 = new File([blob], `${brandHint || "car"}_${modelHint || "model"}.png`, {
          type: "image/png",
        });
      }

      const generated = await generateCar3dAnchorsApi(filesToSend, {
        brand_hint: brandHint,
        model_hint: modelHint,
        type_hint: typeHint,
        body_style: bodyStyleHint,
        year: yearHint,
      });
      setDraft(generated);
      setActiveZone("front");
      setSelectedAnchorId(generated.anchors[0]?.id ?? null);
      setBackendOnline(true);
      setStatusMsg(
        `已基于 ${Object.keys(generated.angle_images).length}/6 个实拍视角生成 3D 模型与 4 大区域全部 49 个细粒度部件锚点！绿色标签为实拍覆盖，橙色标签提示可补拍对应角度。`
      );
    } catch {
      setBackendOnline(false);
      setStatusMsg("FastAPI 后端离线 — 请先在终端运行 `python -m uvicorn app.main:app --reload --port 8000` 以启用多角度 49 锚点建档与 Excel 导出。");
    } finally {
      setGenerating(false);
    }
  };

  const visibleAnchors = useMemo(() => {
    if (!draft) return [];
    if (activeZone === "all") return draft.anchors;
    return draft.anchors.filter((a) => a.zone === activeZone);
  }, [draft, activeZone]);

  const selectedAnchor = useMemo(
    () => draft?.anchors.find((a) => a.id === selectedAnchorId) ?? null,
    [draft, selectedAnchorId]
  );

  const stats = useMemo(() => {
    if (!draft) return { total: 0, equipped: 0, observed: 0, verified: 0 };
    return {
      total: draft.anchors.length,
      equipped: draft.anchors.filter((a) => a.equipped).length,
      observed: draft.anchors.filter((a) => a.evidence_status.startsWith("observed")).length,
      verified: draft.anchors.filter((a) => a.verified).length,
    };
  }, [draft]);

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

  const handleVerifyCurrentZone = () => {
    if (!draft) return;
    setDraft({
      ...draft,
      anchors: draft.anchors.map((a) =>
        activeZone === "all" || a.zone === activeZone ? { ...a, verified: true } : a
      ),
    });
    setStatusMsg(activeZone === "all" ? "已确认全部 49 个部件锚点！" : `已确认「${activeZone}」区域全部锚点！`);
  };

  const handleAddCustomAnchor = () => {
    if (!draft) return;
    const nextNum = draft.anchors.length + 1;
    const zone = activeZone === "all" ? "front" : activeZone;
    const newId = `C${String(nextNum).padStart(2, "0")}`;
    const newAnchor: CarAnchorPoint = {
      id: newId,
      name: `Custom Part ${nextNum}`,
      label_zh: `自定义部件 ${nextNum}`,
      label_en: `Custom Part ${nextNum}`,
      zone,
      group: "custom",
      xyz: [0.0, 0.9, 0.0],
      equipped: true,
      required_angle: zone === "rear" ? "rear" : zone === "roof" ? "top_roof" : zone === "side" ? "side_left" : "front",
      evidence_status: "observed_from_photo",
      verified: false,
      note: "用户手动补充部件",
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
        `已确认并写入 Excel 数据集 (car_dataset.xlsx)！车型：${saved.brand} ${saved.model_name} (${saved.vehicle_type})，视角覆盖 ${saved.angle_coverage_pct}%，共 ${saved.anchors.length} 个细粒度锚点。`
      );
    } catch {
      const next = [payload, ...records.filter((r) => r.record_id !== payload.record_id)];
      setRecords(next);
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(next));
      setStatusMsg("后端离线 — 已暂存到浏览器本地；启动 FastAPI 后重新点击保存即可写入 .xlsx 文件。");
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

  const handleImportExternalGlb = async (glbFile: File | null) => {
    if (!glbFile) return;
    setGenerating(true);
    setStatusMsg(null);
    try {
      const imported = await uploadExternalGlbApi(glbFile, {
        brand_hint: brandHint,
        model_hint: modelHint,
        type_hint: typeHint,
        body_style: bodyStyleHint,
        year: yearHint,
        primary_hex: draft?.primary_hex || "#1864C8",
      });
      setDraft(imported);
      setActiveZone("front");
      setSelectedAnchorId(imported.anchors[0]?.id ?? null);
      setBackendOnline(true);
      setStatusMsg(
        `已成功导入外部高精度 3D 模型 (${glbFile.name})！系统已自动对齐米制尺度并加载摄影棚 HDRI 渲染，请在右侧确认/精调 49 项锚点并存入 Excel。`
      );
    } catch {
      setStatusMsg("导入 .glb 失败：请确认文件是合法的二进制 .glb 格式（≤60MB）且本地 FastAPI 后端已启动。");
    } finally {
      setGenerating(false);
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
        custom_glb_url: rec.glb_url,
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
            6-Angle Multi-View Capture • 49 Exterior Component Anchors • Excel (.xlsx) AI Dataset
          </span>
          <h1 className="text-2xl font-bold text-white">原版汽车多角度 3D 建档 &amp; 49 项细粒度锚点标注</h1>
          <p className="mt-1 text-sm text-slate-400">
            上传车头 / 车尾 / 左右侧面 / 45° / 车顶多角度照片（拒绝单图盲猜），自动标注 4 大区域全部 49 项外部部件锚点，确认后存入 Excel 训练数据集并可随时引用该型号。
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
        {/* Step 1: 6-Angle Multi-Photo Uploader + Metadata */}
        <div className="glass-panel space-y-4 rounded-2xl p-5 lg:col-span-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-white">1. 多角度实拍 (6 视角)</h2>
            <span
              className={`rounded px-2 py-0.5 font-mono text-[10px] font-semibold ${
                uploadedAngleCount >= 4
                  ? "bg-emerald-500/20 text-emerald-300"
                  : "bg-amber-500/20 text-amber-300"
              }`}
            >
              {uploadedAngleCount}/6 已上传
            </span>
          </div>

          {/* 6 Angle Photo Slots */}
          <div className="grid grid-cols-2 gap-2">
            {ANGLE_SLOTS.map(({ key, label, hint }) => {
              const preview = anglePreviews[key];
              return (
                <div
                  key={key}
                  className={`relative overflow-hidden rounded-xl border border-dashed transition ${
                    preview
                      ? "border-emerald-500/60 bg-carbon-900"
                      : "border-slate-700 bg-carbon-900/60 hover:border-gold-500/60"
                  }`}
                >
                  <label className="flex h-20 cursor-pointer flex-col items-center justify-center p-1.5 text-center">
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => handleAngleFileChange(key, e.target.files?.[0] ?? null)}
                    />
                    {preview ? (
                      <img src={preview} alt={label} className="h-full w-full rounded-lg object-cover" />
                    ) : (
                      <>
                        <Camera className="mb-1 h-4 w-4 text-gold-400" />
                        <span className="text-[10px] font-semibold text-slate-200">{label}</span>
                        <span className="text-[9px] text-slate-500">{hint}</span>
                      </>
                    )}
                  </label>
                  {preview && (
                    <button
                      type="button"
                      onClick={() => handleAngleFileChange(key, null)}
                      title="移除此角度"
                      className="absolute right-1 top-1 rounded-full bg-black/75 p-0.5 text-slate-300 hover:text-rose-400"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {/* Vehicle Metadata */}
          <div className="space-y-2 border-t border-slate-800 pt-3 text-xs">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[10px] text-slate-400">品牌 (Brand)</label>
                <input
                  type="text"
                  value={draft ? draft.brand : brandHint}
                  onChange={(e) =>
                    draft ? setDraft({ ...draft, brand: e.target.value }) : setBrandHint(e.target.value)
                  }
                  placeholder="Porsche / Ferrari"
                  className="mt-0.5 w-full rounded-lg border border-slate-700 bg-carbon-900 px-2 py-1 text-white focus:border-gold-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="text-[10px] text-slate-400">型号 (Model)</label>
                <input
                  type="text"
                  value={draft ? draft.model_name : modelHint}
                  onChange={(e) =>
                    draft ? setDraft({ ...draft, model_name: e.target.value }) : setModelHint(e.target.value)
                  }
                  placeholder="911 GT3 / SF90"
                  className="mt-0.5 w-full rounded-lg border border-slate-700 bg-carbon-900 px-2 py-1 text-white focus:border-gold-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[10px] text-slate-400">车辆类型 (Type)</label>
                <select
                  value={draft ? draft.vehicle_type : typeHint}
                  onChange={(e) =>
                    draft ? setDraft({ ...draft, vehicle_type: e.target.value }) : setTypeHint(e.target.value)
                  }
                  className="mt-0.5 w-full rounded-lg border border-slate-700 bg-carbon-900 px-2 py-1 text-white"
                >
                  {VEHICLE_TYPES.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-[10px] text-slate-400">款式 (Style)</label>
                <select
                  value={draft ? draft.body_style : bodyStyleHint}
                  onChange={(e) =>
                    draft ? setDraft({ ...draft, body_style: e.target.value }) : setBodyStyleHint(e.target.value)
                  }
                  className="mt-0.5 w-full rounded-lg border border-slate-700 bg-carbon-900 px-2 py-1 text-white"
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
                <label className="text-[10px] text-slate-400">年份 (Year)</label>
                <input
                  type="number"
                  value={draft ? draft.year : yearHint}
                  onChange={(e) => {
                    const y = parseInt(e.target.value, 10) || 2025;
                    if (draft) setDraft({ ...draft, year: y });
                    else setYearHint(y);
                  }}
                  className="mt-0.5 w-full rounded-lg border border-slate-700 bg-carbon-900 px-2 py-1 text-white"
                />
              </div>
              {draft && (
                <div>
                  <label className="text-[10px] text-slate-400">原车漆色</label>
                  <div className="mt-0.5 flex items-center gap-1.5">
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
                <label className="text-[10px] text-slate-400">3D 基础车身轮廓</label>
                <select
                  value={draft.base_chassis_id}
                  onChange={(e) => handleSwitchBaseChassis(e.target.value)}
                  className="mt-0.5 w-full rounded-lg border border-slate-700 bg-carbon-900 px-2 py-1 text-white"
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
            {generating ? "生成 3D & 49 锚点..." : "多图生成 3D (Colab Hunyuan3D)"}
          </button>

          {/* Route 2: Direct Photorealistic External .glb Car Model Import */}
          <label className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-cyan-500/50 bg-cyan-500/10 py-2.5 text-xs font-bold text-cyan-300 transition hover:bg-cyan-500/20">
            <input
              type="file"
              accept=".glb"
              className="hidden"
              onChange={(e) => {
                handleImportExternalGlb(e.target.files?.[0] ?? null);
                e.target.value = "";
              }}
            />
            <Box className="h-4 w-4" />
            导入外部写实精模 (.glb · Sketchfab/Blender)
          </label>
        </div>

        {/* Step 2: Interactive 3D Viewport */}
        <div className="space-y-4 lg:col-span-5">
          <div className="glass-panel space-y-3 rounded-2xl p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-bold text-white">2. 3D 模型 &amp; 49 项细粒度锚点预览</h2>
                {draft && (
                  <span
                    className={`rounded-md px-2 py-0.5 text-[10px] font-semibold ${
                      draft.reconstruction_source === "imported_highres_glb"
                        ? "bg-cyan-500/20 text-cyan-300 ring-1 ring-cyan-500/40"
                        : draft.reconstruction_source === "colab_hunyuan3d_2mv"
                          ? "bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40"
                          : "bg-amber-500/15 text-amber-300 ring-1 ring-amber-500/30"
                    }`}
                  >
                    {draft.reconstruction_source === "imported_highres_glb"
                      ? "✓ 外部写实精模 (.glb) + 摄影棚 HDRI"
                      : draft.reconstruction_source === "colab_hunyuan3d_2mv"
                        ? "✓ Colab Hunyuan3D-2mv 高精重建"
                        : "本地轮廓预览（可导入 .glb 或连 Colab 重建）"}
                  </span>
                )}
              </div>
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
                  activeZoneFilter={activeZone}
                  selectedAnchorId={selectedAnchorId}
                  xray={xray}
                  onSelectAnchor={setSelectedAnchorId}
                />
                <div className="grid grid-cols-4 gap-2 rounded-xl bg-carbon-900/90 p-3 text-center text-xs">
                  <div>
                    <span className="text-[10px] text-slate-500">视角覆盖率</span>
                    <p className="font-mono font-bold text-emerald-300">{draft.angle_coverage_pct}%</p>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-500">实拍覆盖锚点</span>
                    <p className="font-mono font-bold text-cyan-300">
                      {stats.observed}/{stats.total}
                    </p>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-500">装配部件数</span>
                    <p className="font-mono font-bold text-white">
                      {stats.equipped}/{stats.total}
                    </p>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-500">已人工确认</span>
                    <p className="font-mono font-bold text-gold-400">
                      {stats.verified}/{stats.total}
                    </p>
                  </div>
                </div>
              </>
            ) : (
              <div className="flex h-[430px] flex-col items-center justify-center rounded-xl border border-slate-800 bg-carbon-950/70 px-6 text-center text-slate-500">
                <Database className="mb-3 h-10 w-10 opacity-40" />
                <p className="text-sm text-slate-300">请在左侧上传多角度原版汽车照片（车头/车尾/左右侧面/45°/车顶）</p>
                <p className="mt-1 text-xs">
                  点击「生成 3D 模型 &amp; 标注 49 项锚点」后，将自动覆盖前脸 13 项、侧面 17 项、车尾 15 项、车顶 4 项全部部件。
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Step 3: 4-Zone 49-Anchor Verification & XYZ Fine Editor */}
        <div className="glass-panel flex flex-col justify-between space-y-3 rounded-2xl p-5 lg:col-span-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-white">3. 4大区域 49 项锚点确认与修改</h2>
              {draft && (
                <button
                  type="button"
                  onClick={handleAddCustomAnchor}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2 py-1 text-[10px] font-semibold text-slate-200 hover:border-gold-500"
                >
                  <Plus className="h-3 w-3" /> 自定义
                </button>
              )}
            </div>

            {draft ? (
              <>
                {/* 4-Zone Filter Bar */}
                <div className="flex flex-wrap gap-1">
                  {ZONE_TABS.map((z) => {
                    const count =
                      z.id === "all"
                        ? draft.anchors.length
                        : draft.anchors.filter((a) => a.zone === z.id).length;
                    return (
                      <button
                        key={z.id}
                        type="button"
                        onClick={() => setActiveZone(z.id)}
                        className={`rounded-lg px-2 py-1 text-[10px] font-semibold transition ${
                          activeZone === z.id
                            ? "bg-gold-500 text-carbon-950"
                            : "bg-carbon-900 text-slate-400 hover:text-white"
                        }`}
                      >
                        {z.label} ({count})
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={handleVerifyCurrentZone}
                  className="inline-flex w-full items-center justify-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/15 py-1.5 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/25"
                >
                  <CheckCheck className="h-3.5 w-3.5" />
                  {activeZone === "all" ? "一键确认全部 49 个锚点" : "一键确认当前区域所有锚点"}
                </button>

                {/* Scrollable 49-Part Anchor List */}
                <div className="max-h-48 space-y-1 overflow-y-auto pr-1">
                  {visibleAnchors.map((a) => {
                    const isSel = a.id === selectedAnchorId;
                    const observed = a.evidence_status.startsWith("observed");
                    return (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() => setSelectedAnchorId(a.id)}
                        className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs transition ${
                          isSel
                            ? "bg-gold-500/20 text-gold-300 ring-1 ring-gold-500/60"
                            : "bg-carbon-900/70 text-slate-300 hover:bg-slate-800"
                        } ${!a.equipped ? "opacity-50" : ""}`}
                      >
                        <span className="truncate pr-2">
                          <strong className="font-mono text-[11px]">{a.id}</strong>{" "}
                          <span className="font-medium">{a.label_zh || a.name}</span>
                        </span>
                        <span className="flex shrink-0 items-center gap-1">
                          {!a.equipped && (
                            <span className="rounded bg-slate-800 px-1 text-[9px] text-slate-400">无此件</span>
                          )}
                          <span
                            className={`rounded px-1 text-[9px] ${
                              observed
                                ? "bg-emerald-500/15 text-emerald-300"
                                : "bg-amber-500/15 text-amber-300"
                            }`}
                          >
                            {observed ? "实拍" : "缺图"}
                          </span>
                          {a.verified && <Check className="h-3.5 w-3.5 text-emerald-400" />}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Selected Anchor Fine Editor */}
                {selectedAnchor && (
                  <div className="space-y-2 rounded-xl border border-slate-800 bg-carbon-950/90 p-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <div>
                        <span className="font-bold text-gold-400">
                          {selectedAnchor.id} · {selectedAnchor.label_zh || selectedAnchor.name}
                        </span>
                        <p className="text-[10px] text-slate-400">
                          {selectedAnchor.label_en} • 需视角: {selectedAnchor.required_angle}
                        </p>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => updateSelectedAnchor({ equipped: !selectedAnchor.equipped })}
                          className={`rounded-md px-2 py-0.5 text-[10px] font-semibold ${
                            selectedAnchor.equipped
                              ? "bg-cyan-500/20 text-cyan-300 ring-1 ring-cyan-500/40"
                              : "bg-slate-800 text-slate-400"
                          }`}
                        >
                          {selectedAnchor.equipped ? "此车配备" : "此车无此件"}
                        </button>
                        <button
                          type="button"
                          onClick={() => updateSelectedAnchor({ verified: !selectedAnchor.verified })}
                          className={`rounded-md px-2 py-0.5 text-[10px] font-semibold ${
                            selectedAnchor.verified
                              ? "bg-emerald-500 text-carbon-950"
                              : "border border-slate-700 bg-slate-800 text-slate-300"
                          }`}
                        >
                          {selectedAnchor.verified ? "✓ 已确认" : "确认"}
                        </button>
                      </div>
                    </div>

                    {(
                      [
                        { idx: 0 as const, label: "X 左右", min: -1.6, max: 1.6, color: "text-rose-400" },
                        { idx: 1 as const, label: "Y 高度", min: 0.0, max: 2.6, color: "text-emerald-400" },
                        { idx: 2 as const, label: "Z 前后", min: -3.2, max: 3.2, color: "text-cyan-400" },
                      ]
                    ).map(({ idx, label, min, max, color }) => (
                      <div key={idx} className="flex items-center gap-2">
                        <span className={`w-12 text-[10px] font-semibold ${color}`}>{label}</span>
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

                    <input
                      type="text"
                      value={selectedAnchor.note}
                      onChange={(e) => updateSelectedAnchor({ note: e.target.value })}
                      placeholder="标注备注（如：隐藏式门把手 / 贯穿式尾灯 / 碳陶刹车）"
                      className="w-full rounded border border-slate-700 bg-carbon-900 px-2 py-1 text-[11px] text-white"
                    />
                  </div>
                )}
              </>
            ) : (
              <p className="py-12 text-center text-xs text-slate-500">
                生成 3D 模型后，这里将按车头 / 侧面 / 车尾 / 车顶 4 大区域展示全部 49 项部件锚点供确认修改。
              </p>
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
              {saving ? "写入 Excel 中..." : "确认车型与 49 项锚点 → 存入 Excel (.xlsx)"}
            </button>
          )}
        </div>
      </div>

      {/* Bottom: Saved Car Models Library */}
      <div className="glass-panel space-y-4 rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-white">
              已建档汽车型号库 / AI 训练数据集 ({records.length} 条记录)
            </h2>
            <p className="text-xs text-slate-400">
              {backendOnline
                ? "实时同步写入 backend/app/data/car_dataset.xlsx（Sheet1: 6视角+49项展开特征列；Sheet2: 逐部件实拍/推断长表）"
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
            还没有已建档的车型。上传多角度原版汽车图片并确认入库后，这里会列出车型并自动生成 Excel 训练数据集。
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 text-[11px] uppercase text-slate-400">
                <tr>
                  <th className="py-2 pr-3">品牌 / 型号</th>
                  <th className="py-2 pr-3">类型 / 款式</th>
                  <th className="py-2 pr-3">多角度覆盖</th>
                  <th className="py-2 pr-3">装配 / 确认锚点</th>
                  <th className="py-2 text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {records.map((rec) => {
                  const vCount = rec.anchors.filter((a) => a.verified).length;
                  const eqCount = rec.anchors.filter((a) => a.equipped).length;
                  const angleCount = Object.keys(rec.angle_images || {}).length;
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
                      <td className="py-2.5 pr-3 font-mono text-[11px] text-cyan-300">
                        {angleCount}/6 视角 ({rec.angle_coverage_pct}%)
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-[11px] text-emerald-300">
                        装配 {eqCount} • 已确认 {vCount}/{rec.anchors.length}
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
                              setActiveZone("front");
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
