# Spending tracker

[English](../README.md) · 简体中文 · [Español](README.es.md) · [Português (Brasil)](README.pt-BR.md) · [Deutsch](README.de.md) · [Français](README.fr.md) · [Italiano](README.it.md) · [日本語](README.ja.md) · [Русский](README.ru.md) · [हिन्दी](README.hi.md)

本文由 AI 翻译；如有出入，以英文版 README 为准。

记录你的支出。它运行在你自己的电脑上，数据也留在那里。

![使用演示数据的总览页面：围绕一间小屋图片的分类支出、目标和即将到期的账单](screenshot.webp)

由 The Idea Engine 构建。技术栈：Next.js 16、React 19、Prisma 7、PostgreSQL 16、Tailwind 4、Recharts，以及一个读取对账单的小型 Python 服务。

## 功能

- 交易、分类、每月预算、周期账单，以及将消费归入分类的规则
- 导入银行和信用卡对账单（CSV 或 PDF）。Revolut、Wise、American Express 和 Trading 212 的对账单按名称识别读取。其他 CSV 通过列映射读取
- 多种货币（使用欧洲中央银行汇率）、各账户余额、净资产
- 由你选择一种主货币（首次启动时或在“设置”中）：总额、图表和报表都以它显示
- 十种语言：English、简体中文、Español、Português (Brasil)、Deutsch、Français、Italiano、日本語、Русский、हिन्दी。应用以浏览器的语言启动；可在首次启动时或在“设置”中更改
- 带有个人视图和企业视图的总览、趋势、目标，以及异常支出检查
- 可在“设置”中开启的可选页面：企业、缺少的收据、出差、假期、汽车、养老金、搬家、房产出售
- 用你自己电脑上的视觉模型（Ollama）读取收据照片

代码、测试和演示中的一切内容都是虚构的。

## 导入检查

如果对账单印有总额或逐笔余额，读取结果必须与之分毫不差，否则不会导入。应用会显示对账单印的数字、它读到的数字以及差额。没有“仍然导入”选项。没有任何可核对内容的文件（例如普通 CSV）可以导入，应用会说明它没有可核对的总额。

## 哪些数据会离开你的电脑

默认只有一件事：应用从欧洲中央银行下载欧元汇率。

收据照片由你自己电脑上 Ollama 中的模型读取。有一个可选设置会改变这一点：在 `.env` 中设置 `RECEIPT_ENGINE=openrouter` 和你自己的 `OPENROUTER_API_KEY` 后，每张收据图片都会发送到第三方服务 openrouter.ai 并在那里读取。除非你设置，否则它是关闭的。对账单永远不会发送到任何地方。

对账单读取器运行在一个可以访问你电脑上服务（用于 Ollama）的容器中。它没有发布端口。它读取的是他人生成的文件，因此它唯一能读到的密钥是自己的访问令牌，读不到数据库密码或登录密钥。应用本身也读不到数据库管理员密码。

## 要求

