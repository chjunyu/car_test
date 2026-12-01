# BioMorph Garage — 完整工程规格文档 (Engineering Specification v1.1)

> **项目名称**：BioMorph Garage（AI-Powered Bio-Vehicle Customization Simulator / AI 生物交通工具改装模拟器）
> **文档版本**：v1.1（技术栈定版：**Next.js + Godot 4 (GDScript Web) + FastAPI + Supabase + Google Colab**）
> **核心升级**：全面引入 **Godot 4 嵌入式 3D 内核**（替代 Three.js/Unity）、**Supabase 全家桶**（托管 PostgreSQL + Auth + Storage + Realtime，大幅砍掉自建基础设施工作量）以及 **Google Colab GPU 训练与按需推理流水线**。

---

## 1. 项目概述与范围分级

### 1.1 产品定位
**BioMorph Garage** 是一个结合 **多模态计算机视觉（VLM/OpenCLIP）**、**生成式 AI（Stable Diffusion + 局部 3D 小挂件生成）**、**Godot 4 Web 实时 3D 改装与物理仿真**、以及 **三端定制电商履约（User / Staff / Admin）** 的 Web 平台。用户上传生物图片，系统提取特征并输出改装 JSON，驱动 Godot 4 实时装配 3D 载具；用户可打分优化 AI 权重、手动深度改装、体验风洞气流与车门碰撞测试、在测试场试驾，并下单由 Staff 报价履约。

### 1.2 功能优先级分级（防烂尾防线）

| 优先级 | 阶段 | 包含功能模块 | 目标 |
| :--- | :--- | :--- | :--- |
| **P0（必须完成）** | Phase 1 (MVP) | Supabase Auth 登录注册、生物图上传、Colab 离线训练初始映射权重 + VLM/CLIP 识别输出 JSON、Godot 4 Web 嵌入式 3D 车库（换色/轮毂/尾翼/灯光/悬挂）与 Next.js 双向通信、保存“我的作品” | 跑通端到端核心体验 |
| **P1（核心亮点）** | Phase 2 | Colab/云端 SD 异步概念图与车衣纹理生成（带 Supabase 缓存兜底）、用户 1–5 星打分自动优化权重、Godot `GPUParticles3D` 风洞测试、左右双车 `Area3D` 开门碰撞安全仿真、局部小装饰 `.glb` 挂件 | 建立 AI 闭环与 Godot 3D 物理亮点 |
| **P2（业务闭环）** | Phase 3 | Admin 权重调参与管理后台、Staff Sell Dashboard（制作/待装/发货/完成）与作品报价、模拟支付状态机、基于 Supabase Realtime 的工单实时沟通与评价回复 | 完成三端完整商业闭环 |
| **P3（扩展加分）** | Phase 4 | 社区广场（瀑布流/点赞/收藏/分享）、Godot `VehicleBody3D` 单环形测试场驾驶模拟、线上零运维部署（Vercel + Supabase + FastAPI） | 锦上添花，按时间余量交付 |

---

## 2. 系统总体架构设计

### 2.1 架构拓扑图

