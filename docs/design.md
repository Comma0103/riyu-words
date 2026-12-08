# 整体设计（docs/design.md）

所有阶段与后续版本共用。讲清楚这个小工具长什么样、分哪几块、数据怎么存。基础阶段归档见 `docs/stages/`，后续功能版本任务单见 `docs/releases/`。

## 1. 做什么、不做什么

面向有中文母语和较好英语基础、正在重新系统打基础的日语初学者：
- **输入优先，百词斩式小组循环**：每天先清完旧词复习，再按 5 词一小组学新词。新词初见直接出「看日文 + 听发音 → 2×2 四张带图选项卡（日译中）」，无论选对选错都立即原地展开完整单词详情页；随后组内第 2 轮用其他题型交叉巩固，答错滚回组尾重测；听力和拼写做成开关（默认关）。
- **图文与语境结合**：支持展示动漫场景图（带本地缓存与整组并发预取，可切换不同番剧画面）或视觉图标场景卡，没图时退化为清爽的例句高亮卡；单词和例句都带小喇叭发音。
- **科学复习与实时存档**：按艾宾浩斯间隔（昨天、前天优先，再按 4/7/15/30 天复习，外加熟词随机抽查），设每日上限防止断签堆积，太熟的词一键「斩」；每一步答题进度实时写入存档 `session`，切页、刷新或关闭网页都不丢进度。
- **原声查词与轻语法联动**：设独立「查词」页支持跨词书检索、变形还原、课内外动漫原声点播与外部辞书直跳；刷词时例句里能顺手看助词和动词原形；独立设「微语法」页放格助词用法、自他动词对比、动词活用规则表与反查沙盘。
- **电脑双击即开、手机在线即用**：电脑端提供跨平台双击启动脚本（后台自动起本地服务并开浏览器，关掉网页自动保存现场并停掉后台服务）；同时部署在 GitHub Pages，手机添加到主屏幕即可全屏使用，支持 JSON 备份与配置一次 Token 后的 GitHub Gist 自动合并同步。

**不做**：账号密码、自建后端服务器、在线社区、AI 聊天陪练、付费词书商城、生硬复杂的炫技动效。

## 2. 用词表

一个概念只叫一个名字，代码统一用右列英文名：

| 中文 | 代码名 | 意思 |
|---|---|---|
| 词书 | `deck` | 一本词库（如《新标日》初级上册、ACG 常用词），存成一个 JSON 文件 |
| 课次 | `lesson` | 词书里的第几课（数字，如 `1` 代表第 1 课） |
| 单词 | `word` | 词库里的一条记录 |
| 例句 | `example` | 挂在单词下的日文句子、中文翻译及可选音频/配图 |
| 假名注音 | `furigana` | 汉字上方的平假名读音标注 |
| 学习记录 | `record` | 某个单词当前的记忆阶梯、下次复习日期和错题次数 |
| 记忆阶梯 | `stage` | 整数 `0`~`6`，对应新学与 `[1, 2, 4, 7, 15, 30]` 天复习间隔 |
| 斩 | `slashed` | 用户手动标为“已彻底掌握”，直接跳过常规复习，只做低频随机抽查 |
| 题型 | `question` | 一种出题插件（如看日选汉、看汉字选读音） |
| 微语法 | `grammar` | 一条独立的语法卡片（格助词、自他动词对比、动词活用规则） |
| 设置 | `settings` | 每日词量、题型开关、注音显示方式、语速、Gist 同步参数 |
| 存档数据 | `saveData` | 本地存储与导入导出同步用的唯一顶层 JSON 对象 |

## 3. 数据格式（唯一标准）

### 3.1 词书目录 `data/manifest.json`
新增词书只需往 `data/decks/` 放一个 JSON 文件，并在 `manifest.json` 数组里加一项：
```json
[
  { "id": "biaori-1", "title": "新版标准日本语·初级上", "category": "教材", "file": "data/decks/biaori-1.json", "wordCount": 40 },
  { "id": "acg-core", "title": "ACG 二次元高频词", "category": "兴趣", "file": "data/decks/acg-core.json", "wordCount": 20 }
]
```

构建词库时，`data/equivalents.json` 收录至少出现在两本书里的同词，每组按词书顺序列出原词条 ID。比较写法和读音时统一字符宽度、去除空白，サ变词可省去末尾的「する」，保留「〜本」等词的前后缀。学习和词书页只需读索引和用到的词书。

