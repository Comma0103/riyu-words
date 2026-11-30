# 阶段 1：骨架、本地存取、小喇叭发音与五十音随身表

**目标**：搭好零依赖的网页骨架，跑通本地存档和日语发音，把「五十音」页完整做出来。其余四张页面先显示一句占位提示。

## 一、写哪些文件

只写下面列出的文件，不要提前建后面阶段的空文件：

| 文件 | 做什么 |
|---|---|
| `package.json` | 只放 `{"private": true, "type": "module"}`，不加任何 `dependencies` |
| `README.md` | 不超过 25 行：这是什么、怎么在本地起网页（`python3 -m http.server 8000`）、怎么跑自检 |
| `index.html` | 网页唯一入口：顶栏标题 + 五个导航按钮（`学习`、`词书`、`语法`、`五十音`、`设置`）+ 主内容容器 `<main id="app-main">` |
| `style.css` | 清爽日系留白卡片风：柔和浅色底、圆角白卡片、大号清晰日文字体栈（`"Hiragino Sans", "Noto Sans JP", sans-serif`）；电脑宽屏居中（最大宽 `760px`），手机窄屏底部或紧凑顶栏自适应 |
| `src/store.js` | `loadSave(storage)`：读 `jp_study_save_v1`，缺省字段自动用 `docs/design.md` 里的默认值补齐；`saveSave(data, storage)`：更新 `updatedAt` 并写回；`exportJson(data)` 返回格式化 JSON 字符串，`parseImportJson(text)` 校验顶层结构后返回存档对象（方便 Node 自检注入内存 `storage` 测试，浏览器默认用 `window.localStorage`） |
| `src/audio.js` | `speak(text, { audioUrl = '', rate = 1.0 } = {})`：有 `audioUrl` 先用 `Audio` 播，失败或为空时调 `speechSynthesis`（`lang = 'ja-JP'`，先 `cancel()` 防叠音）；环境不支持时静默返回不报错 |
| `data/kana.json` | 完整五十音数据：清音（46 个，含拨音 `ん`）、浊音与半浊音（25 个）、拗音（33 个：清拗音 21 + 浊/半浊拗音 12，不含罕用的 `ぢゃ` 行）。每项含 `{ romaji, hira, kata, row, col, type, origin }`，其中 `col` 为 `0~4` 列号方便对齐，`origin` 写简短汉字字源提示（如 `"あ←安，ア←阿"`） |
| `src/pages/kana.js` | `renderKanaPage(container, { settings, speak })`：渲染交互式五十音随身对照表 |
| `src/app.js` | 管理当前页签（阶段 1 默认停在 `五十音` 页方便验收；阶段 2 起默认停在 `学习` 页）；其余四个页签先渲染卡片提示“阶段 N 完成后可用” |
| `checks/stage1.mjs` | 阶段 1 自检脚本 |
| `docs/progress.md` | 把阶段 1 状态改为“完成”并填一句备注 |

## 二、五十音页（`src/pages/kana.js`）要求

顶部放两组轻量切换按钮：
- 分类切换：`清音`（默认） / `浊音·半浊音` / `拗音`
- 显示模式：`平片同显`（默认，大字平假名 + 旁注片假名） / `只看平假名` / `只看片假名`

点击任意假名格子：立刻调用 `speak(hira)` 朗读该假名，并在顶部或底部弹出/更新一行「当前选中假名详情条」（也可展开折叠说明）。

| 直接展示 | 折叠（`<details>`） | 不放 |
|---|---|---|
| 分类切换、平/片显示切换、语速 `1.0x / 0.75x` 快捷切换 | 「汉字字源速记总表与拼读小贴士」（说明平假名源自汉字草书、片假名源自汉字偏旁，以及长音/促音/拨音一句话读法） | 内部数组下标、JSON 键名 |
| 按行排列的假名网格（清音严格按 5 列对齐，`や` 行与 `わ` 行空位留白对齐，不挤乱）：每格显示假名与罗马音 | | |
| 点击某格后高亮，显示它的大号平假名、片假名、罗马音、汉字字源（`origin`）和小喇叭重播按钮 | | |

## 三、不做

- 不建 `decks/`、`questions/`、`scheduler.js`、`conjugator.js`。
- 不用 Canvas 画笔顺动画，不引第三方图标包或字体 CDN（系统日文字体足够清晰，离线也能秒开）。

## 四、验收

1. 仓库下没有 `node_modules`；`package.json` 里没有任何依赖字段。
2. 每个 `.js` 代码文件均不超过 200 行。
3. `data/kana.json` 条目齐全且无空读音：清音 46 个、浊音与半浊音 25 个、拗音 33 个，每项都有 `hira`、`kata`、`romaji`、`origin`。
4. `src/store.js` 在空存储时返回含完整默认 `settings` 的对象；修改字段保存后再读出一致；导入非法 JSON 时抛出中文 `Error`。
5. 启动 `python3 -m http.server 8000` 打开页面：清音按 5 列工整对齐（`や` 行、`わ` 行空位正确），切换平/片假名、点击格子发音与字源显示正常，手机宽度（`375px`）不横向溢出。
6. `node checks/stage1.mjs` 全部通过（自动检查上述第 1、2、3、4 条及关键文件存在性）。
