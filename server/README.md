# Halfold 后端

把课堂录音（可带 PDF 课件）变成笔记，前端用 `USE_MOCK: false` 就能显示。录音可以上传，也可以在浏览器里现场录（实时逐字稿、考试提示、Catch me up）；写好笔记后可以回放。之后学生可以改笔记、补传课件、分享给同学、做整门课的复习包、搜索全部笔记。学生用邮箱验证码登录（第一次加邀请码），有免费和付费方案，用 Stripe 付款。设计和取舍见 [DESIGN.md](DESIGN.md)，接口约定见 `../reference/INTEGRATION.md` 和 `../API-CHANGES.md`。

需要 Node 22.12 以上和 `ffmpeg`（含 `ffprobe`）。贴视频链接要 `yt-dlp`（见“视频链接”），没有时链接课回 501，其他功能不受影响。

## 跑起来

```bash
cd server
npm install
cp .env.example .env      # 填 key 和 INVITE_CODES
npm start                 # http://localhost:8787
```

`npm start` 用同一个地址提供 `/api` 和构建好的前端（`../dist`），并替前端把 `USE_MOCK` 关掉、`API_BASE` 设成 `/api`、登录页换成邮箱模式。改了前端要先在仓库根目录 `npm run build`。用邮箱登录（第一次填 `.env` 里的一个邀请码），新建课程，上传一段录音或点 Record now 现场录，等笔记出现。没设 `RESEND_API_KEY` 时，登录码打印在 `npm start` 的终端里。

现场录音要用麦克风，浏览器只在 `localhost` 或 HTTPS 下给麦克风。用手机试要先配 HTTPS（比如反向代理），并设 `PUBLIC_URL`。部署到一台服务器见 [../deploy/server/README.md](../deploy/server/README.md)。

不想把 key 写进文件，也可以在启动时用环境变量给。

## 命令

| 命令 | 作用 |
|---|---|
| `npm start` / `npm run dev` | 启动；`dev` 改了代码会自动重启 |
| `npm test` | 类型检查和全部测试（转写服务和 DeepSeek 用假实现，不花钱） |
| `npm run invite -- add <code> [名字]` / `new` / `list` | 管理邀请码。一个码就是一个账号；邮箱第一次登录时用一次，绑定后用邮箱登录 |
| `npm run promo -- new <码> --hours N [--until YYYY-MM-DD] [--max N]` / `list` | 活动码：送 N 小时录音时长，新邮箱注册时填在邀请码一栏，或新账号在设置里填；`--until` 是最后一天，`--max` 是最多用几次。学生自己的推广码不用建，第一次看主页时生成 |
| `npm run plan -- list` / `show <邮箱或邀请码>` / `give <邮箱或邀请码> --hours N` / `give <邮箱或邀请码> --term-until YYYY-MM-DD` | 看每个学生的方案、余额和本周用量；送推广时长，或给学期通到某一天（测试的人，用 FPS、PayMe 转账的人），不经过 Stripe |
| `npm run costs` | 每堂课的成本，以及 INTEGRATION.md 第 10 节要的数字；补传课件和复习包的成本；同一堂课去重的合并率和每堂课的录音份数 |
| `npm run feedback` | 学生在课堂页 “What is wrong in these notes?” 里写的反馈，新的在前（`-- --all` 看全部） |
| `npm run signups` | 每天注册数，填了资料的人数，两个同意各占多少（交接文档第 8 项；`-- --days=90`、`-- --json`，见 API-CHANGES.md 第 14 节） |
| `npm run compare-stt -- --language en-yue a.m4a b.mp3` | 同一批录音跑几家转写服务对比，结果在 `compare-out/`。加 `--chunks 15` 再按现场录音的做法（每 15 秒一轮）转写一遍，和整段比 |
| `npm run move-to-r2 -- --dry-run` / `npm run move-to-r2` | 设好 R2 之后，把还在这台机器上的录音和课件搬到 R2（见下面“录音存到 R2”）。`--dry-run` 只列出要搬什么、多大 |

## 视频链接

学生贴一个公开的视频链接（YouTube、Google Drive 公开文件、Vimeo、Dropbox、公开的 Zoom 和 Panopto，或直接的 .mp4、.mp3 地址），后端在后台用 yt-dlp 下载下来，然后和上传的录音一样写笔记。要学校账号登录的回放下载不了，学生会看到原因（`lecture.error`）和改用“录网上课堂”或上传的建议。设计见 [DESIGN.md](DESIGN.md) 的“视频链接（公开链接）”。