### 3.2 单词条目 `word`（在 `data/decks/*.json` 数组内）
```json
{
  "id": "biaori1_01_01",
  "deckId": "biaori-1",
  "lesson": 1,
  "kanji": "卒業式",
  "kana": "そつぎょうしき",
  "pitch": "③",
  "pos": "名",
  "transitivity": "",
  "pairWordId": "",
  "meaningCn": "毕业典礼",
  "originHint": "",
  "mnemonic": "卒业就是毕业，注意「業（ぎょう）」有长音",
  "emoji": "🎓",
  "imageUrl": "",
  "audioUrl": "",
  "examples": [
    {
      "jp": "卒業式の時間が決まりましたか。",
      "kana": "そつぎょうしきの じかんが きまりましたか。",
      "cn": "毕业典礼的时间定下来了吗？",
      "source": "标日初级",
      "grammarIds": ["particle-ga", "pair-kimaru"]
    }
  ]
}
```
注：动词的 `pos` 统一填 `"动1"`（五段）、`"动2"`（一段）、`"动3"`（サ变/カ变）；`transitivity` 填 `"auto"`（自动词）、`"trans"`（他动词）或 `""`；外来语或同形异义词在 `originHint` 写明（如 `"源自英语 television"` 或 `"注意：日语「手紙」是书信，不是卫生纸"`）。

### 3.3 本地存档 `saveData`（存在 `localStorage` 的 `"jp_study_save_v1"` 键下）
```json
{
  "version": 1,
  "updatedAt": "2026-11-30T20:00:00Z",
  "settings": {
    "currentDeckId": "biaori-1",
    "currentLesson": 0,
    "dailyNewLimit": 15,
    "dailyReviewCap": 60,
    "furiganaMode": "always",
    "speechRate": 1.0,
    "enableListening": false,
    "enableSpelling": false,
    "enableAnimeMedia": true,
    "enableSound": true,
    "gistToken": "",
    "gistId": ""
  },
  "records": {
    "biaori1_01_01": {
      "wordId": "biaori1_01_01",
      "stage": 2,
      "slashed": false,
      "lastDate": "2026-11-28",
      "nextDate": "2026-11-30",
      "wrongCount": 1,
      "lastStudyKind": "review"
    }
  },
  "studyDays": ["2026-11-28", "2026-11-29", "2026-11-30"],
  "session": null
}
```
注：`currentLesson` 为 `0` 表示按整本词书顺序学，大于 `0` 表示只学指定课次；`lastStudyKind` 为可选字段（取值 `'new' | 'review' | 'spot'`，兼容无此字段的旧记录）；`session` 为可选字段（为空或 `null` 表示当前没有未完成的半组现场，非空时保存今日待背池、当前 5 词小组队列步骤、揭晓状态与错题计数，用于切页或重开网页后无缝续接）。

各词条仍用自己的 ID 存档。跨书查询取同组最近的学习记录，同日先取已斩、再取阶梯较高的记录。换书后到期词用本册词条复习，学过的词跳过初见和加餐。同组每天只排一次；本册尚未验证的跨书熟词优先抽查，最多 10 词，常规抽查最多 5 词。抽查答错降到第 2 阶，次日复习。

查词先看日文原形和读音，再看动词、サ变词和一类形容词的变形，然后按中文完整义项、前后缀和部分匹配排序。括号内注释不单独命中；可以用完整短语查「打(电话)」。结果按同词合并，最多 20 个。优先打开当前书中命中的释义，否则打开首个命中的词条；点书名可切换，展开「本书其他释义」可看同书其他条目和例句。

五十音随身表下方可以练罗马音、拼假名、平片互认和听音。首题用单假名，练真词时才读标日初上与 JLPT N5。点按和拖拽都能填入假名，答完可看原词，答错可对照字源。

学习揭晓卡和查词卡在声调数字旁按拍显示高低，右折表示拍后下降，尾高词在末拍也标出下降。多种声调按首个数字画线。读音混有词性注记等文字、无法分拍时，只显示原声调标记。

两种卡底部共用欧路、Weblio、Jisho 辞书栏，词库外查询也可跳转。外查时去掉词缀标记，サ变动词如「経験する」用词头「経験」。点欧路会尝试复制词头，约 900 毫秒后页面仍在前台获焦才提示未检测到客户端。复制成功会明说，其他情况显示词头供手动复制。

假名拼写题与词书页本册搜索都支持平片假名互通。

五十音熟练度单独保存在当前浏览器的 `jp_kana_stats_v1`，按字形分别记 `right` 与 `wrong`。每题同一字形计一次，拼假名按槽位判分，罗马音按整题判分。答对比答错多至少 3 次算练熟，错多于对算薄弱。未练和薄弱字形更常抽到。可在字源总表底部重置这些记录。

## 4. 关键可插拔机制

