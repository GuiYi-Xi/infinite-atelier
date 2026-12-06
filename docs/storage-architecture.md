# 画布存储架构重构方案

> 结论先行：当前"所有工程塞进一条 IndexedDB 记录 + 每次改动整体重写"的设计，在数据量增长后会产生**写放大、启动全量加载、内存驻留、图片解码失控**四重叠加效应。目标方案是**分层存储 + 内容寻址 + 缩略图分离 + Worker 写入 + 配额治理**，把写入成本从 O(全部数据) 降到 O(改动的那一个工程)，把内存占用从 O(全部工程 + 全部图片) 降到 O(当前工程 + 可见缩略图)。

---

## 一、现状诊断（含实测数据）

### 1.1 实测结果

用与 Chrome 同款 V8 引擎做的量化基准（单节点元数据 811 bytes）：

| 场景 | 全库 JSON | 全量序列化 | 单工程序列化 | 放大倍数 | 全量结构克隆 |
|---|---|---|---|---|---|
| 10 工程 × 100 节点 | 0.80 MB | 2.6 ms | 0.23 ms | 11× | 5.7 ms |
| 30 工程 × 300 节点 | 7.13 MB | 18.4 ms | 0.56 ms | 33× | 42.7 ms |
| 100 工程 × 500 节点 | 39.59 MB | **96.8 ms** | 0.97 ms | **100×** | **290 ms** |

启动阶段（100 工程 × 500 节点，全库 35.8 MB）：解析全库 **112 ms**、常驻内存 **+32 MB**；索引方案解析仅 **0.04 ms**（索引 8 KB），单工程按需解析 1.24 ms。
模拟"平移画布 5 秒（10 次 viewport 保存）"：重度场景主线程累计阻塞 **950 ms**；只写当前工程后降到 **17.6 ms**。

### 1.2 代码级根因

| # | 问题 | 位置 | 后果 |
|---|---|---|---|
| 1 | **单一大文档**：所有工程的 nodes/connections/chatSessions 存在一条记录里 | `web/src/stores/canvas/use-canvas-store.ts:124-133` | 数据量线性放大每次写入；启动必须全量加载 |
| 2 | **全量重写**：任何拖拽/输入/流式回复最终都触发整库 JSON.stringify + IndexedDB 写入 | `use-canvas-store.ts:50-59`（400ms 防抖）+ `project.tsx:393-396` | 中等数据每次保存 18 ms，重度 97 ms 主线程阻塞 |
| 3 | **viewport 走同一重路径**：平移/缩放 500ms 存一次，却重写整库 | `web/src/pages/canvas/project.tsx:398-412` | 纯浏览操作也会卡顿 |
| 4 | **无可见性剔除**：所有节点都渲染成真实 img，无 IntersectionObserver / content-visibility / 虚拟化 | `web/src/components/canvas/canvas-node.tsx:766,880` | 1024×1536 图解码≈6 MB 位图，200 张≈1.2 GB 内存 → 浏览器换页、整机变慢 |
| 5 | **无缩略图**：节点与素材卡片直接使用原图 | 同上；`canvas-side-panel.tsx:455,458` | 解码成本与内存随像素增长，与显示尺寸无关 |
| 6 | **启动全量水合素材**：rehydrate 时为每个素材建 blob URL | `web/src/stores/use-asset-store.ts:45-59` | 启动 IO 与内存 O(素材总数) |
| 7 | **打开工程全量水合**：一次性 Promise.all 解析全部节点图片 | `project.tsx:331`、`lib/canvas/canvas-generation-helpers.ts:45-57` | 大工程打开瞬间内存尖峰 |
| 8 | **GC 靠全表扫描**：删除后遍历所有 store 递归找引用 | `image-storage.ts:69-83`、`file-storage.ts:52-66` | 删除操作 O(全部数据) |
| 9 | **无配额与持久化治理**：未调用 navigator.storage.persist()，用量统计函数是死代码 | `web/src/services/local-storage-usage.ts`（无引用） | 浏览器可在磁盘紧张时清理数据；用户看不到占用 |
| 10 | **写入在主线程**：stringify、结构克隆、IDB 提交全在 UI 线程 | 全链路 | 长任务触发掉帧/无响应 |

