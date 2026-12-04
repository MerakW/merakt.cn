# Merak · 数字围场

**简体中文** · [English](./README.en.md)

![Next.js 16](https://img.shields.io/badge/Next.js-16-111111?style=flat-square&logo=next.js&logoColor=white)
![Payload CMS 3](https://img.shields.io/badge/Payload_CMS-3-111111?style=flat-square)
![TypeScript](https://img.shields.io/badge/TypeScript-5%2F7-1f2937?style=flat-square&logo=typescript&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-WAL-1f2937?style=flat-square&logo=sqlite&logoColor=white)
![Node 22-24](https://img.shields.io/badge/Node-22.13%E2%80%9324-1f2937?style=flat-square&logo=node.js&logoColor=white)

[merakt.cn](https://merakt.cn) 是 Merak（`#51`）的个人网站，以赛车围场与航空飞行日志为视觉主轴，融合个人航程档案、Fursuit Friday 摄影集、旅行与技术日志、互动遥测及友链车房系统。

---

## 功能全景

### 页面与模块

| 路由 | 模块 | 核心功能 |
| --- | --- | --- |
| `/` | **围场** | 主图轮播与近况动态、基于 IP 城市级定位的杭州大圆航线简报（支持手动输入三字码）、Team Radio `#51` 无线电播报。 |
| `/flights` | **飞行** | 个人飞行日志、航司 / 机场 / 机型收藏、D3 世界大圆航线图、按机场当地时区展示出位 / 起飞 / 接地 / 入位实际时间，支持 Flighty CSV 导入与可选航班同步。 |
| `/fursuitfriday` | **毛五** | Fursuit Friday 影像流与年度归档、阻尼翻页、短片播放、统一摄影师档案署名，自动解析原图 EXIF 拍摄参数（区分胶片与数码）。 |
| `/blog` | **日志** | 文章与旅行记录、Sector 阅读进度条，富文本支持直接嵌入航程与相册块。 |
| `/visitors` | **候机室** | 生成并导出访客围场通行证（PNG）与留言签注。 |
| `/pit-lane` | **P 房** | F1 围场与暖胎圈赛制风格的友链系统、定时巡检与站标抓取、车队申请、`/pit-lane/garage` 自助车房后台及赛事控制风格邮件通知。 |
| `/pit-wall` | **Pit Wall** | 公开运行遥测（V8 堆内存余量、资源模式、查询延迟采样）、五红灯发车反应挑战（月榜 / 总榜），管理员登录后展示快捷管理入口。 |
| `/merak` · `/card` | **关于与名片** | 个人档案及可独立访问的双语电子名片。 |
| `/admin` · `/manage/*` | **内容后台** | Payload CMS 内容管理、Passkey（WebAuthn）与密码登录、毛五快捷发布、DeepSeek 英文草稿辅助翻译、维护模式开关。 |

### 全局交互与体验

- **塔台终端（`Cmd/Ctrl + K`）**：命令行式全站导航、内置管理员鉴权（Passkey / 密码 + `sudo` 指令）、实时航空气象查询（`metar` / `taf` / `atis`，默认 `ZSHC` 杭州萧山）、隐藏彩蛋与驾驶舱（Cockpit / Flight Deck）视图。
- **双语与主题**：前台支持 `中文 / EN` 即时切换（创作内容逐字段译文与中文回退）、深浅主题切换及 `T` 键遥测覆盖层，遵循系统减少动态效果设置。
- **围场待机屏保**：空闲时自动切入 `IN PIT` / `BLUE FLAG` 钴蓝半调待机画面。
- **可用性与维护态**：支持后台一键切入 `IN PIT` 维护模式（HTTP 503 + 预计恢复时间）以及自定义红旗故障页。

---

## 系统架构

### 技术栈

| 层级 | 核心技术 |
| --- | --- |
| 前端与框架 | `Next.js 16`（App Router / Standalone）、`React 19`、`TypeScript` |
| 内容与存储 | `Payload CMS 3`（Lexical 富文本）、`SQLite`（WAL 模式）、`Sharp` |
| 鉴权与媒体 | `SimpleWebAuthn`（Passkey）、Payload 媒体接口 + 腾讯云 COS / CDN（静态与旧图库资源） |
| 航空与可视化 | `d3-geo` + `topojson-client` + `world-atlas`、`@js-temporal/polyfill`、`exif-reader`、`papaparse` |
| 可选外部集成 | `DeepSeek API`（英文草稿翻译）、`Nodemailer SMTP`（P 房邮件）、家庭端航班同步（FR24 / FlightAware / 可选飞常准）、`AviationWeather.gov` / `FAA D-ATIS`（实时气象） |

### 设计要点

- **单实例全栈**：Next.js Standalone 与 Payload CMS 共进程部署，SQLite 开启 WAL 模式，包含 17 个集合与 2 个全局配置（站点设置、环境级功能开关），启动时按版本执行迁移。
- **多环境与隔离**：区分 `production`（`merakt.cn`）与 `beta`（`beta.merakt.cn`，`SITE_ENV=beta`）。Beta 自动阻断邮件、航班同步、付费查询、COS 写入与友链探测，并附带 `X-Robots-Tag: noindex`。
- **自动化交付**：GitHub Actions 负责校验并在隔离的 Linux AMD64 容器内构建产物——推送 `main` 自动部署 Beta（`beta-deploy.yml`），正式站仅支持手动审批触发（`prod-deploy.yml`）。
- **数据与资源边界**：后台上传媒体走同源 `/api/media`，静态与旧图库资源通过 `assetURL()` 指向 `cos.merakt.cn`（本地预览回退 `public/`）。数据库、私人媒体、环境变量与授权素材均不纳入 Git。

### 目录结构

```text
main-site/
├── .github/workflows/
│   ├── beta-deploy.yml          # main 推送自动构建与 Beta 部署
│   └── prod-deploy.yml          # 手动审批触发正式站部署
├── friends/
│   └── _template.yml            # P 房友链申请数据模板
├── scripts/
│   └── start.sh                 # 一键安装依赖并启动本地开发
└── web/
    ├── src/app/                 # 前台页面、API 路由、电子名片与 Payload 后台
    ├── src/collections/         # 17 个 Payload 数据集合定义
    ├── src/components/          # 围场 UI、终端、地图、遥测与后台组件
    ├── src/lib/                 # 航班、毛五、i18n、P 房、气象、待机等核心逻辑
    ├── src/migrations/          # SQLite 数据库迁移脚本
    ├── scripts/                 # 打包、部署、CI、家庭端同步与静态资源脚本
    ├── tests/                   # 单元测试、集成测试与部署校验
    ├── .env.example             # 环境变量模板
    └── deploy.sh                # 本地打包与部署入口
```

### 常用命令

需要 **Node.js 22.13 – 24.x**：

```sh
cd web
npm ci
cp .env.example .env             # 配置 PAYLOAD_SECRET、DATABASE_URL、SERVER_URL 等

npm run dev                      # 本地开发：http://127.0.0.1:3000
npm run typecheck                # TypeScript 类型检查
npm test                         # 运行单元测试
npm run build                    # 生产构建并校验产物边界
npm run preview:lan              # 局域网构建预览
```

---

## 演进历史

| 时间 | 阶段 | 关键变化 |
| --- | --- | --- |
| `2020.05` | **初代静态站** | 基于 Hexo 搭建并上线个人博客。 |
| `2026.03` | **静态架构迁移** | 从 Hexo 迁移至 Astro，梳理博客与影像页面。 |
| `2026.10` | **全栈重构 · 数字围场** | 重构为 Next.js + Payload CMS + SQLite，确立围场视觉体系，上线飞行日志、毛五相册、候机室登机牌、Passkey、双语与遥测互动。 |
| `2026.11` | **生态与工程化** | 上线 P 房友链与车队自助后台、摄影师统一档案、DeepSeek 英文草稿翻译，并建立 Beta 隔离环境与 GitHub Actions CI/CD。 |
| `2026.12` | **终端与氛围升级** | 升级塔台终端（鉴权指令、实时 METAR/TAF/ATIS 气象与彩蛋）及全站围场待机屏保。 |

---

## 署名与声明

- 飞机插画：[Norebbo](https://www.norebbo.com/)。
- 站内摄影作品按相册与摄影师档案署名展示；源码、摄影、角色形象及第三方素材权利各自归属原作者。飞行日志与终端气象信息仅作个人记录与展示，不作为实时航班或航空运行依据。