- 安装：`brew install yt-dlp`，会一起装上 deno（YouTube 要用它）。用 `pipx install yt-dlp` 的话要另装 deno，否则 YouTube 的链接全部失败。启动时的日志里有 `links: yt-dlp <版本>`，没找到时是 `links: off`。
- **要定期更新**：视频网站改版后，旧版本的 yt-dlp 会下载失败。brew 装的用 `brew upgrade yt-dlp`，pipx 装的用 `pipx upgrade yt-dlp`（`yt-dlp -U` 只对官方的单文件版本有效）。更新后不用重启。
- 播放列表的链接只下载第一个视频。网站没有单独的音轨时，选不高于 480p 的视频（够转写，也不容易超过上传上限）。下载不用 ffmpeg：yt-dlp 会把加密的播放列表交给 ffmpeg，而 ffmpeg 不走代理、也停不下来，所以这类链接会失败。
- YouTube 常把服务器（数据中心）的 IP 当成机器人挡掉，这时学生看到“网站暂时拒绝下载”，可以稍后重试或下载后上传。这一版不带 cookies 去下载。
- yt-dlp 的所有请求都经过本进程里的一个代理（`src/links/guard.ts`），代理只连公网地址、只连 80 和 443 端口，所以学生不能借链接让服务器访问内网或本机。

| 设置 | 默认 | 作用 |
|---|---|---|
| `YTDLP` | `yt-dlp` | yt-dlp 的路径 |
| `LINK_DOWNLOAD_MINUTES` | `30` | 一次下载最多多久，超过就停下，课堂标为失败 |
| `LINK_CONCURRENCY` | `2` | 同时下载几个链接。和写笔记的 `PIPELINE_CONCURRENCY` 分开算，慢的下载不会挡住别的课 |

文件大小沿用 `MAX_UPLOAD_MB`，长度最多 5 小时。

## 对比转写服务

用真实课堂录音选转写服务：

1. 准备几段录音，最好包括粤语夹英文和普通话夹英文的课，每段 5 到 10 分钟就够。
2. 可选：在录音旁边放一份人工整理的逐字稿 `<同名>.ref.txt`，会多算一个错误率。英文按词算，中文按字算，繁简不算错。数字的写法会算错（参考稿写 three、服务写 3 就算一个错），所以参考稿里的数字请用阿拉伯数字写。
3. `npm run compare-stt -- --language en-yue 录音1.m4a 录音2.mp3`。默认跑 `deepgram:nova-3`、`soniox:stt-async-v6`、`assemblyai:universal-2`、`assemblyai:assemblyai-stt-3-7`，用 `--providers` 改（ElevenLabs 是 `elevenlabs:scribe_v3`）。每家都要在 `.env` 里有 key。
   - 也可以直接写已经处理过的课的 id（`lec-…`，在 `npm run costs` 里能看到）：用它的录音和上课语言，表里多一行 `stored`，是当时 app 做出来的逐字稿，不用再花钱转一次。
   - 加 `--notes`：每份逐字稿都用 app 现在的提示词写一份笔记（`<服务>.notes.md`，和没有课件的课一样），表里多两列：笔记要点数、考试提醒数。`stored` 那行也用现在的提示词重写一份，当时 app 给的笔记另存为 `stored.app-notes.md`（提示词可能改过，不好直接比）。
   - 加 `--chunks 15`：再按现场录音的方式每 15 秒送一轮，看每轮要等多久。
4. 看 `compare-out/summary.md` 和各家的逐字稿 `compare-out/<录音>/<服务>.txt`。然后在 `.env` 里设 `STT_PROVIDER`（以及 `ELEVENLABS_MODEL` 或 `DEEPGRAM_LANGUAGES`）。

2026-11-13 用一段 62 秒的英文夹粤语录音（macOS 语音合成，不是真实课堂）试过：

| 服务 | 错误率 | 说明 |
|---|---|---|
| ElevenLabs `scribe_v3`（粤语 + 英文） | 4.6% | 字和 v2 一样，差别全在数字写法（写成 1、3、100）；粤语写成简体，流程里会转成繁体 |
| ElevenLabs `scribe_v2`（自动识别） | 1.0% | |
| Deepgram `nova-3`，`zh-HK` | 73% | 英文几乎全部丢掉 |
| Deepgram `nova-3`，`multi` | 73% | 开头的英文之后，大部分英文和一部分粤语都丢了 |

所以粤语夹英文的课先不要用 Deepgram。普通话夹英文还没试。真实课堂有口音、噪音和更快的语速，请用真实录音再比一次。

2026-11-23 ElevenLabs 额度用完，默认改成 Deepgram，又试了一次（Deepgram 这时已换成 55 种语言的 `multi`）。错误率按字和词算；后两段没有人工稿，拿 ElevenLabs `scribe_v3` 当时的转写当参考，所以英文那段的差别大多是 ElevenLabs 保留的 uh、um：

