# 阶段 2：背词主流程、三级降级视觉卡与 6 种可插拔题型

**目标**：接通核心背单词体验。打开网页就能按小循环看图文认知卡、听例句发音、点「斩」跳过熟词、做 4 种默认输入题（另含听力、拼写 2 种开关题型），并能在「设置」页控制所有开关。

## 一、写哪些文件

| 文件 | 做什么 |
|---|---|
| `data/manifest.json` | 登记两本初始词书：`biaori-1`（新标日·初级上）和 `acg-core`（ACG 二次元高频词） |
| `data/decks/biaori-1.json` | 内置至少 30 个真实单词：以第 1~2 课词汇为主，并补入涵盖一/二/三类动词、形容词、外来语、同形异义词（如 `手紙`）、成对自他动词（如 `始まる/始める`、`決まる/決める`）的教材词，每个词按《新标日》初级实际所在课次填写 `lesson`（每词至少 1 条自然例句） |
| `data/decks/acg-core.json` | 内置 15 个二次元高频词（如 `約束`、`絆`、`世界`、`魔法`、`部活`、`文化祭`、`宿命`、`先輩` 等，配番剧感自然日语例句） |
| `src/media.js` | `fetchAnimeMedia(kanji, settings)`：若 `enableAnimeMedia` 为真，查 `https://apiv2.immersionkit.com/search?q=...&category=anime&showUrlInMedia=true`（设 2.5 秒超时，结果缓存在内存 Map 中避免重复请求），提取首条有效动漫截图 URL、原声 URL、日文台词与出处番名；断网、超时、跨域或无结果时一律静默返回 `null` |
| `src/visual.js` | `renderVisualBox(container, word, animeMedia)`：实现三级自动降级视觉框渲染（供认知卡与题卡复用） |
| `src/quiz.js` | 纯函数：`pickChoices(targetWord, allWords, count = 4)` 优先从同词性词里抽 3 个不重复干扰项并打乱；`buildSessionBatch(words, getQuestions, batchSize = 5)` 生成小循环步骤队列（逐词认知卡 → 每词抽 1~2 道启用题型），并提供答错回炉逻辑（答错把该词题目塞回本组末尾直到答对） |
| `src/questions/index.js` | 导出全部题型插件列表，以及 `getActiveQuestions(word, settings)` 筛选当前开启且可出的题型 |
| `src/questions/jp-to-cn.js` | **看日选汉**（默认开）：显示日文词（受 `furiganaMode` 控制注音）+ 小喇叭 + 例句语境提示，四选一中文释义（带 `emoji` 图标辅助） |
| `src/questions/cn-to-jp.js` | **看汉选日**（默认开）：显示中文意思 + 词性 + 图标提示，四选一日文写法 |
| `src/questions/kanji-to-kana.js` | **看汉字选假名读音**（默认开，`canAsk` 仅当 `word.kanji !== word.kana` 时才出）：给汉字词，四选一正确平假名读音（自动生成长音/促音/浊音近似干扰项或从同课抽读音） |
| `src/questions/cloze.js` | **例句选词填空**（默认开，`canAsk` 仅当例句包含 `word.kanji` 或 `word.kana` 时才出）：把例句中的目标词挖空成 `［　？　］`，配中文句意，四选一填入 |
| `src/questions/listen.js` | **听音选义**（`defaultOn: false`，受 `settings.enableListening` 控制）：先隐藏日文词只自动播发音（配重播按钮），选完答案后再揭晓日文原词与例句 |
| `src/questions/spell.js` | **假名拼写**（`defaultOn: false`，受 `settings.enableSpelling` 控制）：给中文意思与汉字，输入框敲入平假名（或点选假名块）核对读音 |
| `src/pages/study.js` | 今日学习主界面：含认知卡、三级自动降级视觉框、答题区、「斩」按钮、键盘快捷键（`1~4` 选答案、`Space` 播发音、`Enter` 下一步、`X` 斩掉当前词） |
| `src/pages/settings.js` | 设置页：切换当前词书（阶段 3 词书页上线前方便切书测试）、调节每日新词数、复习上限、假名注音模式（常显 / 悬停显示 / 做题隐藏）、朗读语速、听力题开关、拼写题开关、动漫实景图开关 |
| 更新 `src/app.js`、`style.css`、`docs/progress.md` | 默认首页切为 `学习` 页，接入 `study.js` 与 `settings.js`，补充卡片与选项样式，更新阶段 2 进度 |
| `checks/stage2.mjs` | 阶段 2 自检脚本 |