```mermaid
flowchart TB
    subgraph Client["Web 前端 (Next.js 15 + TypeScript + Tailwind)"]
        UI["业务 UI 层 (shadcn/ui)\n首页 / 上传 / 社区 / 订单 / Staff / Admin"]
        Godot["Godot 4.3+ Web 引擎 (GDScript / Compatibility)\n以 iframe 嵌入: 改装车库 / 风洞 / 车门碰撞 / 试驾"]
        UI <--> |"JavaScriptBridge & postMessage (JSON)"| Godot
    end

    subgraph Supabase["Supabase 托管云平台"]
        Auth["Supabase Auth\n注册 / 登录 / JWT"]
        PG[("PostgreSQL 16 + JSONB + pgvector\n业务表 / 改装配置 / 权重矩阵 / 系统配置")]
        Storage[("Supabase Storage\n生物图 / 概念图 / .glb 资产 / 封面截图")]
        RT["Supabase Realtime\n订单实时沟通 & 报价推送"]
    end

    subgraph Backend["Python FastAPI 后端 (AI 编排与核心业务校验)"]
        API["REST API (校验 Supabase JWT + RBAC)"]
        WeightEngine["AI 权重评分与在线更新引擎 (HITL)"]
        Router["AI 路由与兜底调度器"]
    end

    subgraph Colab["Google Colab (免费/Pro GPU 环境)"]
        Train["离线训练 Notebook\nOpenCLIP 特征映射训练 & 概念图缓存预生成"]
        Infer["按需在线推理 Notebook (可选演示模式)\nComfyUI / SD / Qwen-VL + Cloudflare Tunnel"]
    end

    subgraph Fallback["云端 API 与兜底层"]
        CloudVLM["云端 VLM / 3D API\nGemini / Qwen-VL / Tripo"]
    end

    UI <--> Auth
    UI <--> RT
    UI <--> API
    Godot -. "按需加载 .glb / 纹理" .-> Storage
    API <--> PG
    API <--> Storage
    API <--> WeightEngine
    API --> Router
    Router -. "优先路由 (Colab 在线时)" .-> Infer
    Router -. "降级兜底 (Colab 离线时)" .-> CloudVLM
    Train --> |"导出初始权重 & 预置图库"| PG
    Train --> Storage
```

### 2.2 技术栈分工原则（极简高效）

| 层级 | 选型 | 职责定位 |
| :--- | :--- | :--- |
| **Web 业务前端** | Next.js 15 (App Router) + TypeScript + Tailwind CSS + shadcn/ui | 首页、鉴权页、AI 上传分析页、社区、我的作品、订单、Staff 看板、Admin 后台 |
| **3D 交互内核** | **Godot 4.3+ (GDScript, `Compatibility` 渲染器, 单线程 Web 导出)** | 3D 改装车库、风洞粒子、左右车门碰撞仿真、轻量驾驶模拟 |
| **数据与基础设施** | **Supabase (PostgreSQL + Auth + Storage + Realtime)** | 统一托管数据库、用户认证、文件对象存储与实时聊天推送，省去自建 MinIO/WebSocket/Auth |
| **AI 编排与安全后端** | Python 3.12 + FastAPI | 校验 Supabase JWT、执行 VLM/SD/3D 推理调度、计算与更新 AI 权重、处理报价/支付等关键事务 |
| **GPU 训练与推理** | **Google Colab (T4 / L4 GPU)** | 负责离线模型训练、权重初始化、预置概念图批量生成，及答辩/演示期按需挂载 ComfyUI 推理节点 |

---

## 3. AI 核心引擎、Colab 流水线与人机闭环 (HITL)

### 3.1 Google Colab 双模式工程设计（解决 Colab 掉线痛点）

Google Colab 的最大工程痛点是**会话限时断开**和**动态公网地址**。本架构采用“**离线训练固化 + 在线动态注册 + 自动降级兜底**”三层机制，确保 Web 系统 7×24 小时稳定可用：

1. **模式 A：Colab 离线训练与资产预生成（开发期核心）**
   - **`01_train_bio_mapper.ipynb`**：在 Colab GPU 上加载 **OpenCLIP (`ViT-B-32`)** 与生物/载具样本集，训练轻量级特征映射头（或计算生物特征向量与车型原型向量的余弦相似度基线），将初始权重矩阵直接通过 `supabase-py` 写入 `trait_vehicle_weights` 表。
   - **`02_pregenerate_fallback_cache.ipynb`**：在 Colab GPU 上运行 Stable Diffusion / ControlNet，为高频测试生物（狮子、老鹰、鲨鱼、龙、犀牛、猫、狗等 20+ 种）批量预生成高质量概念图与生物纹理车衣贴图，直接上传至 Supabase Storage 的 `concept-art/fallback/` 目录并写入索引表。
