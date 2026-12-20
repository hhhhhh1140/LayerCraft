---
name: layercraft
description: >-
  AI 原生分层图片编辑工作流：使用 LayerCraft MCP 工具像专业设计师一样持续迭代电商主图、活动海报、社媒封面和广告素材。支持独立图层、对象识别与提取、选区局部编辑、非破坏性可编辑文字、九宫格精确定位、空间锁定区域硬保护以及修改前后像素级对比。
---

# LayerCraft · AI 设计师工作流指南

当用户需要创建或持续修改电商主图、海报、社交媒体封面、广告横幅，或要求「只改图片的某一个地方，不要动其他部分」时，使用 `layercraft_studio` MCP 服务器提供的工具进行结构化分层编辑。

## 核心设计原则（绝不破坏未指定区域）

1. **先读工程状态，再动手**
   - 调用 `get_project` 获取当前图层树、坐标、可编辑文字、锁定图层与空间锁定区（Lock Zones），必要时用 `read_file` 查看 `latestSnapshotPath` 确认当前画面效果。
   - 若用户尚未创建工程，优先调用 `create_project`（选择合适的模板：`ecommerce_hero` / `event_poster` / `social_cover` / `ad_banner` / `blank`）或 `open_editor`。

2. **严守锁定区与锁定图层**
   - 已被锁定的图层（`locked: true`）或启用的空间锁定区（`lockZones`）代表用户明确保护的区域（如商品瓶身、品牌 Logo、人脸等）。
   - 未经用户明确许可，**不得解锁或删除锁定区**。所有局部像素修改必须经过 `apply_local_edit` / `apply_local_adjustment`，由服务端执行像素级硬性拦截。

3. **按修改性质选择最精准的工具（避免整图重画）**
   - **改文案 / 价格 / 促销角标 / 字体样式**：直接用 `update_layer` 修改对应的 `text` 图层，或用 `add_text_layer` 新增独立可编辑文字图层，**绝不用生图模型直接把文字烤进像素**。
   - **改位置 / 对齐 / 缩放 / 层级**：直接用 `align_layer`（九宫格对齐）或 `update_layer`（精确 `x, y, width, height, rotation`）和 `reorder_layer`。
   - **从扁平底图中拆分/移动某个物体**：先调用 `detect_objects`（或看图后用 `register_objects` 标注精准语义框），再调用 `extract_object_to_layer` 将该物体提取为独立透明图层并修补背景空洞，之后即可自由移动、缩放或单独锁定。
   - **局部重绘 / 换局部背景 / 换局部道具（AI 局部编辑标准闭环）**：
     1. 调用 `prepare_local_edit(projectId, layerId, roi)` 导出裁剪后的选区图 `roiImagePath` 和带锁定标注的全图指引 `annotatedGuidePath`。
     2. 仅针对 `roiImagePath` 调用图像编辑/生成能力（如 `image-generator` 子代理）生成局部替换图 `patchImagePath`。
     3. 调用 `apply_local_edit(projectId, layerId, roi, patchImagePath, featherPx)` 将结果平滑羽化贴回原图层——服务端自动确保选区外和所有锁定区域 **0 像素漂移**。
   - **局部调色 / 氛围光 / 局部虚化**：直接调用 `apply_local_adjustment`，实时生效且自动保护锁定区。

4. **修改后验证与实时刷新画布**
   - 重大视觉或局部修改完成后，调用 `compare_revisions` 验证 `changedPercent` 与 `lockedAreaDriftPixels === 0`（证明未误改锁定区域）。
   - 调用 `open_editor(projectId)`（必要时传 `compareMode: "split"` 或 `"diff"`）刷新侧栏画布，方便用户直接拖动前后对比滑块验收。
   - 用户确认定稿后，调用 `export_image` 导出高清 PNG / JPEG / WebP 成品。