### 1.3 对"数据多了会拖慢整机"的解释

体积本身不直接拖慢 CPU，真正的机制是：

1. **渲染内存（主因）**：无剔除地解码大图 → 浏览器进程 RSS 飙升 → 系统内存压力/交换分区 → 整机卡顿。
2. **主线程长任务**：全量序列化 + 结构克隆，实测单次最高 97 ms / 290 ms。
3. **启动成本**：解析整库 + 为所有素材建 blob URL。
4. **磁盘/Profile 膨胀（次因）**：Chrome 把 IndexedDB Blob 存在用户 Profile 目录，媒体库过大影响浏览器自身启动与维护，但不直接吃 CPU。
5. **数据被清理后重建**：未申请持久化，素材被浏览器回收后会触发重新生成/重复下载。

---

## 二、目标架构

~~~text
┌──────────────────────────── 主线程（UI） ─────────────────────────────┐
│  React 状态（仅当前工程可见部分）                                       │
│  ├─ 工程列表 ← project_index（8 KB 级，启动即载）                       │
│  ├─ 画布节点 ← 可见窗口 + 缩略图（IntersectionObserver 剔除）           │
│  └─ 编辑动作 → SaveCoordinator（脏标记 + 400ms 空闲 + pagehide 冲刷）   │
└───────────────────────────────┬───────────────────────────────────────┘
                                │ postMessage（结构化克隆/可转移）
┌───────────────────────────────▼───── Storage Worker ──────────────────┐
│  写入串行化 · 去重(sha256) · 缩略图生成(OffscreenCanvas) · 迁移        │
└───────────────┬──────────────────────────────┬────────────────────────┘
                │                              │
      ┌─────────▼──────────┐         ┌─────────▼──────────┐
      │ IndexedDB          │         │ OPFS（大媒体）      │
      │ projects(索引)      │         │ media/ab/abcdef…    │
      │ project_docs(按 id) │         │ 随机读写/流式/range │
      │ blobs(按 sha256)    │         └────────────────────┘
      │ thumbs(256/1280)    │
      │ refs(引用关系)       │
      └────────────────────┘
~~~

---

## 三、关键机制

### 3.1 写入协调器（收益最大、改动最小）

- 每个工程一个脏标记，落盘只写**当前工程的那一条记录**；
- 400 ms 空闲防抖 + visibilitychange/pagehide 立即冲刷，消除"改完立刻关页面丢最后改动"；
- **viewport 单独存小记录**，平移缩放不再触碰大文档；
- 所有写入经 Storage Worker，主线程只负责 postMessage。

预期：写放大从 11~100× 降到 ≈1×，平移卡顿从 950 ms 降到 <20 ms。

### 3.2 缩略图 + 可见性剔除（解决整机变慢）

- 导入/生成时在 Worker 中用 createImageBitmap + OffscreenCanvas 生成 256px（列表）与 1280px（画布预览）两级 WebP；
- 画布节点默认渲染 1280px 缩略图，仅在放大超过阈值、打开编辑器、导出时取原图；
- 节点容器用 content-visibility: auto + IntersectionObserver 窗口化，滚出视口的节点卸载 img src，释放解码位图；
- 素材库同理：卡片只用 256px 缩略图，配合 loading="lazy"。

预期：500 节点工程的渲染内存从 GB 级降到百 MB 级。

### 3.3 内容寻址 + 引用计数

- blob key = sha256(bytes)：同一张图被画布/素材/历史/备份多处引用时**只存一份**；
- refs 表记录引用方，删除时按引用计数回收（O(改动量)），替代现有全表扫描 GC；
- 迁移时顺带合并历史遗留的重复 blob（旧数据的 data:image 迁移路径曾产生副本）。