2. **模式 B：Colab 按需在线推理（演示期增强）**
   - **`03_live_inference_server.ipynb`**：答辩或测试需要实时跑 ComfyUI / SD 或本地 VLM 时，一键运行该 Notebook，自动拉起推理服务并通过 **Cloudflare Quick Tunnel (`trycloudflare.com`)** 暴露 HTTPS 端点，同时自动调用 Supabase 更新 `system_settings` 表中的 `colab_sd_endpoint` 与心跳时间戳 `colab_last_heartbeat`。
   - **FastAPI 智能路由**：收到生图请求时，FastAPI 先检查 `colab_last_heartbeat` 是否在 60 秒内；若在线则转发给 Colab GPU 实时生成，若离线或超过 40 秒超时，**无缝降级**至云端 API 或 Supabase 预生成兜底图库，前端绝不报错卡死。

### 3.2 四阶段 AI 处理流水线

1. **阶段一：生物视觉感知与特征提取**
   - 优先调用 **VLM（Gemini 2.5 Flash / Qwen2.5-VL API，或 Colab 在线 VLM）** 输出严格 JSON（生物名称、大类、特征标签 `traits`、主色调 Hex、纹理风格、SD Prompt），辅以 OpenCV K-Means 校准主色板。
   - 同步计算图像/文本 512 维 Embedding 存入 Supabase `pgvector`，用于后续相似生物检索与缓存命中。
2. **阶段二：参数映射与打分优化闭环（Human-in-the-Loop）**
   - 后端读取 `trait_vehicle_weights` 表，根据生物特征标签 $T = \{t_1, \dots, t_k\}$ 计算各车身框架与零件的推荐得分：

   $$S(\text{item} \mid T) = \sum_{t \in T} W(t, \text{item}) + \alpha \cdot \text{Prior}(\text{item})$$

   - **用户打分在线优化**：用户对推荐结果提交 1–5 星评分 $r \in \{1,2,3,4,5\}$ 后，计算归一化反馈 $\delta = \frac{r - 3}{2} \in [-1, 1]$，对未被 Admin 锁定的权重执行在线更新（学习率 $\eta = 0.08$）：

   $$W_{\text{new}}(t, \text{item}) = \text{clip}\Big(W_{\text{old}}(t, \text{item}) + \eta \cdot \delta,\ -5.0,\ 5.0\Big)$$

   - **Admin 人工调控**：Admin 在后台可视化查看权重表、评分趋势，并支持**手动修改数值**或勾选 **Lock（锁定）**。
3. **阶段三：概念图与车衣贴图生成（异步任务）**
   - FastAPI 在 `ai_jobs` 表创建记录并异步调度（FastAPI `BackgroundTasks` 调用 Colab / 云端 API），生成完成后上传至 Supabase Storage 并更新 `ai_jobs.status = 'succeeded'`；前端通过 Supabase Realtime 订阅或 2s 轮询自动刷新画面。
4. **阶段四：局部小装饰件 3D 生成**
   - 仅将 **Tripo / Meshy AI**（或 Colab 跑 TripoSR）用于生成车头立标/车顶小挂件 `.glb`，归一化尺寸后上传至 Supabase Storage，交由 Godot 挂载到 `slot_hood_ornament`。

### 3.3 AI 输出标准 JSON 契约（Next.js 与 Godot 共用）

```json
{
  "build_id": "bld_8f2a1c",
  "creature": {
    "name": "Golden Eagle",
    "category": "bird",
    "traits": ["high_speed", "winged", "predator", "sharp_lines"],
    "palette": ["#D4AF37", "#1C1C1C", "#5C4033"]
  },
  "vehicle_config": {
    "chassis_id": "chassis_fighter_coupe",
    "parts": {
      "wheel": "wheel_turbine_01",
      "spoiler": "spoiler_wing_sharp_02",
      "headlight": "light_hawk_led_01",
      "bodykit": "kit_aero_carbon_01",
      "ornament_glb_url": null
    },
    "paint": {
      "primary_hex": "#D4AF37",
      "secondary_hex": "#1C1C1C",
      "metallic": 0.82,
      "roughness": 0.25,
      "wrap_texture_url": null
    },
    "suspension_offset": -0.02
  }
}
```

---

## 4. Godot 4 (GDScript) 3D 引擎规范与 Web 通信协议

