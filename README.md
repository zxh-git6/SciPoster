# SciPoster 可部署源代码说明

本目录用于整理当前 `SciPoster` 项目里“对部署和继续协作真正有用”的源代码、脚本、agent 资源与 PR 交接材料，便于后续：

- 交给部署同学继续整理部署文件
- 手动同步到 GitHub 仓库
- 作为“agent / 前后端联调”阶段后的可部署源码快照

本目录基于截至 `2026-07-20` 的现有项目状态整理，重点参考了：

- `agent` 对话里已经确认的 agent 结构与 skill 挂载结论
- “前后端联调”对话里已经跑通的前端、后端、FastClaw 联调路径

## 1. 目录说明

- `app/`
  - 当前前端源码
  - 保留了 `src/`、`public/`、`package.json` 等可继续部署和二次开发的必要文件
  - 已排除 `node_modules/` 和 `dist/`

- `backend/`
  - 当前后端源码与后端脚本
  - 保留了 `src/`、`scripts/`、`.env.example`、`package.json`
  - 已排除 `node_modules/`、`dist/`、运行期 `generated/`、本机数据库与本机 `.env`

- `docs/`
  - 当前主项目下已有的部署/集成相关文档
  - 可用于部署说明、汇报材料、交接说明继续整理

- `fastclaw-agents/`
  - 当前 FastClaw agent 目录
  - 包含各 agent 的 `SOUL.md` / `IDENTITY.md`
  - 包含 upload-oriented skills 源目录
  - 包含 4 个核心 upload skill zip

- `scripts/`
  - 当前项目下可直接复用的 FastClaw/联调脚本

- `sciposter_deploy-pr-material/`
  - 已整理好的 `Moonia-Cherry/sciposter_deploy` PR 交付材料
  - 包含 `config/agents.json`、`deploy.example.json`、`docs/`、`manifest.json` 和 skill 包
  - 用于后续继续向部署仓库同步

## 2. 当前真实部署结构

根据“agent / 前后端联调”现状，当前真实结构是：

- 前端目录：`D:\SciPoster\app`
- 后端目录：`D:\SciPoster\backend`
- FastClaw 根目录：`D:\State_Key_Lab_Media_Convergence_Communication\poster\fastclaw-dev\fastclaw-dev`
- FastClaw HOME：`D:\SciPoster\fastclaw-home-fixed`
- FastClaw workspace 根目录：`D:\SciPoster\fastclaw-home-fixed\workspaces`
- FastClaw 网关地址：`http://127.0.0.1:18954`
- 后端 API 地址：`http://127.0.0.1:8787`

链路为：

1. 前端提交任务到 backend
2. backend 根据任务类型路由到对应 FastClaw agent
3. FastClaw agent 调用各自挂载的 upload-oriented skill
4. skill 在 workspace 中写出交付物与预览文件

## 3. FastClaw 初始化参数

当前项目真实脚本以 `scripts/start-fastclaw.ps1` 为准，主要参数为：

- `FASTCLAW_HOME=D:\SciPoster\fastclaw-home-fixed`
- `FASTCLAW_PORT=18954`
- `FASTCLAW_BIND=loopback`
- `FASTCLAW_SANDBOX_ENABLED=true`
- `FASTCLAW_SANDBOX_BACKEND=docker`
- `FASTCLAW_SANDBOX_IMAGE=thinkany/fastclaw-sandbox:latest`
- `NO_PROXY=127.0.0.1,localhost`
- `no_proxy=127.0.0.1,localhost`

## 4. Agent 与 Skill 挂载

根据当前 agent 对话确认，推荐正式挂载方式如下：

- `poster-agent` -> `academic-poster-fastclaw-upload`
- `poster-fastclaw-upload-agent` -> `academic-poster-fastclaw-upload`
- `slides-agent` -> `slides-fastclaw-upload`
- `popular-article-agent` -> `popular-article-fastclaw-upload`
- `xiaohongshu-agent` -> `xhs-fastclaw-upload`

说明：

- `poster-agent` 是 backend 正式路由使用的海报 agent
- `poster-fastclaw-upload-agent` 用于独立演示/联调链路
- 当前项目采用“单 agent 单主 skill”方式，避免无关通用 skill 增加规划轮次和超时风险

## 5. 已经跑通的核心能力

结合“前后端联调”与现有产物，当前至少已经形成这些可复用闭环：

- 学术海报生成链路
  - 输出 `academic-poster.pptx`
  - 输出 `academic-poster.svg`
  - 输出 `academic-poster.png`
  - 输出 `poster-preview.html`

- 组会 PPT 生成链路
  - 以 `slides-agent + slides-fastclaw-upload` 为核心

- 微信公众号文章链路
  - 以 `popular-article-agent + popular-article-fastclaw-upload` 为核心
  - 输出文章正文、预览、导出包

- 小红书文案链路
  - 以 `xiaohongshu-agent + xhs-fastclaw-upload` 为核心

- 前后端联调链路
  - 前端可提交任务
  - backend 可转发到 FastClaw
  - FastClaw 可返回产物并落盘

## 6. 交给部署同学时重点说明

部署同学最需要关注：

1. `backend/.env.example`
2. `scripts/start-fastclaw.ps1`
3. `scripts/init-fastclaw-agents.ps1`
4. `scripts/sync-fastclaw-agent-files.ps1`
5. `fastclaw-agents/README-upload-skills.md`
6. `sciposter_deploy-pr-material/`

## 7. 建议的手动部署顺序

1. 启动 Docker Desktop
2. 启动 FastClaw
3. 初始化 5 个 agent
4. 同步 agent 文件
5. 挂载对应 skill
6. 配置 backend `.env`
7. 启动 backend
8. 启动前端
9. 进行上传任务联调

## 8. 手动同步到 GitHub 的建议方式

如果要把这一份代码继续推到 GitHub，建议：

1. 新建一个干净仓库或新分支
2. 把本目录作为“交接包源码”同步进去
3. 优先提交这些部分：
   - `app/`
   - `backend/`
   - `docs/`
   - `fastclaw-agents/`
   - `scripts/`
   - `sciposter_deploy-pr-material/`
4. 不要把本机私有运行数据提交上去，例如：
   - `node_modules/`
   - `dist/`
   - `generated/`
   - `data/`
   - 本机 `.env`

## 9. 手动推 GitHub 的命令示例

```powershell
git clone <your-repo-url>
cd <repo-dir>
git checkout -b chore/add-deployable-sources
Copy-Item -Recurse -Force D:\SciPoster\工程交付\可部署源代码\* .\
git add .
git commit -m "Add deployable SciPoster source package"
git push -u origin chore/add-deployable-sources
```

## 10. 当前目录的定位

本目录不是运行时目录，而是“交接与继续部署”的整理包。

也就是说：

- 它适合发给部署同学
- 适合继续同步到 GitHub
- 适合做部署说明和阶段性交付
- 不建议直接拿它当运行中的开发工作区