### 3.4 大媒体用 OPFS

- 超过阈值（建议 2 MB）的图片/视频/音频写入 **OPFS**（navigator.storage.getDirectory()），Worker 内用同步句柄写入，支持流式与 range 读取；
- 元数据、缩略图、索引仍留在 IndexedDB（结构化查询友好）；
- 收益：避免大 Blob 造成的 Profile 膨胀与整块读放大，视频导出/预览可流式处理。

### 3.5 配额、持久化与归档

- 首次用户交互时调用 navigator.storage.persist()，把 Bucket 升级为 persistent；
- 把已有的 readLocalStorageUsage() 接入设置页，展示 用量/配额/各 store 占用；
- 阈值策略：>70% 提醒、>85% 阻止继续导入并引导归档；
- **冷归档**：N 个月未打开的工程导出为 zip/atelier 落盘（Chromium 用 showSaveFilePicker，其他浏览器回退下载），本地只保留索引 + 封面缩略图，打开时按需恢复。

### 3.6 可选：真实磁盘库模式

1. **File System Access API**：用户选本地目录作为素材库，索引与缩略图仍走 IDB（Chromium 最佳，其他浏览器回退导入导出）；
2. **Tauri/Electron 外壳**：原生文件系统 + SQLite 索引 + 缩略图缓存，与 Web 版共用 UI。

建议先做浏览器版（OPFS 已覆盖绝大多数场景），桌面外壳作为商业化增值版本。

---

## 四、迁移路线

| 阶段 | 内容 | 工作量 | 验收指标 |
|---|---|---|---|
| **P0 安全网** | 迁移前强制导出备份；双读单写（新代码能读旧格式） | 0.5 天 | 旧数据可无损打开 |
| **P1 拆文档**（最高 ROI） | canvas_store 拆成 index + per-project doc + viewport 小记录；写入协调器；pagehide 冲刷 | 1~2 天 | 保存主线程 <5 ms；平移期间零大文档写入 |
| **P2 脱离主线程 + 缩略图** | Storage Worker；thumbs store；画布窗口化渲染；素材懒水合 | 2~3 天 | 500 节点工程渲染内存 <300 MB；打开工程 <300 ms |
| **P3 媒体层** | OPFS 大媒体 + sha256 去重 + refs 引用计数 GC | 2~3 天 | 重复导入同一文件不增占用；删除操作 O(1) |
| **P4 治理** | persist 申请、用量面板、阈值告警、冷归档 | 1~2 天 | 50 GB 库可正常导入/归档，无崩溃 |

### 迁移实现要点

- 新库名 infinite-atelier、schemaVersion 从 2 起，**旧库保留只读**直到迁移校验通过；
- 迁移在 Worker 内分批执行：canvas_store → 拆分写入 → 校验记录数/引用完整性 → 标记 migratedAt → 下次启动清理旧键；
- 失败可回滚：旧键不动，新键带 draft 标记，重启时重试；
- zustand persist 仅保留给轻量设置；大型数据改为显式 repository 层（`web/src/storage/`），避免 persist 每次 set 都序列化整个 state。

---

## 五、方案对比

| 方案 | 写入成本 | 内存 | 适用规模 | 结论 |
|---|---|---|---|---|
| A. 现状（单大文档 + 主线程） | O(全部)×N | O(全部工程+全部图) | <50 工程 | 不可持续 |
| B. 分层 IDB + Worker + 缩略图 | O(当前工程) | O(当前工程+可见图) | 数百工程/数千素材 | **推荐基线** |
| C. B + OPFS 大媒体 + 内容寻址 | O(改动量) | 同上 + 流式媒体 | 数十 GB 素材 | **目标形态** |
| D. SQLite WASM + OPFS VFS | O(改动量) | 优 | 同上 | 查询能力最强，但需 Worker+OPFS，体积与 COOP/COEP 约束更重；当前数据模型为文档型，收益低于成本 |
| E. Tauri/Electron 原生库 | 最优 | 最优 | 无上限 | 作为增值桌面版，而非替代 Web 版 |