### 4.1 Godot 4 Web 导出铁律（建工程第一天锁定）
1. **编程语言**：**纯 GDScript（开启强类型 `Static Typing`）**，禁止在 Web 模块混用 C#。
2. **渲染器**：锁定 **`Compatibility`（OpenGL ES 3 / WebGL 2）**，确保本地调试与浏览器画面 100% 一致。
3. **线程模式**：开启 **Single-threaded Web Export（单线程导出）**，不依赖 `COOP/COEP` 隔离头，直接放入 Next.js `public/godot/` 目录作为静态资源托管。
4. **资产与内存预算**：基础车身 `.glb` 控制在 1–3 MB，贴图最大 1024×1024 或 2048×2048，导出产物开启 Brotli/Gzip 压缩，确保浏览器（含移动端）流畅不 OOM。

### 4.2 Godot 场景节点树规范

```text
MainRoot (Node3D)
├── WebBridge (Node)                    # 封装 JavaScriptBridge 与 postMessage 收发
├── EnvironmentSetup (WorldEnvironment) # 展厅/风洞/户外天空盒切换
├── CameraRig (Node3D)                  # 车库 360° 轨道相机 / 试驾跟随相机
├── VehicleAssembly (VehicleBody3D)     # 统一载具根节点（车库模式冻结物理，试驾模式激活）
│   ├── ChassisMesh (Node3D)            # 动态加载的基础车身 .glb
│   │   ├── PivotDoorLeft (Node3D)      # 左车门枢轴 + AnimationPlayer + Area3D 碰撞盒
│   │   ├── PivotDoorRight (Node3D)     # 右车门枢轴 + AnimationPlayer + Area3D 碰撞盒
│   │   ├── slot_spoiler (Marker3D)     # 尾翼挂点
│   │   ├── slot_headlight (Marker3D)   # 车灯挂点
│   │   ├── slot_bodykit (Marker3D)     # 车身套件挂点
│   │   └── slot_hood_ornament (Marker3D) # AI 小装饰件挂点（支持运行时 GLTFDocument 加载）
│   ├── WheelFL / FR / RL / RR (VehicleWheel3D) # 四轮物理悬挂 + 轮毂模型替换
├── WindTunnelRig (Node3D)              # GPUParticles3D 气流粒子 + 风阻着色器（风洞模式激活）
├── DoorSafetyStage (Node3D)            # 左右 2.4m 间距参考车 + 碰撞距离测算脚本（安全模式激活）
└── TestTrack (Node3D)                  # 精简环形测试场（驾驶模式激活）
```

### 4.3 四个核心 3D 模式的 Godot 实现要点
- **改装车库 (`mode = "garage"`)**：冻结 `VehicleBody3D` 物理，动态实例化对应 `.glb` 挂入 `Marker3D`，修改 `StandardMaterial3D` 的 `albedo_color`/`metallic`/`roughness`，通过 `HTTPRequest` + `GLTFDocument` 运行时加载 Supabase Storage 中的自定义小装饰 `.glb` 和车衣贴图。
- **风洞测试 (`mode = "wind_tunnel"`)**：切换暗色环境光，开启 `WindTunnelRig` 中的 `GPUParticles3D` 气流粒子；粒子速度与颜色梯度由当前配置汇总的风阻系数 $C_d$ 实时驱动。
- **安全展示：左右双车开门碰撞 (`mode = "door_safety"`)**：显示左右两辆间距可调（2.1m–2.8m，默认 2.4m）的低模参考车；接收 Next.js 滑块角度（0°–70°）旋转 `PivotDoorLeft/Right`，利用 `Area3D` 重叠检测与 `RayCast3D` 测算安全距离（cm），碰撞瞬间将车门轮廓高亮为红色并回传告警状态给 Next.js。
- **轻量化驾驶模拟 (`mode = "drive"`，P3)**：解冻 `VehicleBody3D`，启用 `VehicleWheel3D` 的 `engine_force`、`steering`、`brake`，在单张环形测试场中支持 WASD 驾驶、镜头跟随与实时车速回传。

