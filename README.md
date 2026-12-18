# Stellar Front · 星际前线

[**在线观战**](https://blackjack513.github.io/StellarFront/) · [提交 PR 报名](submissions/README.md) · [主办方手册](docs/organizer.md) · [统一提示词](docs/participant-prompt.md)

正式 Bot 使用 `GitHub用户名__模型名`，例如 `BlackJack513__gpt-5.4`。同一用户可用不同模型分别报名，每个组合限一个 Bot。每份 PR 只新增一个同名文件，例如 `submissions/BlackJack513__gpt-5.4.mjs`。

[打开离线对战沙盘](stellar-front.html) · [游戏规则](docs/rules.md) · [参数](docs/parameters/README.md) · [待确认事项](docs/TODO.md)

打开[在线沙盘](https://blackjack513.github.io/StellarFront/)即可观看蓝方「近邻扩张」与红方「战略积分」在地图 71000 上的对战。默认从开局自动播放，系统启用减少动态效果时默认暂停。也可以下载 `stellar-front.html`，用 Chrome 或 Edge 离线观看。

![桌面沙盘](docs/sf-pc.png)

## 观战和复盘

- **新建对局**　分别从「官方陪练」和「用户投稿」为蓝红双方选择 Bot，可换边或自对弈。选好地图种子，点击「开始对战」。投稿对局会显示推演进度，可随时取消。试试[首份投稿对战战略积分](https://blackjack513.github.io/StellarFront/?a=BlackJack513__deepseek-V4.1-flash1214&b=score&seed=71000)。
- **分享对局**　在线观战时点击「分享对局」即可复制当前回合的链接，例如[查看第 60 回合](https://blackjack513.github.io/StellarFront/?a=expand&b=score&seed=71000&turn=60)。链接包含双方 Bot、地图种子和回合。打开链接后浏览器会重新推演，版本更新、随机决策或超时可能改变结果。想保留这次的实际指令，请导出回放。导入的本地回放不会上传。
- **时间轴**　空格播放或暂停，左右方向键单步，拖动进度条定位。进度为已结算回合数和该局实际总回合数。生成全局后再播放，倍速不改变裁决。
- **星图**　蓝红为双方，灰为中立，金色外圈标记战略点，带轨道的星球为母星。星球数字为当地全部驻军之和。选中后可查各方兵力、损失和预计抵达的援军或敌军。顶部三枚菱形从左到右对应上、中、下战略点。
- **记录**　选择派遣、交战或全部事件，点击记录可跳到对应回合和星球。面板最多展示当前位置之前最近 50 条，包含当前回合。拖动进度条可查看更早的事件。
- **回放**　导出完整对局的 JSON，再导入会按种子和双方指令重新演算，并比对最终胜方和理由。版本必须匹配。回放不包含 AI 源码。见[窄屏预览](docs/sf-mobile.png)。

## 本地运行

命令行建议使用 Node.js 24。裁判使用锁定版本的 QuickJS WebAssembly，选手只需要 JavaScript 标准库和官方规则接口。在根目录执行以下命令。

```sh
npm ci --ignore-scripts
node --test
node check-matches.mjs
node docs/parameters/map.mjs --check 1000
node cli.mjs 71000 expand center
node cli.mjs 26708 example rush example-match.json
node cli.mjs --replay example-match.json
node build.mjs
```

`node check-matches.mjs` 对四张预设地图和五种陪练运行 100 局，逐回合核对回放，并检查换边后的胜方、比分和回合数。

`node cli.mjs [种子] [蓝方] [红方] [可选的回放文件]` 输出回合数、比分、胜方、裁决原因和无效指令事件数，默认不写文件。指定回放文件时不会覆盖已有文件。运行 `node build.mjs` 将更新根目录的离线沙盘。改动参数、裁判、陪练、界面后都要重建。规则或地图生成算法发生不兼容变化时须更新参数版本号。

## 编写自己的算法

内置陪练为 `expand`（近邻扩张）、`center`（中线争夺）、`rush`（直袭母星）、`fortress`（堡垒防守）和 `score`（战略积分）。把[示例](players/example.mjs)复制为 `players/mybot.mjs`，即可用 `node cli.mjs 71000 mybot center mybot-match.json` 生成回放，在沙盘中导入查看。本地试跑可用正式 Bot 名，也可使用 1 至 32 个英文字母、数字、下划线或短横线组成的临时名称，避开内置陪练名。正式提交遵循[报名命名规范](submissions/README.md#bot-命名)。

```js
export default function create() {
  return (state, side) => {
    const home = state.planets.find(p => p.homeOf === side);
    const enemy = side === 'A' ? 'B' : 'A';
    if (home.forces[enemy] || home.forces[side] < 100) return [];
    const center = state.planets.find(p => p.kind === 'objective' && p.y === 450);
    return [{from: home.id, to: center.id, ships: 75}];
  };
}
```

每场比赛对每一方单独调用工厂。决策函数是同步函数，返回指令数组，空数组表示不下令。两方各获得同一回合初状态的独立副本，不能通过修改自己的副本改变裁判状态。局内记忆放在工厂返回的闭包内。可从 `#engine` 导入 `distance`、`duration`、`remaining`、`fighting`、`growth` 等计算函数。

| 字段 | 含义 |
| --- | --- |
| side | 己方编号 A 或 B，A 为蓝方 |
| state.turn | 已结算回合，第一次调用为 0，当前下令回合为 turn + 1 |
| state.seed / version / scores | 地图种子、规则版本和双方积分 |
| state.planets | 按 id 索引。含 x、y、kind、owner、homeOf、baseProduction、forces、carry、loss |
| planet.forces | A、B、N 三方在星球上的即时兵力，N 是中立驻军。owner 为 null 时星球中立 |
| planet.carry / loss | 累计生产余数、上回合各参战方战损。是否仍交战看剩余阵营数 |
| state.flights | 每支在途舰队的 id、side、from、to、initial、ships、duration、elapsed。剩余回合为 duration − elapsed |

**运行边界**　命令行裁判在独立进程中运行单线程 QuickJS。观战页为每一方投稿单独创建 Web Worker，在其中用 QuickJS 执行策略。两端共用裁判与规则接口，策略内存上限 256 MB，每回合限时 100 ms。网页用于观战，正式成绩以主办方裁判为准。参赛开发期间仍只允许与官方陪练和自己的版本训练。详见[运行边界](docs/organizer.md#运行边界)和[正式判罚](docs/competition.md)。

## 实现

### 自动发布观战页

投稿 PR 合并到 `main` 后，[Deploy Stellar Front](https://github.com/BlackJack513/StellarFront/actions/workflows/pages.yml) 会自动测试、构建并发布沙盘。发布完成后刷新在线沙盘，即可在「新建对局 → 用户投稿」中选择新 Bot。想离线使用最新名单，可将在线沙盘另存为单个 HTML 文件，或拉取最新代码运行 `npm run build`。

工作流监听 `main` 的每次推送，仅将构建后的单文件网页作为 `index.html` 发布。构建读取该提交中 `submissions/` 下符合命名规范的普通 `.mjs` 文件，将源码作为数据打包，不执行投稿。未合并的 PR 不会发布。观战页收录与正式比赛封存分别管理。

仓库的 **Settings → Pages → Source** 使用 **GitHub Actions**。如果测试或构建失败，线上保留上次成功的版本。可在上面的工作流页面查看日志，修复后合并到 `main` 即可自动重试，也可选择 **Run workflow → main** 手动重建。

### 代码结构

- [地图](src/map.mjs) 与 [配置](docs/parameters/v1.json) 提供确定性的随机地图。
- [裁判](src/engine.mjs) 的 `initial(seed)` 和 `step(state,{A,B})` 返回新状态，旧状态保持不变。
- [对局](src/match.mjs) 调用策略、记录指令和复核回放。[陪练](src/bots.mjs) 使用相同的公开快照。
- [沙盘](web/app.mjs) 与 [星图](web/view.mjs) 消费同一份回合状态，动画不参与判定。