| 录音 | Deepgram `nova-3` 设置 | 错误率 | 说明 |
|---|---|---|---|
| 35 秒粤语夹英文（macOS 语音合成，人工稿） | `zh-HK` | 52% | 英文几乎全丢，粤语写成书面语（我們、為什麼） |
| | `multi` | 34% | 三句纯英文丢了两句；粤语和夹在粤语里的英文词都对 |
| | `multi` 加 `language_hint=zh-HK,en` | 34% | 和不加一样 |
| 3 分钟普通话广告夹英文（播客） | `zh` | 70% | 英文全丢 |
| | `multi`（加不加 hint 一样） | 20% | |
| 5 分钟英文真实课堂 | `en` | 14% | |
| | `multi` | 15% | |

所以混合语言的课默认用 `multi`（`DEEPGRAM_LANGUAGES`）。粤语夹英文仍然比 ElevenLabs 差很多（会整句丢英文），ElevenLabs 有额度时可以 `STT_PROVIDER=elevenlabs` 换回去。

2026-11-23 查到的两家便宜的（价格是官网价目表，还没实测）：

| 服务 | 每小时 | 粤语 | 中英夹杂 | 现场录音 |
|---|---|---|---|---|
| Soniox `stt-async-v6` | US$0.10 | 文档只列中文 `zh`，没有单独的粤语 | 同一句里换语言也行，每个词标语言；请求里给 `language_hints` | 我们的现场录音是每 15 秒发一个文件，按文件价算；Soniox 另有 WebSocket 实时接口 US$0.12/小时 |
| AssemblyAI `universal-2` | US$0.15 | 没有，只有“中文” | 要开 `code_switching`，只能两种语言、其中一种是英文 | 同上按文件价；实时接口 `assemblyai-stt-3-7-realtime` US$0.30/小时 |
| AssemblyAI `assemblyai-stt-3-7` | US$0.21 | 有，和普通话分开列 | 自动 | |

对照：ElevenLabs `scribe_v3` US$0.20，Deepgram `nova-3` `multi` US$0.312（比 ElevenLabs 贵）。Soniox 的文件和转写用完就删（`stt/soniox.ts`）。

2026-11-24 实测 AssemblyAI。录音是 `npm run costs` 里那五堂测试课，加 `compare-out/clips/` 的四段片段。ElevenLabs 没额度了，用的是 app 当时存下的 ElevenLabs 逐字稿（`stored`）。笔记都用现在的提示词，从各家的逐字稿重写一份（`--notes`）：

| 录音 | ElevenLabs（当时） | Deepgram `nova-3` | AssemblyAI `universal-2`（US$0.15） | AssemblyAI `assemblyai-stt-3-7`（US$0.21） | 换不换 |
|---|---|---|---|---|---|
| 四堂短英文课（0:11、1:25、3:26、5:04） | 参照 | 差不多 | 差不多 | 差不多 | 两个都能换 |
| 90 分钟英文访谈，夹中文（`lec-BVH3u3HUg81s`） | 268 个中文字，人名都对 | 中文全丢；笔记里两处听错、看起来又可信的事实（Fore 语写成 Fijian，Mencius 写成 Confucius） | 中文全丢；漏 Mencius、Jared Diamond；笔记一处听错的词 | 251 个中文字，天时地利人和在；人名和 ElevenLabs 一样；笔记一处书名听错 | `stt-3-7` 换，`universal-2` 不换 |
| 英文句子里夹中文词（2:31，从上面那堂剪的） | 时势、英雄、天时地利人和都在 | 设成英文、自动都丢 | 只有设成自动、整段转的时候在；每 15 秒一轮就丢 | 设成英文、自动都有天时地利人和；时势、英雄写成拼音 | `stt-3-7` 换 |
| 粤语夹英文（0:35，macOS 合成语音，人工稿） | 11-13 另一段 62 秒：4.6% | 20.5%：丢两句英文，没有标点 | 2.5%：考试写成校试，concept 翻成了“概念” | 0%：粤语口语字、繁体、英文都对 | `stt-3-7` 换 |
| 普通话广告夹英文（3:00，没有人工稿） | - | 157 个中文字 / 301 个英文词 | 195 / 327 | 194 / 356 | 没有参考稿，只看得出 Deepgram 少了一截 |