### 4.4 Next.js ↔ Godot 4 双向通信协议 (`postMessage`)

所有消息采用统一格式 `{ "type": string, "payload": object }`：

| 方向 | `type` | `payload` 示例 | 用途 |
| :--- | :--- | :--- | :--- |
| Godot → Next.js | `GODOT_READY` | `{ "version": "1.1" }` | 通知前端引擎已加载完毕，可注入数据 |
| Next.js → Godot | `LOAD_BUILD` | `{ "vehicle_config": { ... } }` | 注入 AI 推荐或已保存的完整改装 JSON |
| Next.js → Godot | `UPDATE_PART` | `{ "slot": "spoiler", "part_id": "spoiler_wing_02", "glb_url": "..." }` | 实时更换单个零件或颜色/悬挂 |
| Next.js → Godot | `SET_MODE` | `{ "mode": "door_safety", "params": { "bay_width": 2.4, "door_angle": 45 } }` | 切换车库/风洞/开门安全/试驾模式并传参 |
| Next.js → Godot | `CAPTURE_PREVIEW` | `{ "width": 1280, "height": 720 }` | 请求 Godot 截取当前 3D 画面（Base64 PNG）用于作品封面 |
| Godot → Next.js | `SAFETY_TELEMETRY` | `{ "left_gap_cm": 12.4, "is_colliding": false, "max_safe_angle": 58 }` | 实时回传开门安全距离或风洞/车速遥测数据 |
| Godot → Next.js | `PREVIEW_CAPTURED` | `{ "image_base64": "data:image/png;base64,..." }` | 返回 3D 截图供 Next.js 上传至 Supabase Storage |

---

## 5. Supabase 数据库、存储、Realtime 与 RLS 设计

### 5.1 实体关系图 (ER Diagram)

```mermaid
erDiagram
    profiles ||--o{ creature_uploads : uploads
    profiles ||--o{ builds : creates
    profiles ||--o{ orders : places
    profiles ||--o{ build_ratings : submits
    profiles ||--o{ reviews : writes
    creature_uploads ||--o{ ai_jobs : triggers
    creature_uploads ||--o{ builds : inspires
    builds ||--o{ build_ratings : receives
    builds ||--o{ orders : ordered_as
    builds ||--o{ community_interactions : gets
    orders ||--o{ order_messages : has
    vehicle_parts ||--o{ trait_vehicle_weights : weighted_in
```

### 5.2 PostgreSQL 核心数据表结构（托管于 Supabase）

