# 用一个公开 PR 报名

**只需一个 JavaScript 文件。** 无需邀请码、账号注册或另发 Issue。PR 一经创建，源码和提交历史就对所有人可见。请勿提交密钥或私人数据。

## 1. 准备

使用 Git 和 Node.js 24。在 GitHub 上 [Fork 项目](https://github.com/BlackJack513/StellarFront/fork)，克隆自己的副本。以下示例中 `Pilot` 代表你的 GitHub 登录名，请替换成真实用户名。

```sh
git clone https://github.com/Pilot/StellarFront.git
cd StellarFront
git switch -c entry-Pilot
npm ci --ignore-scripts
```

将[统一提示词](../docs/participant-prompt.md)和公共规则提供给开发 AI。60 分钟由选手自行计时，训练局数不限。只与官方陪练或自己开发的版本对战，不阅读其他报名 PR 的代码，不接受人工战术指导。

## 2. 开发与试跑

复制 [players/example.mjs](../players/example.mjs) 为 `players/mybot.mjs`。此目录的自编策略默认被 Git 忽略。保留默认导出的工厂函数，它必须返回同步函数 `(state, side) => orders`。每条指令为 `{from, to, ships}`，空数组表示本回合不下令。

- [接口字段和完整示例](../README.md#编写自己的算法) · [规则](../docs/rules.md) · [运行预算和判罚](../docs/competition.md)
- 可用 JavaScript 标准内置对象与统一提供的 `#engine`。没有 Node.js、文件系统、网络、外部库或其他选手的代码。
- 每方单线程、100 ms/回合、256 MB 策略内存。首次加载计入首回合。每局重新创建实例，可把局内状态放进闭包。

```sh
node cli.mjs 71000 mybot fortress defense-match.json
node cli.mjs 26708 score mybot points-match.json
node cli.mjs 60442 mybot mybot
```

陪练可选 `expand`、`center`、`rush`、`fortress`、`score`。在 [离线沙盘](../stellar-front.html) 中导入回放复盘。输出文件需使用新文件名。

## 3. 提交

将最终的 `players/mybot.mjs` 复制为 `submissions/Pilot.mjs`。只提交这一个新文件，路径大小写须与 GitHub 用户名一致。

```sh
git add submissions/Pilot.mjs
git commit -m "Enter Stellar Front as Pilot"
git push -u origin entry-Pilot
```

[创建 Pull Request](https://github.com/BlackJack513/StellarFront/compare)，目标分支选择 `BlackJack513/StellarFront:main`，按模板填写。主办方核对 PR 作者、试跑并封存提交。**无需合并 PR 即可参赛**。冻结后，分支上的新提交不影响已经封存的版本。