1. **题型插件（`src/questions/<名字>.js`）**
   每个文件默认导出一个对象，格式固定：
   ```js
   export default {
     id: 'jp-to-cn',
     name: '看日选汉',
     defaultOn: true, // false 表示受设置开关控制（如听力、拼写）
     canAsk(word, settings) { return true; },
     render(container, { word, choices, settings, speak, onAnswer, firstMeet = false }) {
       // 在 container 里画题目；用户作答后调用 onAnswer(isCorrect)
     }
   };
   ```
   `src/questions/index.js` 只是一个数组，把启用的插件列出来。增删题型不动主流程。
   `firstMeet` 是可选布尔值，默认 `false`。学习页在新词初见时传 `true`，「看日选汉」自动读一次。巩固、错题重做和复习可点喇叭重听。

2. **配图三级自动降级（在单词卡与题卡中共用）**
   - 第 1 级：若 `word.imageUrl` 有图，或开启了 `enableAnimeMedia` 且 `src/media.js` 从 ImmersionKit 公开接口（`https://apiv2.immersionkit.com/search?q=词&category=anime&showUrlInMedia=true`）拿到了动漫截图，展示真实图片与出处小字；图片加载失败自动跳第 2 级。
   - 第 2 级：若有 `emoji` 或 `mnemonic`，展示大号图标 + 助记短句框。
   - 第 3 级：以上都没有时，展示类似「不背单词」的纯文本语境框——把当前词在例句里高亮放大。

3. **发音回退（`src/audio.js`）**
   调用 `speak(text, { audioUrl = '', rate = 1.0 } = {})`：有 `audioUrl` 先播音频文件，播放报错或无链接时直接调用浏览器原生 `speechSynthesis`（`lang = 'ja-JP'`）。
   单词朗读用原词，带波浪号的词缀和无送假名的单汉字用去掉标记的假名。系统合成时优先选自然日语音色，如 Kyoko，跳过搞怪音色。

## 5. 目录结构

不建多余层级，全部平铺清晰：

```text
AGENTS.md                # 开发与评审约定
README.md                # 启动与使用说明（阶段 1 建）
package.json             # 仅 3 行 {"private":true,"type":"module"}，零依赖，供 node 自检识别 ES Module
index.html               # 唯一网页入口
style.css                # 全站唯一样式表（日系清爽卡片风，电脑/手机自适应）
docs/
  design.md              # 本文件
  progress.md            # 基础阶段与版本进度表
  stages/                # v1.0.0 前的基础阶段任务单（1~7）
  releases/              # v1.0.0 后的功能与修复版本任务单（如 v1.1.0.md）
data/
  manifest.json          # 词书清单
  equivalents.json       # 离线生成的跨书同词 ID 列表
  kana.json              # 五十音数据
  grammar.json           # 微语法数据（阶段 4）
  anime-seeds.json       # 高频词与 ACG 词预置动漫图例/双语台词文本种子（阶段 7，不含图片二进制）
  decks/                 # 词书 JSON 文件
src/
  app.js                 # 顶栏导航、自动云同步挂载与页面切换入口
  localClient.js         # 电脑双击模式心跳、落盘与关页停服桥接（阶段 6）
  autoSync.js            # 浏览器端 Gist 自动节流拉取、防抖上传与切后台同步状态管理
  store.js               # localStorage 读写、默认设置补全、JSON 备份导入导出
  audio.js               # 小喇叭日语朗读封装（含外链音频超时自动回退系统日语朗读）
  media.js               # 动漫截图与双语台词查询（含预置种子、并发限流与本地缓存）
  furigana.js            # 纯函数：拍节声调、例句振假名对齐、方括号注音解析、目标词高亮与挖空
  visual.js              # 共用单词卡、辞书栏、配图与带振假名的例句
  gistMerge.js           # 纯函数：多端存档按词三路基线合并
  sync.js                # GitHub Gist 跨端自动/手动合并同步与每日日历提醒 (.ics) 生成
  equivalents.js         # 纯函数：同词写法与读音归一、同组词条和有效学习记录查询
  scheduler.js           # 纯函数：艾宾浩斯队列生成与答题后阶梯更新
  session.js             # 纯函数：每日待背池、5 词小组步骤推进与实时续学现场计算
  dictionary.js          # 纯函数：跨词书检索、变形还原匹配与加入今日复习/斩词更新
  kanaPractice.js        # 纯函数：假名切分、罗马音判分、真词和积木盘筛选、熟练度与抽题
  quiz.js                # 纯函数：抽干扰项、组装今日学习/复习小循环
  conjugator.js          # 纯函数：日语动词正向活用变形与任意变形反查原形（阶段 4 / 阶段 7）
  questions/             # 题型插件目录（一题一文件）
  pages/                 # 六张主页面（study.js, decks.js, dict.js, grammar.js, kana.js, settings.js）
    grammar.js           # 微语法页、动词活用表与反查结果高亮
checks/                  # 阶段与版本自检脚本（stage1.mjs ~ stage7.mjs, v1.1.0.mjs ...）
scripts/                 # 离线词库转换校验脚本（阶段 4）
```