| 表名 | 核心字段 | 说明 |
| :--- | :--- | :--- |
| **`profiles`** | `id (UUID PK, FK -> auth.users.id)`, `username`, `role (user/staff/admin)`, `avatar_url`, `is_active`, `created_at` | 通过 Supabase Trigger 在用户注册时自动创建 |
| **`system_settings`** | `key (VARCHAR PK)`, `value (JSONB)`, `updated_at` | 存储 `colab_sd_endpoint`、`colab_last_heartbeat`、是否强制开启兜底模式等全局开关 |
| **`creature_uploads`** | `id (UUID PK)`, `user_id (FK)`, `image_url`, `creature_name`, `category`, `traits (JSONB)`, `palette (JSONB)`, `vlm_raw_json (JSONB)`, `embedding (vector(512))`, `created_at` | 生物原图、VLM 分析结果与 `pgvector` 特征向量 |
| **`ai_jobs`** | `id (UUID PK)`, `user_id (FK)`, `upload_id (FK)`, `job_type (concept_image/wrap_texture/ornament_3d)`, `prompt`, `status (queued/processing/succeeded/failed_fallback)`, `result_url`, `fallback_used (BOOL)`, `created_at`, `finished_at` | 异步生图与小装饰 3D 任务记录（开启 Realtime 推送） |
| **`vehicle_parts`** | `id (VARCHAR PK)`, `part_type (chassis/wheel/spoiler/headlight/bodykit/ornament)`, `name`, `glb_url`, `thumbnail_url`, `base_price (DECIMAL)`, `drag_delta (FLOAT)`, `downforce_delta (FLOAT)`, `is_active (BOOL)` | 标准化 3D 零件目录，`.glb` 存于 Supabase Storage |
| **`trait_vehicle_weights`** | `id (SERIAL PK)`, `trait_key (VARCHAR)`, `part_id (FK)`, `weight (FLOAT)`, `sample_count (INT)`, `is_locked (BOOL)`, `updated_by (UUID nullable)`, `updated_at` | Colab 初始化 + 用户打分在线更新 + Admin 锁定控制 |
| **`builds`** | `id (UUID PK)`, `user_id (FK)`, `upload_id (FK nullable)`, `title`, `chassis_id (FK)`, `config_json (JSONB)`, `concept_image_url`, `preview_image_url`, `aero_metrics (JSONB)`, `estimated_price (DECIMAL)`, `is_public (BOOL)`, `likes_count (INT)`, `created_at`, `updated_at` | 用户的 3D 改装作品（完整 JSON 配置） |
| **`build_ratings`** | `id (UUID PK)`, `build_id (FK)`, `user_id (FK)`, `rating (INT 1-5)`, `feedback_text`, `weight_applied (BOOL)`, `created_at` | 用户对 AI 推荐的评分记录 |
| **`orders`** | `id (UUID PK)`, `order_no (UNIQUE)`, `user_id (FK)`, `build_id (FK)`, `assigned_staff_id (FK nullable)`, `status (VARCHAR)`, `base_price (DECIMAL)`, `quoted_price (DECIMAL nullable)`, `quote_note`, `paid_at`, `created_at`, `updated_at` | 定制订单、Staff 手动报价与状态流转 |
| **`order_messages`** | `id (UUID PK)`, `order_id (FK)`, `sender_id (FK)`, `sender_role`, `content (TEXT)`, `created_at` | 订单工单聊天记录（开启 Supabase Realtime） |
| **`community_interactions`** | `id (UUID PK)`, `build_id (FK)`, `user_id (FK)`, `action_type (like/bookmark)`, `created_at` | 社区点赞与收藏 |
| **`reviews`** | `id (UUID PK)`, `user_id (FK)`, `order_id (FK nullable)`, `rating (INT 1-5)`, `content`, `staff_reply`, `replied_by (FK nullable)`, `replied_at`, `created_at` | 系统评价与 Staff 回复 |

### 5.3 Supabase Storage Buckets & Realtime & RLS 策略

- **Storage Buckets**：
  - `creature-uploads`（Private，签名 URL 访问）：用户上传的原始生物图。
  - `concept-art`（Public Read）：AI 生成概念图、车衣纹理及 Colab 预置兜底图库。
  - `3d-assets`（Public Read，开启长效 CDN 缓存）：标准化车身/零件 `.glb` 及用户生成的 3D 小挂件。
  - `build-previews`（Public Read）：Godot 导出的作品 3D 封面截图。
- **Realtime 开启表**：
  - `order_messages`：User 与 Staff 在订单页实现**零自建 WebSocket** 的实时聊天。
  - `orders`：Staff 修改报价或推进物流状态时，用户页面实时收到状态变更通知。
  - `ai_jobs`：Colab/后端完成生图后，前端无需密集轮询即可秒级收到结果。
- **Row Level Security (RLS) 核心策略**：
  - `builds`：本人可读可改，公开作品 (`is_public = true`) 所有人可读，Staff/Admin 全部可读。
  - `orders` & `order_messages`：仅订单归属 User、Staff 与 Admin 可读；报价与状态推进仅允许通过 FastAPI（使用 `service_role` 校验角色后写入）。
  - `trait_vehicle_weights` & `system_settings`：普通用户只读或禁止直接修改，仅 Admin 与 FastAPI 后端可写。

---

## 6. 核心状态机与权限矩阵

### 6.1 订单报价与履约状态机（Sell Dashboard）

