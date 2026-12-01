# BioMorph Garage (v1.1)

**AI-Powered Bio-Vehicle Customization Simulator**
架构：`Next.js 15` (业务前端) + `Godot 4 GDScript Web` (3D 车库/风洞/车门碰撞/试驾内核) + `FastAPI` (AI 编排与状态机) + `Supabase` (PostgreSQL/pgvector/Auth/Storage/Realtime) + `Google Colab` (GPU 训练与按需推理)。

## 目录结构

```text
biomorph-garage/
├── supabase/
│   └── migrations/001_initial_schema.sql   # Supabase 完整建表、pgvector、Trigger、RLS、Realtime、Storage 与种子数据
├── colab/
│   ├── 01_train_bio_mapper.ipynb           # OpenCLIP 生物特征权重训练并写入 Supabase
│   ├── 02_pregenerate_fallback_cache.ipynb # SDXL-Turbo 批量预生成兜底概念图上传 Supabase Storage
│   └── 03_live_inference_server.ipynb      # 演示期 Colab GPU 在线推理 + Cloudflare Tunnel 心跳注册
├── backend/
│   ├── app/                                # FastAPI (AI 感知、HITL 权重更新、Colab 路由、订单报价状态机、Admin)
│   └── tests/test_api.py                   # Pytest 自动化验证套件
├── godot-garage/
│   ├── project.godot                       # 锁定 Compatibility (WebGL2) 渲染器 + WebBridge Autoload
│   ├── export_presets.cfg                  # 单线程 Web 导出至 ../web/public/godot/index.html
│   ├── scenes/main_garage.tscn             # VehicleBody3D + Marker3D 挂点 + 车门枢轴 + GPUParticles3D 风洞
│   └── scripts/                            # web_bridge.gd & garage_controller.gd (强类型 GDScript)
└── web/
    └── src/lib/godot-bridge.ts             # Next.js <-> Godot 4 强类型 postMessage 通信桥
```

## 快速启动

### 1. 初始化 Supabase
1. 在 [Supabase](https://supabase.com) 新建项目。
2. 打开 **SQL Editor**，粘贴运行 `supabase/migrations/001_initial_schema.sql`。
3. 复制 `Project URL`、`anon key` 和 `service_role key` 填入 `backend/.env`（参考 `backend/.env.example`）。

### 2. 启动与测试 FastAPI 后端
```bash
cd backend
cp .env.example .env
.venv/bin/pytest -v
.venv/bin/uvicorn app.main:app --reload --port 8000
```
*(不填 Supabase 密钥也可直接以本地 Demo 模式运行并跑通全部单元测试与 Swagger 文档 `http://localhost:8000/docs`。)*

### 3. 运行 Google Colab 训练与兜底预生成
- 将 `colab/01_train_bio_mapper.ipynb` 和 `colab/02_pregenerate_fallback_cache.ipynb` 上传至 Google Colab（选择 T4 GPU），填入 Supabase 凭证后一键运行，即可完成初始权重与兜底图库入库。
- 现场演示需要实时 GPU 生图时，运行 `colab/03_live_inference_server.ipynb` 即可自动向后端注册心跳；断线后后端会自动降级回兜底图库。

### 4. 导出 Godot 4 Web 3D 引擎
- 用 **Godot 4.3+** 打开 `godot-garage/project.godot`。
- 在 `Project -> Export` 中选择预设 **`Web (Single-Threaded)`** 导出至 `web/public/godot/index.html`。

### 5. 启动 Next.js 前端
```bash
cd web
cp .env.example .env.local
npm install
npm run dev
```
打开 `http://localhost:3000` 即可访问首页、Bio-AI Lab (`/create`)、3D 车库 (`/garage/demo-eagle`)、Staff 看板 (`/staff/dashboard`) 与 Admin 权重后台 (`/admin`)。