- 现场录音每 15 秒送一轮（`--chunks 15`），每轮要等：Deepgram 0.5 到 0.9 秒（最慢 2 秒）；AssemblyAI 平均 4 到 6 秒，最慢 8.3 秒。录音页每段最多等 8 秒（`LIVE_REPLY_WAIT_MS`），超过的那段文字晚一轮（15 秒）才出来。
- 笔记：同一份 ElevenLabs 逐字稿跑两次，要点一次 59 条、一次 94 条，所以要点数主要是写笔记的模型自己在变。90 分钟那堂逐条对过：`stt-3-7` 和 ElevenLabs 差不多，`universal-2` 稍差，Deepgram 差一些。
- 每小时成本（按成本表 ElevenLabs 每小时约 HK$2.23、其中转写约 HK$1.68 换算）：ElevenLabs 约 HK$2.23；`assemblyai-stt-3-7` 约 HK$2.31；`universal-2` 约 HK$1.81；Deepgram `multi` 约 HK$3.17；Soniox 约 HK$1.39（还没测）。

所以：混合语言的课（粤英、普英、英文课里讲中文词）用 `assemblyai-stt-3-7`（`ASSEMBLYAI_MODEL` 的默认值）。它比现在的 Deepgram `multi` 便宜三分之一，质量和 ElevenLabs 差不多，但不比 ElevenLabs 便宜。`universal-2` 便宜 25%，纯英文课没问题，可英文课里的中文词会丢、粤语里的英文词会被翻成中文。比 ElevenLabs 便宜的只剩 Soniox 没测。这批测试也太少：五堂课都是英文，粤语只有一段 35 秒的合成语音，要定下来还需要一两堂真实的粤语课和普通话课。

AssemblyAI 上线前要知道的（2026-11-24 查的官网）：
- 上传的文件 48 小时内自动删除，没有删除接口；转写结果用完就删（`stt/assemblyai.ts`）。
- 免费额度同时只能处理 5 个（大约够 15 个人同时现场录音），绑卡付费后 200 个以上，超过的排队。
- 服务条款允许拿客户的音频训练模型。付费账户可以在 Data Controls 里关掉；或者用欧洲服务器 `api.eu.assemblyai.com`，那边不拿来训练。
- 默认在美国处理。隐私页写的是“按服务种类和所在地”，换服务时要对一下。

Deepgram 只给英文（`en`）加标点，`multi` 和中文都没有标点，整段只有一个段落。所以请求里加 `utterances=true&utt_split=0.6`（按音频里的停顿切，平均 3 到 4 秒一段），回复没有标点时把每段的最后一个词当作句末（`Word.endsSentence`），逐字稿照样按句分行，现场录音的“未说完的句子留到下一轮”也照样按句。

## 现场录音的设置

都在 `.env` 里，都有默认值（见 `.env.example`）：

| 设置 | 默认 | 作用 |
|---|---|---|
| `LIVE_RECORDING` | `on` | `off` 时不能开始现场录音（回 501，请学生上传） |
| `LIVE_TRANSCRIPT` | `on` | 录音时实时转写：录音页的逐字稿、考试提示、Catch me up。`off` 省掉这部分转写费，笔记不受影响 |
| `CATCHUP_MODEL` | `deepseek-flash` | Catch me up 用的模型，不开思考 |
| `PUBLIC_URL` | 空 | 前端和 API 不在同一个地址时，回放链接用这个地址开头 |

录音时长和录音保留多久按学生的方案定，在 `plans.json` 里（见下面“方案和付款”）。现场录到时长快用完和用完时录音页会提醒，录音照样继续，结束后整堂写笔记。

现场录音只转写一次（2026-11-19 起）：笔记直接用录音时实时转写的逐字稿，结束后只补转实时没转到的部分（最后几秒、服务商长时间出错时跳过的那段），所以转写费约是上传录音的 1.13 倍（每轮会把上一轮最后 2 秒再送一次）。之前是结束后再整段转写一次，约 2.12 倍，见 DESIGN.md“现场录只转写一次”。`npm run costs` 会列出实测的倍数和 Catch me up 每次的成本。

## 录音存到 R2

服务器硬盘只够十来个用户的录音，所以录音可以存到 Cloudflare R2。四个设置都填上就开，都空着就和以前一样全在本机（开发和测试都是这样）：

| 设置 | 说明 |
|---|---|
| `R2_ACCOUNT_ID` | Cloudflare 的账户 ID |
| `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY` | R2 的 API 令牌（Object Read & Write，只给这个 bucket） |
| `R2_BUCKET` | bucket 名，比如 `halfold-recordings` |
| `R2_ENDPOINT` | 一般不用填。bucket 建在欧盟辖区时填 `https://<账户 ID>.eu.r2.cloudflarestorage.com` |

只填了一部分时启动会报错，说缺哪个。启动那行会写 `recordings: R2 bucket ...` 或 `recordings: this disk`。启动时还会试一次能不能用这些设置连上 bucket，不行的话日志里有一行 `R2 does not work with the R2_* settings (...)`，括号里是原因；这时录音照常留在本机。

怎么用：