```mermaid
stateDiagram-v2
    [*] --> pending_quote: 用户提交定制询价
    pending_quote --> quoted: Staff/Admin 修改作品定价并推送
    quoted --> pending_quote: 用户要求重新调整方案/议价
    quoted --> paid_mock: 用户确认报价并完成模拟支付
    paid_mock --> in_production: Staff 接单制作
    in_production --> ready_to_install: 制作完成，进入待装
    ready_to_install --> shipped: 安装质检完毕，发货
    shipped --> completed: 用户确认收货 / 订单完成
    pending_quote --> cancelled: 用户取消
    quoted --> cancelled: 用户取消
```

### 6.2 RBAC 权限矩阵

| 功能模块 | User | Staff | Admin |
| :--- | :---: | :---: | :---: |
| 上传生物图 / AI 分析 / 3D 改装 / 风洞 / 开门碰撞 / 试驾 | ✅ | ✅ | ✅ |
| 作品打分（优化 AI 权重） / 社区点赞收藏分享 | ✅ | ❌ | ✅ |
| 提交定制订单 / 模拟支付 / 发表系统评价 | ✅ | ❌ | ❌ |
| 查看全部历史作品与订单（Sell Dashboard） | 仅自己 | ✅ 全部 | ✅ 全部 |
| **修改作品定价并实时推送给用户** | ❌ | ✅ | ✅ |
| 与用户实时沟通 / 回复系统评价 | 仅自己订单 | ✅ 全部 | ✅ 全部 |
| **修改/锁定 AI 权重参数 / 管理 Colab 端点与兜底开关** | ❌ | ❌ | ✅ |
| 管理用户账号 / 上架 3D `.glb` 零件 | ❌ | ❌ | ✅ |

---

## 7. 前后端交互分工与 FastAPI 接口清单

为了发挥 Supabase 的最大开发效率，前后端采用**清晰的双通道分工**：
- **直连 Supabase SDK（Next.js 前端）**：登录/注册/登出（Supabase Auth）、读取公开社区作品、读写 `order_messages`（含 Realtime 订阅）、查询零件目录。
- **必走 FastAPI 后端（`/api/v1/*`，携带 Supabase Access Token）**：所有 AI 推理、权重计算、关键状态机流转（报价/模拟支付/履约推进）与 Admin 敏感操作。

### FastAPI 核心接口清单
- **AI 模块 (`/api/v1/ai`)**
  - `POST /ai/analyze-creature` — 接收生物图 Storage 路径，调用 VLM + 权重引擎返回推荐 JSON
  - `POST /ai/generate-concept` — 创建 `ai_jobs` 并路由至 Colab / 云端 SD / 兜底图库
  - `POST /ai/generate-ornament` — 异步生成独立 3D 小装饰 `.glb` 并写入 Storage
  - `POST /ai/builds/{build_id}/rate` — 提交 1–5 星评分并原子更新 `trait_vehicle_weights`
- **订单与 Staff 模块 (`/api/v1/orders`, `/api/v1/staff`)**
  - `POST /orders` — 校验作品并生成待报价订单
  - `POST /orders/{order_id}/pay` — 校验状态为 `quoted` 后执行模拟支付
  - `PATCH /staff/orders/{order_id}/quote` — Staff/Admin 修改定价并触发通知
  - `PATCH /staff/orders/{order_id}/status` — 严格按状态机推进 `in_production → ready_to_install → shipped → completed`
- **Admin 与 Colab 运维模块 (`/api/v1/admin`)**
  - `PATCH /admin/weights/{weight_id}` — 手动修改或锁定 AI 权重
  - `POST /admin/colab/heartbeat` — 供 Colab Notebook 注册/续期动态推理端点 URL（带专用 API Key 校验）
  - `PATCH /admin/settings` — 切换“强制兜底演示模式”等全局开关

---

## 8. 前端页面路由规划 (Next.js App Router)