## 二、页面分级要求

### 学习页（认知卡与答题揭晓态）

| 直接展示 | 折叠（`<details>`） | 不放 |
|---|---|---|
| 顶部进度条（本组第几个 / 剩余几题）与右上角「斩！」按钮 | 更多例句或动漫捕获到的额外台词出处 | `word.id`、`deckId`、`pairWordId` 原始字符串 |
| 大号日文词、假名注音（按设置常显或鼠标悬停显示）、声调核、词性标签（自动词/他动词标明）、单词小喇叭 | 快捷键说明小条（`1-4` 选择 / `Space` 发音 / `Enter` 继续 / `X` 斩） | 接口报错堆栈 |
| **三级自动降级视觉区**：①有图时显示真图/动漫截图（加载失败自动切②） → ②无图有助记时显示大号 `emoji` + `mnemonic` 助记话术 → ③纯文本例句高亮框 | | |
| 中文释义、`originHint`（外来语英文原词或中日同形词提醒）、代表例句（目标词高亮 + 整句小喇叭 + 中文翻译） | | |

### 设置页（阶段 2 范围）

| 直接展示 | 折叠（`<details>`） | 不放 |
|---|---|---|
| 当前词书切换、每日新词数、每日复习上限 | 各开关说明（解释假名三种显示模式的区别、动漫实景图来源与离线自动降级规则） | `gistToken`、`gistId`、备份与提醒（阶段 3 再放） |
| 假名注音模式（常显 / 悬停显示 / 做题隐藏）、朗读语速（`1.0x / 0.75x`） | | 内部存档版本号 `version` |
| 三个勾选开关：听音辨义题（默认关）、假名拼写题（默认关）、联网匹配动漫截图与原声（默认开） | | |

注：阶段 2 尚未接艾宾浩斯跨天排期，学习页先按当前词书过滤掉已有记录的词，每次取 `dailyNewLimit` 个词跑完一轮小循环学习，学完写进 `saveData.records`（记 `stage: 1`，`lastDate` 和 `nextDate` 先记当天与次日 `YYYY-MM-DD`；点「斩」记 `slashed: true, stage: 6`）。

## 三、不做

- 不写跨天艾宾浩斯复习队列、熟词抽查和测验模式（阶段 3 做）。
- 不写动词活用变形器与微语法页（阶段 4 做）。
- 不写备份导出与 Gist 同步（阶段 3 做）。

## 四、验收

1. 所有代码文件单文件不超过 200 行，无任何第三方依赖。
2. 词库校验：`biaori-1.json` 至少 30 词、`acg-core.json` 至少 15 词，所有字段符合 `docs/design.md` 格式，无空 `kana` 或空例句。
3. 插件可插拔验证：默认设置下 `getActiveQuestions` 只返回前 4 种输入题型（纯假名词自动跳过 `kanji-to-kana`）；打开 `enableListening` 和 `enableSpelling` 后返回对应题型；答错的词会留在当前小循环重测直至答对。
4. 浏览器实测：认知卡和 6 种题型均可正常渲染作答；键盘 `1~4`、`Space`、`Enter` 可全程免鼠刷词；点「斩」后该词立即跳过并标记 `slashed: true`；断网或屏蔽外网时，三级视觉框自动秒切到 `emoji` 助记或例句高亮，不裂图不卡顿。
5. `node checks/stage2.mjs` 全部通过（自动检查第 1、2、3 条与题流小循环逻辑）。