- 所有文件还是先写在本机：上传的原始文件、现场录音的分段、转码出来的 `audio.m4a`，转写和写笔记都读本机的文件（ffmpeg 要文件）。
- 笔记写好的那一刻，`audio.m4a` 和 `slides.pdf` 传到 R2 的 `kept/<课堂 id>/`。传完先从 R2 读回大小和 MD5（ETag）对一遍，对上了才记进数据库（`remote_files`）、删掉本机的。传失败的留在本机照常播放，启动时和之后每六小时再试。原始文件和分段照旧在本机删。转写服务的原始返回留在本机。
- 失败和没写完笔记的课，文件都在本机，重试照旧。课后补传的课件放进笔记之后也传上去。
- 回放链接 `detail.audio.url` 不变，还是 `/api/lectures/:id/audio?exp=…&sig=…`。录音在 R2 时，这个地址回 302，跳到 R2 的预签名地址，有效到原链接过期为止（`AUDIO_LINK_HOURS`）。拖动进度（Range）由 R2 直接回 206，录音不经过服务器。为什么这样做见 DESIGN.md“录音存在 R2”。
- 删课、删课程、录音过了保留期，R2 上的也删。R2 一时删不了的记在数据库（`remote_deletes`），每六小时再删，删课本身不受影响。
- 没设 R2 但数据库里有存在 R2 的录音时，启动会提醒：这些录音放不了，也删不了，要把设置填回去。

已经在本机的录音，设好 R2 后搬一次（服务器上是 `halfold move-to-r2`）：

```bash
npm run move-to-r2 -- --dry-run
npm run move-to-r2
```

每个文件都是传完、从 R2 读回对上了才删本机的；对不上的留在本机，最后会列出来，退出码是 1。可以重复跑，已经搬过的跳过；服务器开着也可以跑。不搬的话，服务器的六小时检查也会一堂一堂慢慢搬。

R2 和每天的备份（`deploy/server/backup.sh`）可以用同一个 bucket：备份只动 `db/` 和 `lectures/`，录音在 `kept/`。备份是把本机的 `lectures/` 镜像过去，所以搬到 R2 的录音会从备份的 `lectures/` 里消失，录音只有 `kept/` 这一份（R2 本身多副本存放）。

## 分享的设置

学生点 Share 得到的链接是前端的 `#/s/<随机 id>`，地址按顺序取：`WEB_URL`；没设就用学生当时打开的页面的地址；再没有就用 `PUBLIC_URL`。前端放在某个路径下（如 `https://uni.example.com/sidenote/`）时要设 `WEB_URL`。

`EXAMPLE_SHARE_ID`：公开页面（首页、登录页）上 “Example notes” 打开的分享课堂，填分享链接最后那串 id。不设（或留空）就用服务器自带的示例笔记（ECON 1001 第 9 周，数据在 `src/api/sample.ts`，`server/src/example.ts` 读出），数据库里不用有这堂课；设成 `off` 就不显示这个入口。设成 `econ-w9` 和不设一样。

分享页不带录音（INTEGRATION.md 4.3），也不带学习进度。

## 登录

`SIGN_IN=email`（默认）：学生填邮箱，收到 6 位数的码（10 分钟有效），用码登录。邮箱第一次登录还要填一个邀请码，邮箱从此绑到这个码的账号上；以前只用邀请码的学生填原来的码，课都还在。一个码只能绑一个邮箱，新学生发新码（`npm run invite -- new`）。

