# 阶段 3：艾宾浩斯复习排期、选书与小测、提醒与跨端同步

**目标**：让工具真正具备每天长期背词的能力——第二天打开先复习昨天和前天的词、按遗忘曲线复习到期词、随机抽查老熟词；能自由换词书、按课选学、做单元测验和词汇量自测；支持电脑/手机备份同步与每日日历提醒。

## 一、写哪些文件

| 文件 | 做什么 |
|---|---|
| `src/scheduler.js` | 纯函数艾宾浩斯调度器（间隔表固定为 `[0, 1, 2, 4, 7, 15, 30]` 天）：`buildDailyPlan(words, records, settings, todayStr)` 生成今日计划（结合 `lastDate === todayStr` 与 `record.lastStudyKind` 扣减今日已完成的复习/抽查/新学名额，刷新页面不重置上限）；`applyReviewResult(record, wordId, isCorrect, todayStr, kind)`（`kind` 可选）更新阶梯、下次日期与 `lastStudyKind` |
| `src/pages/decks.js` | 「词书」页：切换当前词书、按课次筛选学习范围、查看词表掌握状态、发起「本课小测」与「词汇量闪电自测」 |
| `src/sync.js` | 跨端同步与提醒工具：`pushGist(token, gistId, saveData)` 与 `pullGist(token, gistId)`（调 GitHub REST API `https://api.github.com/gists` 读写 `jp_study_save.json`，首次无 `gistId` 自动新建私有 Gist 并返回新 ID）；`buildReminderIcs(hour, minute)` 生成每日循环提醒 `.ics` 日历文件内容 |
| `manifest.webmanifest` | 标准 PWA 清单（支持电脑 Chrome/Edge/Safari 或手机添加到桌面/主屏幕全屏打开） |
| `src/exam.js`（可选拆出） | 若 `decks.js` 或 `study.js` 接近 200 行，可将抽测/错题练/词汇量自测的答题面板拆到此文件复用 |
| 更新 `index.html`、`style.css`、`src/app.js`、`src/pages/study.js`、`src/pages/settings.js`、`docs/progress.md` | 接入 `decks.js`、`scheduler.js` 每日队列（先复习、再新学）、学习首页打卡概览条、设置页备份导入导出 + Gist 同步 + 每日提醒按钮，更新阶段 3 进度 |
| `checks/stage3.mjs` | 阶段 3 自检脚本 |

## 二、艾宾浩斯排期规则（`src/scheduler.js`，写死不绕弯）

给定今天日期 `todayStr`（`YYYY-MM-DD`）：
1. **优先复习池（昨天 & 前天刚学的词）**：`!slashed` 且 `stage` 为 `1` 或 `2` 且 `nextDate <= todayStr` 的词，排在最前面。
2. **曲线到期池**：`!slashed` 且 `stage` 在 `3~5` 之间且 `nextDate <= todayStr` 的词，排在后面。
   - **防堆积截断**：第 1 池 + 第 2 池合起来如果超过 `settings.dailyReviewCap`（默认 60），只取前 `dailyReviewCap` 个，多出来的留到明天，绝不让人看着几百个待复习崩溃。
3. **老词随机抽查池**：从 `stage >= 6` 或 `slashed === true`（且 `lastDate < todayStr`）的熟词里，随机抽最多 `5` 个混入复习队尾抽检。
4. **今日新词池**：从当前词书（若选了具体课次则只看该课）尚未有 `record` 的词里，按顺序取 `settings.dailyNewLimit` 个。
5. **答题结果更新（`applyReviewResult`）**：
   - 首次学完新词小循环：`stage = 1`，`nextDate = today + 1 天`。
   - 复习/抽查**一次答对**：`stage = Math.min(6, stage + 1)`，`nextDate = today + INTERVALS[stage]` 天（`stage === 6` 为 30 天后）。
   - 复习/抽查**答错**：`wrongCount + 1`；若原本是熟词（`slashed === true` 或 `stage >= 6`）则退回 `stage = 2`，否则 `stage = Math.max(1, stage - 1)`；同时置 `slashed = false`、`nextDate = today + 1 天`，且当天必须在当前轮重测答对才放行。

## 三、页面分级要求

### 词书页（`src/pages/decks.js`）

| 直接展示 | 折叠（`<details>`） | 不放 |
|---|---|---|
| 词书卡片列表（书名、分类标签、已掌握 / 总词数进度条、「设为当前词书」按钮） | 展开查看当前词书按课次分组的单词清单（显示日文、读音、中文、掌握状态圆点，可点小喇叭发音或恢复被误「斩」的词） | JSON 文件路径 |
| 课次选择器（`全部课次按序学` 或 `只学第 X 课`） | | |
| 三个测验入口按钮：「阶段/本课抽测（10题）」「错题本专练（`wrongCount > 0` 的词）」与「词汇量/掌握度估算自测（跨全词库抽最多 20 题估算掌握率）」 | | |

### 设置页新增块（备份、同步与每日提醒）

| 直接展示 | 折叠（`<details>`） | 不放 |
|---|---|---|
| 连续打卡天数与最近 14 天打卡小方格 | GitHub Gist 电脑/手机同步设置（填 Token 与可选 Gist ID，「上传到云端」「从云端拉取」两个按钮 + 3 行中文获取 Token 说明） | 完整明文 Token（用 `type="password"` 遮罩） |
| 本地备份：「导出 JSON 备份」「导入备份恢复」按钮 | | |
| 每日提醒：选提醒时间（`<input type="time" value="20:30">`）+「下载系统日历每日提醒 (.ics)」按钮 +「开启浏览器桌面通知」按钮 | | |

## 四、不做

- 不建后端同步服务器，不引第三方日历组件库（直接用原生 `<input type="time">` 和 `.ics` 文本下载，Mac 日历与 iPhone 日历双击即导入每日闹钟提醒）。
- 不做语法板块（阶段 4 做）。

## 五、验收

1. 所有代码文件单文件不超过 200 行，无任何第三方依赖。
2. 跨天模拟验证（在 `checks/stage3.mjs` 中构造日期推进）：
   - 第 1 天学完 10 个词 → 第 2 天出现在「昨日/前日优先池」；
   - 连续答对依次按 `+1, +2, +4, +7, +15, +30` 天推进到 `stage = 6`；
   - 构造 100 个到期词时，严格被 `dailyReviewCap = 60` 截断，且昨天/前天的词优先保留；
   - 已 `slashed` 或 `stage = 6` 的熟词每天最多抽查 5 个，抽查答错则取消 `slashed` 并退回 `stage = 2`、次日继续复习。
3. `.ics` 生成验证：包含合法的 `BEGIN:VCALENDAR`、`RRULE:FREQ=DAILY` 与选定时分。
4. 浏览器实测：切换词书、按课筛选、10 题小测、错题专练、词汇量自测、JSON 导出再导入恢复全部正常。
5. `node checks/stage3.mjs` 全部通过。
