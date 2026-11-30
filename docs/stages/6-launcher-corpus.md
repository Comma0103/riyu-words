# 阶段 6：跨平台双击即开（关页自动存档停服）与《新标日》全六册语料接入

**目标**：①让电脑端用户不用敲终端命令——双击脚本即可后台启动服务并打开网页，关掉网页时自动把最新学习进度与现场落盘保存并停止后台服务，下次双击无缝衔接（同时保持静态 GitHub Pages 手机端零报错可用）；②接入评审侧准备好的《新标日》初上下、中上下、高上下全 6 册词库与扩充版 ACG 词库并完成全量校验。

## 一、写或改哪些文件

（注：阶段 6 开工前，评审侧会先把清洗好的 `biaori-1.json` ~ `biaori-6.json` 与扩充 `acg-core.json` 放入 `data/decks/` 并更新 `data/manifest.json`。）

| 文件 | 做什么 |
|---|---|
| `launcher.py` | 纯 Python 3 标准库跨平台启动器（≤ 150 行，支持 macOS / Windows / Linux）：①从 `8000` 起自动找空闲本地端口（`127.0.0.1`），启动多线程 HTTP 静态文件与本地存档服务，并自动调用 `webbrowser.open` 打开页面；②提供本地接口：`GET /api/local-save`（读取仓库根目录 `user_save.local.json`，不存在返回 `null`）、`POST /api/local-save`（原子写入 `user_save.local.json`）、`POST /api/heartbeat`（按标签页标识刷新活跃时间戳）、`POST /api/bye`（若请求体非空且为合法存档 JSON 则先原子写入 `user_save.local.json`，随后移除该标签页标识）；③**自动停服守护线程**：启动后给 15 秒首连宽限期；按标签页分别统计心跳（单标签页超 15 秒无心跳视为过期移除），当最后一个活跃标签页关闭后进入 3 秒等待期（刷新产生的新心跳自动取消停服），到期仍无活跃标签页则优雅关闭退出进程。支持 `--no-browser` 与 `--port` 参数方便自检脚本测试 |
| `启动日雨单词.command` | macOS 双击启动脚本（赋予 `chmod +x` 可执行权限）：切到脚本所在目录，后台静默启动 `python3 launcher.py` 后自动关闭或最小化终端提示，直接弹出浏览器进入日雨单词 |
| `启动日雨单词.bat` | Windows 双击启动脚本：切到脚本所在目录，优先用 `start "" pythonw launcher.py` 无黑框后台启动并弹开浏览器，若无 `pythonw` 则回退 `python launcher.py` |
| `src/localClient.js` | 前端本地服务桥接模块（≤ 80 行）：①生成当前标签页唯一标识，启动时探测 `POST /api/heartbeat`（超时 800ms）；若返回 404 或失败（如手机访问 GitHub Pages 静态站），立即置为纯静态模式，后续不发任何 `/api/*` 请求、不报任何错；②若连接成功（电脑双击模式）：对比磁盘 `GET /api/local-save` 与浏览器 `localStorage` 的 `updatedAt`，自动采用更新的那份存档；此后每次 `saveSave` 异步推送一份到 `/api/local-save`，每 4 秒发一次带标签页标识的 `/api/heartbeat`；监听 `pagehide` 事件，先尝试用 `navigator.sendBeacon` 发送带存档的 `/api/bye`，若超过浏览器 64KB 限额返回 `false`，立即退回发送空的 `/api/bye`（仅带标签页标识）确保停服通知必达 |
| 更新 `src/app.js`、`src/store.js`、`scripts/build-decks.mjs`、`README.md` | 接入 `localClient.js`；确保 `build-decks.mjs` 支持全 6 册课次校验；在 `README.md` 写明电脑双击启动方式（macOS / Windows）与手机在线访问方式 |
| 更新 `checks/stage4.mjs` 与新增 `checks/stage6.mjs` | 放宽 `stage4.mjs` 中仅限前两册课次范围的断言以兼容 `biaori-3`~`biaori-6`；编写阶段 6 自检脚本 |
| `docs/progress.md` | 把阶段 6 状态改为“完成”并填一句备注 |

## 二、不做

- 不用 Electron、Tauri、PyInstaller 打包几百兆安装包。
- 不装任何 pip 或 npm 第三方包。

## 三、验收

1. 全仓所有代码与脚本文件（`.html / .css / .js / .mjs / .py`）单文件均 ≤ 200 行，单行 ≤ 110 字符，零第三方依赖；`启动日雨单词.command` 具备可执行权限（`100755`）。
2. 双击启动与关页停服实测（由 `checks/stage6.mjs` 自动拉起真实 `python3 launcher.py --no-browser` 子进程验证）：
   - 服务正常响应首页 HTML 与词书 JSON；
   - `POST /api/local-save` 写入存档后，`GET /api/local-save` 读回一致；
   - 模拟刷新（先发 `/api/bye`、1 秒内再发 `/api/heartbeat`）服务**不会**误退；
   - 模拟关闭网页（发 `/api/bye` 带最新 `session` 现场后不再发心跳），`user_save.local.json` 内容已更新为最新现场，且 `launcher.py` 子进程在 **5 秒内自动退出（退出码 0）**（自检脚本在临时目录测试或测完清理测试存档，不污染工作区）。
3. 静态托管兼容验证：无 `/api/*` 的纯静态环境（如 GitHub Pages）下，前端静默退回纯 `localStorage` 模式，功能 100% 正常。
4. 全量词库校验：`node scripts/build-decks.mjs --check` 通过，《新标日》初上下、中上下、高上下全 6 册与 ACG 词库全部登记在册、词条合法，词书按需加载流畅不卡顿。
5. `stage1.mjs` 至 `stage6.mjs` 六份自检全部通过。
