# LayerCraft · AI 原生分层图片编辑器

> 专为 AI Agent 持续协作设计的分层图片编辑器（Antigravity Plugin + MCP Server + MCP App 交互式画布）。
> 彻底解决 AI 改图「只想改一个地方，却把其他地方也改崩了」的核心痛点。

## 为什么需要 LayerCraft？

传统 AI 图像生成和修改把整张图当成一张扁平像素图：你只想换一句文案、调一下背景光影，模型往往会把商品瓶身、Logo 或排版一起改变形。

LayerCraft 从底层数据结构到 MCP 工具与交互画布，都为 **AI Agent 像专业设计师一样持续迭代同一个工程** 而设计：

| 核心能力 | 说明 |
| :--- | :--- |
| **独立图层** | 图片、矢量图形、可编辑文字分层管理；支持层级调整、透明度、混合模式、显隐、复制与非破坏性编辑 |
| **对象识别与提取** | 支持前景视觉对象自动检测 + AI 语义对象注册，一键将目标抠出为独立透明浮动图层，并平滑修补原底图空洞 |
| **局部编辑 (ROI)** | 画布框选局部区域，支持实时局部调色/滤镜，以及 `prepare_local_edit → AI 局部重绘 → apply_local_edit` 羽化贴回闭环，选区外 100% 像素保留 |
| **可编辑文字** | 非破坏性矢量渲染文字层（中英文字体、字号、字重、描边、投影、胶囊底板），支持画布双击原地修改与 AI 直接改文案 |
| **精确定位** | 像素级 `X / Y / W / H / 旋转` 编辑、安全区网格吸附、九宫格一键对齐（相对画布或参考图层） |
| **锁定区域 (硬保护)** | 支持图层级锁定 + 空间锁定区域（矩形 / 椭圆），服务端在像素级硬性拦截所有局部编辑，确保受保护主体 **0 像素漂移** |
| **修改前后对比** | 每次人工与 AI 修改自动记录不可变快照；支持左右滑动对比、像素差异热力图验证（含锁定区零漂移校验）与一键无损回滚 |

内置 4 套运营模板：**电商主图 (`ecommerce_hero`)**、**活动海报 (`event_poster`)**、**小红书/社媒封面 (`social_cover`)**、**广告信息流横幅 (`ad_banner`)** 以及空白画布 (`blank`)。

---

## 快速安装（作为 Antigravity 插件）

环境要求：Node.js `>= 20`

```bash
git clone https://github.com/hhhhhh1140/LayerCraft.git
cd LayerCraft
npm install
./scripts/install-plugin.sh
```

脚本会自动编译 MCP Server 与单文件 React MCP App，并将完整插件安装至 `~/.gemini/config/plugins/layercraft/`。

安装完成后即可在 Antigravity 中：
- 在对话右侧栏 **+** 菜单打开 **「LayerCraft 画布」**，或在左侧边栏打开 **「LayerCraft 编辑器」**；
- 直接对 Agent 下达结构化改图指令（内置 `skills/layercraft/SKILL.md` 工作流指南会自动引导 Agent 遵循锁定区与分层编辑原则）。

---

## 项目结构

```text
LayerCraft/
├── plugin.json                    # Antigravity 插件清单
├── mcp_config.json                # MCP Server 启动配置
├── assets/logo.svg                # 插件矢量图标
├── bin/layercraft-server          # 跨环境 Node 启动器
├── skills/layercraft/SKILL.md     # AI 设计师协作工作流 Skill
├── scripts/install-plugin.sh      # 一键编译并安装到本机 Antigravity 插件目录
└── src/
    ├── shared/types.ts            # 工程、图层、对象、锁定区、快照与 Diff 类型定义
    ├── server/
    │   ├── index.ts               # MCP Server（29 个模型 & App 工具 + MCP App UI 资源）
    │   ├── store.ts               # 本地工程持久化、不可变版本快照与导出管理
    │   ├── engine.ts              # Sharp 合成渲染、锁定区像素硬保护、对象检测/提取与 Diff 热力图
    │   └── templates.ts           # 电商/海报/社媒/广告预设模板生成器
    └── app/
        ├── App.tsx                # MCP Apps SDK 宿主桥接与工作台状态管理
        └── components/
            ├── CanvasStage.tsx    # 交互式画布、ROI 框选、锁定区覆盖层、滑动对比与热力图
            ├── LeftSidebar.tsx    # 图层树 / 对象识别 / 锁定区管理面板
            └── RightInspector.tsx # 精确定位 / 排版属性 / 局部调色 / 历史快照 / AI 协同指令
```

## License

MIT