| 设置 | 默认 | 作用 |
|---|---|---|
| `RESEND_API_KEY` | 空 | [Resend](https://resend.com) 的 key，用来发登录码。空着时码打印在服务器终端里，只适合自己电脑上试 |
| `MAIL_FROM` | `Halfold <onboarding@resend.dev>` | 发件人。要用你在 Resend 验证过的域名；Resend 的测试发件人只能发到你自己注册 Resend 的邮箱 |
| `EMAIL_DOMAINS` | 空 | 只让这些后缀的邮箱登录，如 `connect.hku.hk,link.cuhk.edu.hk`（子域名也算）。空 = 任何邮箱 |
| `SESSION_DAYS` | 90 | 多少天不用就要重新登录 |
| `SIGN_IN` | `email` | `invite` = 回到只用邀请码登录 |

## 方案和付款

2026-11-29 起按录音时长收费，规则全文见 [`docs/superpowers/specs/2026-11-29-billing-design.md`](../docs/superpowers/specs/2026-11-29-billing-design.md)。数字都在 [`plans.json`](plans.json)，改了重启生效：

| | 免费 | 按小时付（`payg`） | 学期通（`term`） |
|---|---|---|---|
| 录音时长 | 每周 1.5 小时（`free.weeklyHours`），香港时间周一 0 点补满 | 先用免费时长，超出的每小时 HK$4（`payg.ratePerHour`）从预付的余额扣，每个月最多 HK$118（`payg.monthlyCap`） | HK$398（`term.price`）一次付清，所有课都不用免费时长、不扣余额 |
| 每周上限 | 没有（免费时长就是上限） | 15 小时（`paid.weeklyHours`） | 15 小时 |
| 录音保留 | 30 天（`free.audioDays`） | 充值付过一次以后一直保留（只打开没充过：30 天） | 有效期间一直保留 |

- 一堂课录到一半时长用完，照样录完、写笔记；超出的从下周的免费时长扣（欠下周）。推广时长（`promo`、`referral`）在每周免费时长之后用，不过期。
- 复习包、提问、Catch me up、存同学分享的笔记、只有课件的学习包都不算时长，也没有次数限制。写笔记失败的课不算；删课不退。
- 学期通用到 `term.ends` 里第一个离今天至少 `term.minDays`（28）天的日期。`term.ends` 要按学校的校历填（升序）；一个都不够远时启动会警告，学期通卖不了。
- 旧格式（有 `plans` 数组、`passes`）启动时报错。数据库里旧的 `passes` 表只读一样：旧通行证结束（或会结束）的那天，那以后录音再留 30 天；旧通行证不算付费。
- 学期通：`POST /checkout`（`planId: "term"`）开 Stripe Checkout，一次付清，不续费，付完或取消都回到设置页（`#/settings`；前端有了方案页后改成 `#/plan`，`billing.ts` 的 `PAID_RETURN`）。付完（webhook，或学生回来时服务器去问 Stripe）学期通到那天结束；Stripe 后台全额退款或争议输了就马上结束，部分退款不动。同一个学生付了两张时退掉一张，另一张还付着就照样有效；`plan -- give --term-until` 手动给的，退 Stripe 的那张不影响它。
- 按小时付：先付后用，不存卡，月底不扣钱。学生在 `POST /billing/payg` 打开，`POST /billing/topup` 充 HK$20 到 HK$2000（Stripe Checkout，付完加到余额）。Stripe 后台退款会从余额减掉退的部分；退的钱已经花掉时余额可以是负数，之后免费时长用完不能开始新课，直到再充值。
- 推广码：学生自己的码（第一次打开主页时生成）和活动码（`npm run promo`）都能在注册时填在邀请码一栏，或新账号在设置里填，送 `promo.bonusHours` 小时；学生的码让他在新用户第一堂课写好后多得 `referral.bonusHours` 小时。
- 替全班录音：一门课的分享链接被 `classReaders`（5）个登录的同学打开或存了副本，这门课的录音到学期结束不占免费时长、不扣钱，仍算每周 15 小时。
- 接口的实际行为见 [`API-CHANGES.md`](../API-CHANGES.md) 第 19 节。

```
npm run plan -- list                                   每个学生：方案、学期通到哪天、余额
npm run plan -- show <邮箱|邀请码>                       本周已录和免费剩余、本月付费、推广时长、学期通录了多久
npm run plan -- give <邮箱|邀请码> --hours 2             送 2 小时推广时长
npm run plan -- give <邮箱|邀请码> --term-until 2027-05-28   学期通到那天结束（FPS、PayMe 付款的人；早于今天的日期就是结束）
```

**接 Stripe（测试模式，不会扣真钱）**：

1. 在 [Stripe](https://dashboard.stripe.com) 注册，保持在 **Test mode**。
2. Developers → API keys，把 **Secret key**（`sk_test_` 开头）填进 `server/.env` 的 `STRIPE_SECRET_KEY`。`sk_live_` 开头的 key 会被拒绝，除非设了 `STRIPE_ALLOW_LIVE=on`（收真钱见 [`deploy/server/README.md`](../deploy/server/README.md) 的“收款”）。
3. Settings → Payment methods：打开 Alipay 和 WeChat Pay（卡片上写着可以用卡、支付宝、微信支付）。
4. Webhook，二选一：
   - 自己电脑上：装 [Stripe CLI](https://docs.stripe.com/stripe-cli)，`stripe listen --forward-to localhost:8787/api/stripe/webhook`，把它打印的 `whsec_...` 填进 `STRIPE_WEBHOOK_SECRET`；
   - 有公网地址时：Developers → Webhooks 新建 `https://<你的服务器>/api/stripe/webhook`，事件选 `checkout.session.completed`、`checkout.session.async_payment_succeeded`、`checkout.session.async_payment_failed`、`checkout.session.expired`、`charge.refunded`、`charge.dispute.closed`，把 Signing secret 填进 `STRIPE_WEBHOOK_SECRET`。

   没配 webhook 时，付款在学生回到设置页时也能生效（服务器会去问 Stripe），但退款、争议和晚到账的付款要靠 webhook。
5. 重启。测试卡号 `4242 4242 4242 4242`，任意未来日期和 CVC。退款在 Dashboard → Payments 里点，或 `stripe refunds create --payment-intent pi_...`。

没设 `STRIPE_SECRET_KEY` 时，设置页照样显示方案。

## 最后一次端到端检查

一次走完第一到四阶段的所有功能。用真实的课堂录音（最好 5 到 10 分钟以上，粤语或普通话夹英文），手机和电脑各试一部分。每项后面是要的 key（`EL` = 转写服务的 key：默认 `DEEPGRAM_API_KEY`，`STT_PROVIDER=elevenlabs` 时 `ELEVENLABS_API_KEY`；`DS` = `DEEPSEEK_API_KEY`，`RS` = `RESEND_API_KEY`，`ST` = `STRIPE_SECRET_KEY` 和 `STRIPE_WEBHOOK_SECRET`）。开始前 `npm run costs` 记一下总数，结束后再看一次。

**准备**：仓库根目录 `npm run build`；`server/` 里 `npm start`；`npm run invite -- new` 生成两个邀请码；Stripe 按上面 1 到 5 步配好。

登录（第四阶段）

- [ ] 用邮箱登录：收到登录码邮件（`RS`；没有就看终端），新邮箱要填邀请码，名字可填。
- [ ] 用以前的邀请码绑邮箱：以前的课都在。
- [ ] 错码、过期码有提示；“Send a new code”“Use another email”能用。
- [ ] 第二个学生用另一个邀请码登录，看不到第一个学生的课。

上传和笔记（第一阶段，`EL` `DS`）

- [ ] 新建课程，上传录音和 PDF 课件，进度条走完，等到笔记出现；笔记的要点放在课件各页下面。
- [ ] 上传中途点 Cancel：课堂和文件都删掉。
- [ ] 打开中文解釋，繁／简切换。
- [ ] `npm run costs` 看这堂课的成本。

现场录音（第二阶段，`EL` `DS`）

- [ ] 在手机上 Record now（要 HTTPS 或 localhost）：实时逐字稿出现、考试提示弹出、Catch me up 有三句总结。
- [ ] 结束录音后笔记写好；对一堂没录完的课点“用已保存的部分写笔记”。
- [ ] 回放：点时间戳跳到那一秒，拖动、倍速、手机锁屏控制。

用已有的课（第三阶段，`DS`）

- [ ] 改标题、换课程、改删加要点、闪卡和测验的进度刷新后还在、反馈（`npm run feedback`）。
- [ ] 给一堂没课件的课补传课件。
- [ ] 分享：没登录的浏览器能打开，没有录音；第二个学生“存到我的课”；停止分享后旧链接 404。
- [ ] 复习包：做一个，出处能跳回那一秒。
- [ ] 搜索全部笔记。
- [ ] 改课程编号、删课程（连课一起删）。

设置、方案和付款（第四阶段，`ST`）

- [ ] 设置页改名字、上课语言、中文解釋默认、繁／简，刷新后还在。
- [ ] 方案卡片：Free 和 Semester pass 两张，Free 显示 “Your plan”；Semester pass 写着到哪天（要先在 `plans.json` 的 `term.ends` 填日期）。点它在测试模式下付一次，回来后 `billing.plan` 是 `term`。
- [ ] 充值：`POST /billing/topup` 充 HK$50，付完 `billing.payg.balance` 是 50；录一堂超出免费时长的课，余额按每小时 HK$4 减少。
- [ ] 退款：在 Stripe Dashboard 对学期通全额退款，几秒后回到 Free；对充值退款，余额减少。
- [ ] 免费时长：录或传一堂课后主页的 `billing.free.leftSeconds` 少了这么多；用完后新建录音的课被拒绝（402），只有课件的学习包照样能做。（省钱的试法：先把 `plans.json` 里 `free.weeklyHours` 临时改成 0.05 再重启，试完改回。）
- [ ] 现场录到免费时长快用完：录音页提示还剩几分钟；用完时再提示一次，录音照样继续，结束后笔记是全部的。
- [ ] `npm run plan -- give <学生> --term-until <日期>`：主页 `billing.plan` 是 `term`，设置页 Semester pass 显示 “Your plan”，录的课不扣免费时长。
- [ ] `npm run plan -- list` 看到两个人的方案，`show` 看到本周用量。

最后：`npm run costs` 看这次一共花了多少。

```
src/
  index.ts         启动
  app.ts           /api 和前端网页
  routes.ts        第一、二阶段的接口，和课后补传课件
  library.ts       第三阶段的接口：改标题、课程和摘要、进度、反馈、分享、改删课程、复习包、搜索
  editing.ts       编辑笔记和闪卡：要点（改、加、删、移动、星标、解释）、主题标题、闪卡（API-CHANGES 第 17 节）
  study.ts         课上标记和课上打的字、向课堂提问、跨课复习
  login.ts         登录：邮箱验证码，或只用邀请码（SIGN_IN）
  account.ts       第四阶段的接口：设置、方案、付款；Stripe 的 webhook
  billing.ts       学生现在是哪个方案、额度、方案卡片、一次付清的 Checkout、Stripe 告诉我们的事（付款、退款、争议）
  plans.ts         读 plans.json
  pay/stripe.ts    Stripe 的请求、webhook 签名、读事件里的付款和退款
  mail.ts          发登录码（Resend）
  packs.ts         复习包：每门课一次一个，重启后接着做
  shapes.ts        回复的 zod schema，和 ../src/types.ts 绑定
  db.ts            SQLite（node:sqlite）
  files.ts         课堂文件：本地磁盘；设了 R2 时，写好笔记的课的录音和课件搬到 R2
  r2.ts            R2 的 S3 接口：上传、读回、删除、预签名链接（手写的 SigV4 签名）
  http/upload.ts   流式接收上传，中断不留文件
  media.ts         ffprobe / ffmpeg
  pipeline.ts      录音 -> 笔记的队列（现场录音先把分段拼起来）；课后补传的课件放进已有的笔记
  live/            现场录音：每轮转写 transcriber.ts、切窗口 windows.ts、考试提示 alerts.ts
  audio.ts         回放：签名链接、Range（录音在 R2 时跳过去）、保留期限；没搬成的录音再搬一次
  stt/             转写服务：elevenlabs.ts、deepgram.ts、切句 lines.ts、对比打分 compare.ts
  notes/           DeepSeek：提示词 prompt.ts、调用 deepseek.ts、整理和校验 normalize.ts、繁简 zh.ts、Catch me up catchup.ts、
                   补传课件 slides.ts、复习包 pack.ts、提问 ask.ts、改了要点后重写解释 explain.ts；
                   编辑时按 expect 和 id 找要点、要点的 id、分享时去掉的字段 edits.ts
  slides.ts        PDF 每页的文字
  links/           视频链接：yt-dlp 下载和失败原因 ytdlp.ts、只连公网地址的代理 guard.ts
scripts/           invite、plan、costs、compare-stt、feedback、move-to-r2
plans.json         方案、价格和每个方案的限制
test/              契约、上传、流程、整理、服务商请求、ffmpeg 和网页；现场录音（模拟浏览器）、真实分段、回放；
                   编辑和课程、分享、复习包、搜索、补传课件；登录、方案和付款（含退款）、设置、Stripe 和 Resend 的请求；
                   对着假的 Stripe 服务器走完付款和退款（stripe-flow.test.ts）
test/fixtures/     Chrome 录下的真实分段（webm 和 MP4），见其中的 README
```

数据在 `data/`（gitignore）：`sidenote.db`，以及 `lectures/<课堂 id>/` 下的 `audio.m4a`（转码后，用于转写、回放和下载）、`slides.pdf`、转写服务的原始返回。原始录音（上传的文件、拼好的现场录音）存成 `recording`，只用来转出 `audio.m4a`：笔记写好后就删掉（大约是 `audio.m4a` 的两倍大，视频更大）；失败的课留着，好让重试再转一次。这一改动之前的课，启动时（之后每六小时）检查一次并删掉。现场录音结束前，分段在 `chunks/` 里。设了 R2 时，写好笔记的课的 `audio.m4a` 和 `slides.pdf` 不在这里，在 R2 的 `kept/<课堂 id>/`（见“录音存到 R2”）。

## 还没做的

- 要登录才能看的视频链接（学校账号下的 Panopto、Canvas、Moodle）：服务器没有学生的登录状态。
- FPS、PayMe 付款：Stripe 不支持，要另接 Airwallex 或 PayMe for Business。现在可以收转账后用 `npm run plan -- give` 手动开通。
- Google 登录、学校单点登录。
- 方案卡片的中文：后端不知道学生的界面语言。
- 服务器端的退出登录：前端的 Sign out 只清本机；token 90 天不用自动失效。
- 首页的本周统计（`week`）：学习进度和测验分数已经存了，但“本周”“已掌握的闪卡”“平均分”怎么算还没定，不给时前端不显示这一栏。
- 分享页的录音（4.3）：默认不带，要带是产品和合规上的决定。
- 搜索逐字稿和中文解释（API-CHANGES.md 第 4 节说以后再考虑）。
- 同一堂课去重的第 2、3 步（比对文字稿、现场录音），等《同一堂课去重》的详细规则；第 1 步（同一文件、同一个 YouTube 视频）见 DESIGN.md 最后一节。
