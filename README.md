# 日雨单词

在仓库目录运行 `python3 -m http.server 8000`，用浏览器打开 <http://localhost:8000>。

在「词书」选教材和课次，在「学习」先复习，再每组学 5 个新词。选图后看单词介绍，第二轮换题型巩固。切页或刷新后可接着上一步学。例句旁的语法标签可点开。
「语法」有助词用法、自他动词对照和动词活用沙盘，每个专题都能随手练 3 题。
「五十音」可以点读假名、查字源。学习记录保存在当前浏览器，可在设置里备份或同步。

## 词库维护

离线转换本地词表（输入支持 JSON 数组、带表头的 CSV 或 TSV）：

```sh
node scripts/build-decks.mjs --convert words.csv my-deck data/decks/my-deck.json
```

每行提供稳定的 `id` 以及 `lesson, kanji, kana, pitch, pos, meaningCn`。
例句可填 `jp, exampleKana, cn, source`，多个语法 ID 用空格隔开填入 `grammarIds`。
也可用 `examples` 填完整例句数组（表格里写 JSON）。动词可填 `transitivity` 和 `pairWordId`。
新词书按现有格式登记到 `data/manifest.json`，运行 `node scripts/build-decks.mjs` 回填词数。
`node scripts/build-decks.mjs --check` 只校验。依次运行 `node checks/stage1.mjs` 至 `node checks/stage5.mjs` 可完成全部自检。

新增词条的声调取一个东京音调，用圈号表示。声调数据来自 Uros O. 的 [Kanjium](https://github.com/mifunetoshiro/kanjium)，依 [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) 使用和分享。