| 路由路径 | 对应页面 | 核心特性 |
| :--- | :--- | :--- |
| `/` | 首页 | 项目展示、社区精选、快速入口“车辆改装开始” |
| `/auth/login` `/auth/register` | 登录 / 注册 / 忘记密码 | 接入 Supabase Auth，按 `profiles.role` 自动跳转对应端 |
| `/create` | 生物上传 & AI 分析页 | 上传/拍照 → 展示生物特征、色板、推荐车型与异步概念图对比 |
| `/garage/[buildId]` | **3D 改装车库（核心页）** | 左侧/底部 Next.js 控制面板 + 中央 **Godot 4 Web iframe**，支持实时改装、一键切换**风洞测试**与**开门碰撞测试**、打分与保存 |
| `/drive/[buildId]` | 驾驶模拟页（P3） | 全屏加载 Godot 4 `mode = "drive"` 环形测试场 |
| `/my-builds` | 我的作品 | 查看、重新编辑、删除、分享链接、一键提交定制询价 |
| `/orders` `/orders/[id]` | 我的订单与实时沟通 | 报价确认、模拟支付、物流进度、Supabase Realtime 客服聊天、评价 |
| `/community` | 社区广场 | 作品瀑布流、点赞、收藏、进入只读 3D 展示 |
| `/staff/dashboard` | **Staff 系统（Sell Dashboard）** | 看板视图（制作/待装/发货/完成）、报价弹窗、工单聊天与评价回复 |
| `/admin` | **Admin 控制台** | AI 权重矩阵可视化调参、Colab GPU 在线状态监控与兜底开关、用户与 3D 零件管理 |

---

## 9. 零运维部署方案与非功能指标

相比原自建架构，采用 Supabase + Colab 后**无需购买昂贵的 GPU 云服务器**即可完成完整线上部署：

| 组件 | 推荐托管方案 | 成本 |
| :--- | :--- | :--- |
| **Next.js 前端 + Godot Web 静态产物** | **Vercel**（自动开启 Brotli 压缩与全球 CDN） | 免费层足够 |
| **PostgreSQL + Auth + Storage + Realtime** | **Supabase Cloud** | 免费层足够（500MB DB + 1GB Storage） |
| **FastAPI 后端** | **Render / Railway / Fly.io**（轻量 CPU 容器） | 免费/极低成本 |
| **AI 训练与按需重型推理** | **Google Colab (T4 GPU)** + 云端 VLM 免费/低价 API | 免费/极低成本 |

---

## 10. 分阶段实施计划与验收清单 (Definition of Done)

| 阶段 | 周期建议 | 核心验收标准（DoD） |
| :--- | :---: | :--- |
| **Phase 1: MVP 核心闭环** | 2–3 周 | 1. Supabase 建表/Storage/Auth 就绪；Next.js + FastAPI 脚手架跑通<br>2. Colab 跑通 `01_train_bio_mapper.ipynb` 并将初始权重写入 Supabase<br>3. 上传生物图 → VLM 返回 JSON → Godot 4 Web iframe 加载并自动换色/换件<br>4. 车库手动改装、Godot 截图回传并保存至“我的作品” |
| **Phase 2: AI 闭环 + Godot 3D 亮点** | 2–3 周 | 1. Colab `02_pregenerate_fallback_cache.ipynb` 预置兜底图库完成；`03_live_inference_server.ipynb` 掉线自动降级验证通过<br>2. 用户打 1–5 星后，Supabase `trait_vehicle_weights` 实时更新<br>3. Godot 风洞 `GPUParticles3D` 与左右双车 `Area3D` 开门碰撞可交互演示<br>4. 支持挂载 1 个 AI 生成的小装饰 `.glb` |
| **Phase 3: 电商与三端后台** | 2 周 | 1. 用户下单 → Staff 在 Sell Dashboard 报价 → 用户模拟支付 → Staff 推进至“完成”全流程打通<br>2. Supabase Realtime 订单实时聊天与评价回复生效<br>3. Admin 后台可实时修改/锁定 AI 权重并监控 Colab 在线状态 |
| **Phase 4: 社区、试驾与上线** | 2 周 | 1. 社区广场支持瀑布流、点赞、收藏、分享<br>2. Godot `VehicleBody3D` 单环形测试场试驾流畅运行<br>3. Vercel + Supabase + FastAPI 全链路线上部署验收通过 |
