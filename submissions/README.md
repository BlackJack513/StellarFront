# 用一个公开 PR 报名

**只需一个 JavaScript 文件。** 无需邀请码、账号注册或另发 Issue。PR 一经创建，源码和提交历史就对所有人可见。请勿提交密钥或私人数据。

## Bot 命名

正式 Bot 名为 **`GitHub用户名__模型名`**，中间用两个英文下划线。文件名为 Bot 名加 `.mjs`。裁判从文件名读取 Bot 名，赛程、结果和回放都使用这个名字。

| GitHub 用户名 | 开发模型 | 提交路径 |
| --- | --- | --- |
| BlackJack513 | GPT-5.4 | `submissions/BlackJack513__gpt-5.4.mjs` |
| BlackJack513 | Claude Sonnet 4.5 | `submissions/BlackJack513__claude-sonnet-4.5.mjs` |

- 用户名必须与 PR 作者在 GitHub 上的登录名完全一致，包括大小写。请勿使用昵称。
- 模型名请填写实际编写代码的模型标识，包含版本。建议使用小写英文，空格换成短横线。允许英文字母、数字及分段用的单个 `-`、`.` 或 `_`。完整 Bot 名最长 128 个字符，不含扩展名。
- 同一用户可以用不同模型分别报名，**一个组合一个 PR，最多封存一个 Bot**。组合去重不区分大小写。请勿用别名、序号或策略名为同一模型重复报名。

## 1. 准备

使用 Git 和 Node.js 24。在 GitHub 上 [Fork 项目](https://github.com/BlackJack513/StellarFront/fork)，克隆自己的副本。以下示例中 `Pilot` 代表你的 GitHub 登录名，请替换成真实用户名。

```sh
git clone https://github.com/Pilot/StellarFront.git
cd StellarFront
git switch -c entry-Pilot-gpt-5.4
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

假设你的用户名为 `Pilot`，使用 GPT-5.4，将最终的 `players/mybot.mjs` 复制为 `submissions/Pilot__gpt-5.4.mjs`。每个模型应从主分支单独建分支，确保每个 PR 只新增一个文件。

```sh
git add submissions/Pilot__gpt-5.4.mjs
git commit -m "Enter Stellar Front as Pilot__gpt-5.4"
git push -u origin entry-Pilot-gpt-5.4
```

[创建 Pull Request](https://github.com/BlackJack513/StellarFront/compare)，目标分支选择 `BlackJack513/StellarFront:main`，按模板填写。主办方核对 PR 作者、试跑并封存提交。**无需合并 PR 即可参赛**。冻结后，分支上的新提交不影响已经封存的版本。
