# 衣有四时 · M12clothesME2026

把喜欢的样子，穿进日常。

当前应用版本：**v3.0.0**（V10–V30 全部七个阶段、25 项本地可执行任务已完成自测并留证，待主驾驶 Codex 独立验收；合并 `main` 与正式上线另行确认）。

- [项目说明书](docs/衣装选择说明书.md)
- [开发总工单](.collab/tickets/T-001.md)
- [分阶段执行与验收](.handoff/tasks/START.md)
- [第一阶段](.handoff/tasks/V10.md)

## 快速启动与测试（v1.0+）

```bash
# 1. 干净安装依赖（首次或 CI 复现）
npm ci

# 2. 启动本地开发预览（仅监听 127.0.0.1，不暴露公网）
npm run dev
# 停止服务：在运行终端按 Ctrl+C

# 3. 类型检查、单元测试、静态构建与四视口 E2E 验收
npm run typecheck
npm test
npm run build
npm run test:e2e

# 4. 服务端（v2.0+）隔离测试库回归
uv run --project server python -m pytest server/tests
```

- **本地数据存储**：浏览器 IndexedDB（数据库名 `yiyousishi_local_db`），`personal`（私人库）与 `demo`（20 件演示库）严格隔离。
- **备份与恢复**：点击右上角「私人库 / 示例库 · 备份」可导出带 `schemaVersion` 与 SHA-256 校验清单的 `.json` 备份包（含图片），导入前先预览件数与冲突，确认后才原子切换。

## 服务器工作方式

在反重力当前的新加坡主机用 ubuntu 执行。阿里云保留作后续验收，不从这里发起第二次 SSH，也无需克隆 GitHub 或切换用户。

```bash
cd /home/ubuntu/M12clothesME2026 || exit 1
export PATH="$HOME/.local/bin:$PATH"
git status -sb
node -v && npm -v && uv --version
```

打开已有仓库，先检查 `pwd`、`id -un`、`git status -sb`、`git rev-parse HEAD`、`git remote -v`。使用 `dev/antigravity`，未经核对不切换分支、不覆盖改动。main 为主驾驶验收基线。

## 直接读写 GitHub

仅使用经授权的本仓库专用身份。先运行 `git ls-remote origin HEAD` 确认直连权限。若授权未完成，保留当前工作树，仍可本地开发和提交，标明未推送。首次由主驾驶建立远端 dev/antigravity 和本地跟踪关系。每次开始先确认工作树干净、当前分支为 dev/antigravity，再执行 `git pull --ff-only`。保持 main 作为验收基线。

按工单修改、自测、更新说明书，逐个暂存白名单内文件。用 `git diff --cached --check` 和 `git diff --cached --stat` 核对凭证、照片、测试数据与范围。提交后执行 `git push origin dev/antigravity`，用 `git rev-parse HEAD` 和 `git ls-remote origin refs/heads/dev/antigravity` 核对提交号，一致后回报。

分支分歧、权限错误或远端更新时保留现场，禁止强推、硬重置、直接修改 main 或用个人令牌替代。GitHub 写权限作用于整个仓库，分支约定由执行者遵守。主驾驶从 GitHub 拉取指定提交做独立验收。禁止操作其他仓库或生产服务。

## 运行边界

- 只在项目用户环境装工具，检查 node、npm、python3、uv 和依赖的兼容性。若系统版本不足，采用用户级隔离环境，禁止替换全局 Node 或 Python。运行重任务前检查内存与磁盘，逐项执行，测试浏览器优先在主驾驶电脑运行。
- 开发服务只监听 127.0.0.1 空闲端口。经 SSH 隧道预览，不能开放安全组、改反代或接管现有端口。浏览器本地数据按访问来源隔离，切换端口前备份。
- 代码、示例与测试不使用私人照片、真实账号、生产库或凭证。生成图片与截图只保留脱敏证据。提交前核对暂存清单，禁止直接全目录提交。
- Windows 的范围门禁与协同验收由主驾驶负责。服务器检查结果按子工单记录，缺依赖或未运行的项目明列，不得宣称已通过。