- [Docker](https://docs.docker.com/get-docker/)，带 Compose v2
- 三个容器约需 2.5 GB 可用内存（数据库 0.5 GB、应用 1 GB、解析器 1 GB）
- 仅读取收据照片时需要：带视觉模型的 Ollama，例如 `qwen2.5vl:7b`。在 Linux 上，Ollama 需要监听 Docker 网桥的地址（例如 `OLLAMA_HOST=172.17.0.1`），因为容器无法访问默认的 127.0.0.1

## 运行

请先启动 Docker。打开终端并运行（没有 Git：在 GitHub 页面选择 **Code**，再选 **Download ZIP**，解压后在该文件夹中只运行最后一行）：

```bash
git clone https://github.com/theideaengine/spendtrack.git
cd spendtrack
docker compose up -d
```

打开 <http://localhost:3170>。首次启动会构建应用，需要几分钟；之后启动只需几秒。
无需填写任何内容：密码和密钥会自动为你生成，并保存在你的电脑上。

第一个页面提供两种方式：

- **用演示数据体验一下**：一整年的虚构支出，每个页面都有内容。
- **用我自己的数据开始**：创建登录账号，从空账本开始。这样做时演示数据会被删除。

在第一个登录账号创建之前，任何在这台电脑上打开该页面的人都可以完成设置。之后，设置页面会引导你去登录。

| | |
|---|---|
| 停止 | `docker compose down`（数据保留） |
| 更新 | `git pull`，然后 `docker compose up -d --build` |
| 备份 | 见下文 |
| 换一个端口 | 在 `docker-compose.yml` 旁名为 `.env` 的文件中写入 `PORT=8080`，然后执行 `docker compose up -d`。在 Git Bash、macOS 和 Linux 中，`PORT=8080 docker compose up -d` 也可以 |
| 删除全部 | `docker compose down -v` |

### 备份与恢复

这些命令在 PowerShell、命令提示符、Git Bash、macOS 和 Linux 中用法相同。文件先写在数据库容器内部，再复制出来，因此任何 shell 都无法改变其编码；数据库命令通过 `sh -c` 运行，因此 Windows 上的 Git Bash 无法改写 `/tmp` 路径。

备份到本文件夹中的 `backup.sql`（之后请复制到安全的地方）：

```bash
docker compose exec -T db sh -c "pg_dump -U postgres --clean --if-exists -f /tmp/backup.sql spendtrack"
docker compose cp db:/tmp/backup.sql backup.sql
```

恢复 `backup.sql`（这会替换应用当前保存的内容）：

```bash
docker compose stop app
docker compose cp backup.sql db:/tmp/backup.sql
docker compose exec -T db sh -c "psql -U postgres -d spendtrack -v ON_ERROR_STOP=1 -q -f /tmp/backup.sql"
docker compose up -d
```

只能从你自己的电脑访问该应用。

## 须知

- 每笔交易保留自己的货币。总额会换算为主货币；没有汇率的货币在导入时会被拒绝，绝不按 1:1 计算。汇率以欧元为基准报价，因此其他任何货币对都经由欧元换算。某一天没有存储欧洲中央银行汇率时，使用 `src/lib/currency.ts` 中的固定汇率表。
- 预算、目标、假期预算和各月净资产会记住输入或保存时使用的货币。更改主货币只换算你看到的内容，不改变任何已存数据。
- 译文由 AI 完成，未经母语者审校。日期和数字按语言格式显示；以卢比计的总额按 lakh 和 crore 分组。你输入的名称和银行文件中的名称从不翻译。默认分类以首次启动时使用的语言保存。
- 登录限制为每个邮箱地址每分钟 5 次尝试，总计每分钟 10 次。连续输错五次密码会锁定账户 15 分钟。这台电脑上的所有访问者共享 10 次的限制。
- 退出登录只结束本浏览器的会话。目前还没有修改密码的页面。忘记的密码无法重置，请把它记下来。
- 可选模块关闭后，其页面仍可通过网址访问。关闭模块只是从菜单中隐藏，不删除任何内容。
- 预算按分类设置，位于“预算”页面。
- 汇率在后台刷新。它们来自欧洲中央银行，并追溯到你最早的交易，因此每笔交易都按当天汇率换算。`npm run fx:update` 可手动完成同样的操作（`-- --full` 表示所有过去的日期）。可选的出差、汽车、搬家和房产页面则按当前汇率换算。
- 应用还提供：为交易添加附件、将一笔交易拆分到多个分类、撤销规则执行、净资产 CSV 导出，以及周期账单建议。
- 加载失败的页面会在菜单内显示错误卡片。详细信息见 `docker compose logs app`。

## 开发者须知

```bash
npm ci
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d db migrate parser
docker compose exec db cat /run/spendtrack/postgres_password; echo
docker compose exec parser cat /run/parser/parser_token; echo
cp .env.example .env   # 把这两个值和你自己的 JWT_SECRET 填进去
npx prisma generate
npm run dev            # http://localhost:3170
npm run typecheck
npm test               # vitest
npm run test:parser    # pytest，需要 scripts/parser-requirements.txt
```

## 目录结构

| 路径 | 内容 |
|---|---|
| `src/app` | 页面和 API 路由 |
| `src/lib` | 业务逻辑（尽量是纯函数，带单元测试） |
| `src/lib/messages` | 每种语言一个文件，以英文文本为键。`node scripts/i18n-keys.mjs de` 会列出缺少的内容 |
| `scripts/` | 对账单解析器（Python）、汇率更新 |
| `prisma/` | 数据库结构、迁移、种子数据 |
| `docker/` | 容器的启动脚本 |
| `tests/` | vitest 测试套件，以及使用合成样本数据的 pytest 解析器测试 |

## 数据卫生

对账单、导出文件、备份和数据库转储从不属于本仓库（见 `.gitignore`）。
请把它们放在工作区之外。
