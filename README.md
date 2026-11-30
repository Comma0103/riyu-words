# 日雨单词

电脑上先安装 Python 3。macOS 双击 `启动日雨单词.command`，Windows 双击 `启动日雨单词.bat`，默认浏览器会自动打开学习页。Linux 可在仓库目录运行 `python3 launcher.py`。

每一步都会保存在浏览器，并异步写入仓库目录的 `user_save.local.json`。关掉最后一个标签页约 3 秒后，本地服务会自动退出。下次启动会读取浏览器和磁盘中较新的存档，接着上次的题目学习。

手机浏览器可直接打开[日雨单词网页版](https://comma0103.github.io/riyu-words/)，也可添加到主屏幕。网页版使用当前浏览器保存进度，换设备时可用设置里的 JSON 备份或 Gist 同步。

在「词书」选教材和课次，在「学习」先复习，再每组学 5 个新词。选图后看单词介绍，第二轮换题型巩固。切页或刷新后可接着上一步学。例句旁的语法标签可点开。
「语法」有助词用法、自他动词对照和动词活用沙盘，每个专题都能随手练 3 题。
「五十音」可以点读假名、查字源。

## 词库维护

离线转换本地词表（输入支持 JSON 数组、带表头的 CSV 或 TSV）：

```sh
node scripts/build-decks.mjs --convert words.csv my-deck data/decks/my-deck.json
```

每行提供稳定的 `id` 以及 `lesson, kanji, kana, pitch, pos, meaningCn`。
例句可填 `jp, exampleKana, cn, source`，多个语法 ID 用空格隔开填入 `grammarIds`。
也可用 `examples` 填完整例句数组（表格里写 JSON）。动词可填 `transitivity` 和 `pairWordId`。
新词书按现有格式登记到 `data/manifest.json`，运行 `node scripts/build-decks.mjs` 回填词数。
`node scripts/build-decks.mjs --check` 校验六册教材的课次和全部词书数据。依次运行 `node checks/stage1.mjs` 至 `node checks/stage6.mjs` 可完成全部自检。

新增词条的声调取一个东京音调，用圈号表示。声调数据来自 Uros O. 的 [Kanjium](https://github.com/mifunetoshiro/kanjium)，依 [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) 使用和分享。
