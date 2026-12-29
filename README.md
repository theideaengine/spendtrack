# Spending tracker

English · [简体中文](docs/README.zh-CN.md) · [Español](docs/README.es.md) · [Português (Brasil)](docs/README.pt-BR.md) · [Deutsch](docs/README.de.md) · [Français](docs/README.fr.md) · [Italiano](docs/README.it.md) · [日本語](docs/README.ja.md) · [Русский](docs/README.ru.md) · [हिन्दी](docs/README.hi.md)

[![Tests](https://github.com/theideaengine/spendtrack/actions/workflows/ci.yml/badge.svg)](https://github.com/theideaengine/spendtrack/actions/workflows/ci.yml)

Track what you spend. It runs on your own computer, and your data stays there.

![The overview page with demo data: spending by category, goals and upcoming bills around a picture of a small room](docs/screenshot.webp)

Built by The Idea Engine. Stack: Next.js 16, React 19, Prisma 7, PostgreSQL 16, Tailwind 4, Recharts, and a small Python service that reads statements.

## What it does

- Transactions, categories, monthly budgets, recurring bills, and rules that sort purchases into categories
- Import of bank and card statements (CSV or PDF). Statements from Revolut, Wise, American Express and Trading 212 are read by name. Any other CSV is read by column mapping
- Several currencies, with exchange rates from the European Central Bank, balances per account, net worth
- One main currency of your choice (at first start or in Settings): totals, charts and reports are shown in it
- Ten languages: English, 简体中文, Español, Português (Brasil), Deutsch, Français, Italiano, 日本語, Русский, हिन्दी. The app starts in the language of your browser; change it at first start or in Settings
- An overview with a private and a business view, trends, goals, and a check for unusual spending
- Optional pages you switch on in Settings: business, missing receipts, work trips, holidays, car, pension, moving house, property sale
- Reading a receipt photo with a vision model on your own computer (Ollama)

Everything in the code, the tests and the demo is made up.

## Import checks

A statement that prints totals or a running balance must match them to the cent, or it is not imported. The app shows what the statement prints, what it read, and the gap. There is no "import anyway". A file that prints nothing to check against, such as a plain CSV, can be imported, and the app says that it has no totals to check against.

## What leaves your computer

By default only one thing: the app downloads euro exchange rates from the European Central Bank. The first build is the exception: it downloads the Docker images, the packages and one font (Outfit, from Google Fonts), once.

Receipt photos are read by a model in Ollama on your own computer. One optional setting changes that. With `RECEIPT_ENGINE=openrouter` and your own `OPENROUTER_API_KEY` in `.env`, each receipt image is sent to openrouter.ai, a third-party service, and read there. It is off unless you set it. Statements are never sent anywhere.

The statement reader runs in a container that can reach services on your computer (for Ollama). It has no published port. It reads files that others made, so the only secret it can read is its own access token, not the database passwords or the sign-in key. The app itself cannot read the database administrator password either.

## Needs

- [Docker](https://docs.docker.com/get-docker/) with Compose v2
- About 2.5 GB of free memory for the three containers (database 0.5 GB, app 1 GB, parser 1 GB)
- For receipt photos only: Ollama with a vision model, for example `qwen2.5vl:7b`. On Linux, Ollama also has to listen on the address of the Docker bridge (for example `OLLAMA_HOST=172.17.0.1`), because a container cannot reach its default, 127.0.0.1

## Run

Docker has to be running. Open a terminal and run:

```bash
git clone https://github.com/theideaengine/spendtrack.git
cd spendtrack
docker compose up -d
```

No git? On the GitHub page choose **Code**, then **Download ZIP**, unpack it, open a terminal in that folder and run only the last line.

Open <http://localhost:3170>. The first start builds the app and takes a few minutes; later starts take seconds.
There is nothing to fill in: passwords and keys are made for you and stay on your computer.

The first page offers two ways:

- **Look around with demo data**: a year of made-up spending, with something on every page.
- **Start with my own numbers**: create a login and begin with empty books. The demo is deleted when you do this.

Until the first login exists, whoever opens the page on this computer can set it up. After that the setup page sends you to sign in.

| | |
|---|---|
| Stop | `docker compose down` (your data stays) |
| Update | `git pull`, then `docker compose up -d --build` |
| Back up | see below |
| Another port | put `PORT=8080` into a file named `.env` next to `docker-compose.yml`, then `docker compose up -d`. In Git Bash, macOS and Linux `PORT=8080 docker compose up -d` works too |
| Delete everything | `docker compose down -v` |

### Back up and restore

These commands work the same in PowerShell, Command Prompt, Git Bash, macOS and Linux. The file is written inside the database container and then copied out, so no shell can change its encoding, and the database commands run through `sh -c` so Git Bash on Windows cannot rewrite the `/tmp` path.

Back up into `backup.sql` in this folder (copy it somewhere safe afterwards):

```bash
docker compose exec -T db sh -c "pg_dump -U postgres --clean --if-exists -f /tmp/backup.sql spendtrack"
docker compose cp db:/tmp/backup.sql backup.sql
```

Restore `backup.sql` (this replaces what the app holds now):

```bash
docker compose stop app
docker compose cp backup.sql db:/tmp/backup.sql
docker compose exec -T db sh -c "psql -U postgres -d spendtrack -v ON_ERROR_STOP=1 -q -f /tmp/backup.sql"
docker compose up -d
```

The app is reachable from your own computer only.

## Good to know

- Every transaction keeps its own currency. Totals convert it into the main currency; a currency without a rate is refused at import and never counted 1:1. Rates are quoted against the euro, so any other pair is converted through it. Where no European Central Bank rate is stored for a day, a fixed table in `src/lib/currency.ts` is used.
- Budgets, goals, holiday budgets and net worth months remember the currency they were typed or stored in. Changing the main currency converts what you see and changes nothing stored.
- The translations were made with AI and no native speaker has checked them. Dates and numbers follow the language; totals in rupees are grouped in lakh and crore. Names you typed, and names in your bank files, are never translated. The default categories are stored in the language you had at first start.
- Sign-in is limited to 5 tries a minute for one email address and 10 a minute in all. Five wrong passwords lock the account for 15 minutes. All callers on this computer share the limit of 10.
- Signing out ends this browser's session only. There is no password change page yet. A forgotten password cannot be reset, so write it down.
- Pages of optional modules stay reachable by their address when the module is switched off. Switching a module off hides it from the menu and deletes nothing.
- Budgets are set per category, on the Budgets page.
- The exchange rates refresh in the background. They come from the European Central Bank and reach back to your oldest transaction, so each one converts at the rate of its own day. `npm run fx:update` does the same by hand (`-- --full` for all past days). The optional trip, car, moving and property pages convert at a current rate instead.
- Also in the app: files attached to a transaction, splitting one transaction across categories, undo for a rule run, a CSV export of net worth, and suggestions for recurring bills.
- A page that fails to load shows an error card inside the menu. The details are in `docker compose logs app`.

## For developers

Node 26 or newer, Python 3.12 and Docker.

```bash
npm ci
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d db migrate parser
docker compose exec db cat /run/spendtrack/postgres_password; echo
docker compose exec parser cat /run/parser/parser_token; echo
cp .env.example .env   # put the two values and a JWT_SECRET of your own in there
npx prisma generate
npm run dev            # http://localhost:3170
npm run typecheck
npm test               # vitest
npm run test:parser    # pytest, needs scripts/parser-requirements.txt
```

The type check, the lint, the app tests and the parser tests also run on GitHub at every upload (`.github/workflows/ci.yml`).

## Layout

| Path | Contents |
|---|---|
| `src/app` | pages and API routes |
| `src/lib` | domain logic (pure where possible, with unit tests) |
| `src/lib/messages` | one file per language, with the English text as the key. `node scripts/i18n-keys.mjs de` lists what is missing |
| `scripts/` | statement parsers (Python), exchange rate update |
| `prisma/` | schema, migrations, seed |
| `docker/` | start scripts of the containers |
| `tests/` | vitest suites, pytest parser tests with synthetic fixtures |

## Data hygiene

Statements, exports, backups and dumps are never part of this repository (see `.gitignore`).
Keep them outside the working tree.

## Licence

MIT, see [`LICENSE`](LICENSE). Copyright 2026 The Idea Engine.

## Help and more apps

Faults, questions and ideas: [open an issue](https://github.com/theideaengine/theideaengine/issues/new/choose). Issues are public, so leave out private data. Security problems: see [`SECURITY.md`](SECURITY.md).

More from The Idea Engine, all free and running on your own PC:

- [Pension planner](https://github.com/theideaengine/pension): German and UK state pension, and the gap to the income you want
- [Trading desk](https://github.com/theideaengine/trading): stock research, a portfolio and a trade journal
- [Picture Studio](https://github.com/theideaengine/picture-studio): pictures and video on your own graphics card, on top of ComfyUI

How the apps were built: [theideaengine.net/blog](https://theideaengine.net/blog/)