Dexie.js 可作为 B 的落地选择（版本化 schema、索引、批量事务、迁移钩子），相对裸 localforage 只增加约 20 KB gzip，显著降低实现与维护成本。

---

## 六、验收基准（可直接落成测试页）

在应用内加隐藏路由 /bench，用真实 IDB 复现并输出：

1. 冷启动到工程列表可交互：目标 <300 ms（500 工程）；
2. 单次编辑到落盘完成的主线程阻塞：目标 <5 ms；
3. 连续平移 5 秒的掉帧：目标 0 次 >50 ms 长任务；
4. 打开 1000 节点工程：目标 <500 ms、堆内存 <200 MB；
5. 渲染 1000 张 1024×1536 图片的 RSS：目标 <500 MB；
6. 导入 1 GB 素材的耗时与峰值内存；
7. 删除 500 个素材的耗时（验证引用计数 GC）。

---

## 七、风险与兼容性

- **Safari 配额更保守**：大媒体场景需提前做向导与归档提示；
- **OPFS 同步句柄仅 Worker 可用**：写入层必须 Worker 化，这同时也是 P2 的收益；
- **File System Access API 非全平台**：目录库模式只能作为增强路径，导出/导入必须保留；
- **迁移不可逆风险**：P0 的备份与双读单写必须先落地；
- **缩略图一致性**：裁剪/蒙版/放大后需同步失效并重建，否则预览与结果不一致。

---

*本文档基于当前工作区代码审查与本地基准测试（Node v22 / V8）编写；浏览器端阈值建议在目标机型上用第六节基准页复测。*

---

## 八、实现状态（已落地）

重构已按 P0-P4 实施并通过 `tsc --noEmit` 与生产构建（Vite 打包出独立 `opfs-worker` 分块）。

| 模块 | 文件 | 说明 |
|---|---|---|
| IDB 基础层 | `web/src/storage/idb.ts` | 单连接 + 短事务 Promise 封装；新库 `infinite-atelier`，8 个 object store |
| 数据模型 | `web/src/storage/schema.ts` | 索引条目 / 工程文档 / 视口 / 素材 / Blob / 缩略图 |
| 工程仓储 | `web/src/storage/project-repo.ts` | 索引、文档、视口读写与引用键收集 |
| 素材仓储 | `web/src/storage/asset-repo.ts` | 按记录读写，替代整库 JSON |
| 写入协调 | `web/src/storage/save-coordinator.ts` | 按工程脏标记 + 400ms 空闲 + `visibilitychange`/`pagehide` 冲刷 |
| 数据规范化 | `web/src/storage/normalize.ts` | 落盘前剥离 blob:/data: 易失 URL，只留稳定 key |
| 旧数据迁移 | `web/src/storage/migrate.ts` | 一次性拆分 `canvas_store`/`asset_store`，旧库只读保留，失败可回滚 |
| Blob 存储 | `web/src/storage/blob-store.ts` | `cas:<sha256>` 内容寻址去重；≥2MB 媒体走 OPFS，否则 IndexedDB；旧 `image:` 键兼容 |
| OPFS Worker | `web/src/storage/opfs-worker.ts` + `opfs-worker-client.ts` | 同步访问句柄写盘（主线程 `createWritable` 在大文件上很慢），不可用时回退 IndexedDB |
| 缩略图 | `web/src/storage/thumbs.ts` | 256px/1280px WebP，入库存量、旧图按需生成，GC 同步清理 |
| 用量与持久化 | `web/src/storage/usage.ts` | 配额、各 store 占用、`navigator.storage.persist()` |
| 画布 store | `web/src/stores/canvas/use-canvas-store.ts` | 内存只保留索引 + 当前工程；`openProject` 改为异步按需加载 |
| 素材 store | `web/src/stores/use-asset-store.ts` | 移除启动时全量 blob 水合；删除时按全量引用做 GC |
| 渲染优化 | `web/src/hooks/use-blob-preview.ts` | 共享 IntersectionObserver 视口剔除 + 缩略图优先，画布与素材网格通用 |
| 缩略图 LOD | `web/src/storage/thumbs.ts` + `canvas-node.tsx` | 按「节点绘制像素 = 宽 × 缩放 × DPR（封顶 2）」选 256 / 640 / 1280 档；<24 设备像素直接以色块占位，不挂 `<img>` |
| 基准页 | `web/src/pages/bench/index.tsx`（`/bench`，无导航入口） | 在真实浏览器复测解码成本、序列化成本、配额与堆占用 |

### 与初版方案的差异

- **引用计数表（`refs`）降级为预留**：GC 改为"先全量重建引用集合再删除"。删除是低频操作，全量扫描不会漂移，比可能因崩溃失真的计数器更安全。
- **OPFS 只允许 Worker 写入**：调研确认主线程 `createWritable` 随文件增大而显著变慢，因此主线程写盘路径已删除，Worker 不可用时直接回退 IndexedDB。
- **工程卡片封面**：索引里保存首个媒体 key，卡片按需解析缩略图，不额外存储封面副本。

### 缩略图 LOD 实测（2026-12-06 补充）

线上表现：画布页面内存达 2 GB 级。原因是节点一律解码 1280px 预览图——位图恒为 `宽 × 高 × 4` 字节，与 CSS 显示尺寸无关，1280×1920 即 **9.4 MB/张**，200 张≈1.8 GB。现在按绘制像素选档，实测（60 节点工程，headless DPR=1）：

| 缩放 k | 节点 CSS 宽 | DOM 节点 | 挂载 `<img>` | 选用档位 |
|---|---|---|---|---|
| 0.03 | 10px | 60 | **0（色块占位）** | — |
| 0.05 | 16px | 60 | **0（色块占位）** | — |
| 0.2 | 64px | 48 | 48 | 256 |
| 0.35 | 112px | 30 | 30 | 256 |
| 0.5 | 160px | 24 | 24 | 256 |
| 1.0 | 320px | 10 | 8 | 640 |
| 2.0 | 640px | 6 | 2 | 640 |
| 4.0 | 1280px | 2 | 1 | 1280 |

结论：远景（缩略总览）阶段单张从 9.4 MB 降到 384 KB，降幅约 96%；近距离仍按需升到 1280，观感不变。Retina（DPR=2）下档位整体上移一级，覆盖物理像素。

### 尚未完成（建议后续）

1. **`objectUrls` 缓存无上限**：`blob-store.ts` 的模块级 Map 只在删除时 revoke，浏览越多常驻 blob 越多，应收敛为 LRU + 引用计数；
2. **打开工程仍全量水合**：`project.tsx` 的 `hydrateCanvasImages` 一次性解析全部节点原图，可改为按可见性惰性解析；
3. **冷工程归档**：导出并删除长期未打开的工程，只保留索引与封面；
4. **旧数据批量重建缩略图**：目前是首次渲染时按需生成，可加一个后台批量任务；
5. **裁剪/蒙版/放大后的缩略图失效重建**：当前编辑结果会生成新 key，旧缩略图由 GC 回收，但同一 key 被原地改写时不重建。

### 验证方式

- `npx tsc --noEmit` 与 `npm run build` 均通过；
- 开发服务器对所有新模块返回 200 且无转换错误；
- `/bench` 在 Chromium 实测：256 / 640 / 1280 档位单张位图分别为 384 KB / 2.3 MB / 9.4 MB；
- 迁移安全性：旧键（`infinite-canvas:canvas_store`/`asset_store`）在迁移后保持不动，迁移标记写入 `meta` 表，失败不会删除任何原始数据。
