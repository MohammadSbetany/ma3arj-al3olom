# معارج العلوم (Ma3arj Al-3olom)

An Arabic, right-to-left web app for studying the Islamic sciences step by step. A learner picks a science, follows its stages in order, opens the books and lessons of each step, and keeps their progress.

The order, the choice of books and the author's notes come from the book «معارج العلوم من الأمية إلى الإمامة» by محمد بن محمد الأسطل (first edition, 2020).

**Status:** version 0.1, built and tested on one computer, not online yet. `STATUS.md` lists what is left before the public launch.

## What is in it

- 75 sciences in 8 fields, 195 stages, 1,331 books and series, and 5,695 lessons. 46 titles have no link yet and are shown as titles only.
- The author's own text for every stage, numbered steps, and choices where the book gives alternatives.
- YouTube lessons play inside the app, except a few whose owners do not allow it. Books and sound lessons open from their own sites, and the app keeps no copy of them.
- Search in sciences, books and lessons, with or without diacritics.
- Works as a guest. Logging in with Google keeps the progress on every device.
- A «الإبلاغ عن خطأ» button on books and lessons. The owner alone sees the reports, in a bar under the header.
- Works on phones and computers, in light and dark.

## Run it on your computer

You need [Node.js 22](https://nodejs.org) or newer. No accounts are needed.

```sh
npm install -g pnpm
pnpm install
pnpm dev
```

Open http://localhost:3000. The first page takes a few seconds while the local database is built.

- **After any change to the content, or after pulling new changes:** stop `pnpm dev` with Ctrl+C and start it again. The local database updates itself only when the app starts.
- **Google login and the reports bar:** copy `.env.example` to `.env.local`, then add the Google keys (`SETUP.md`, section 2) and your Google address in `ADMIN_EMAILS`. Never commit `.env.local`.
- **Start the local database from zero:** `pnpm db:reset`. This also deletes the accounts and progress saved on this computer.

## Change the content

Each science is one file in `content/sciences/`. The lesson lists are in `content/youtube.json`. You need [uv](https://docs.astral.sh/uv/).

```sh
cd pipeline
uv run pipeline validate   # finds mistakes
uv run pipeline seed       # writes supabase/seed.sql
```

Commit `supabase/seed.sql` together with the content; the checks on GitHub fail when they differ.

## Check it

| Command | What it checks |
|---|---|
| `pnpm typecheck` and `pnpm lint` | Types and code style |
| `pnpm test` | The app's functions, pages and database rules |
| `pnpm build && pnpm e2e` | The whole app in a real browser. Run `pnpm exec playwright install chromium` once before |
| `cd pipeline && uv run pytest` | The content and its tools |

GitHub runs all of them on every pull request and on `main`.

## How it is built

Next.js and React, Tailwind CSS, and Postgres. On your computer a small Postgres runs inside the app; online it uses Supabase for the database and login, and Vercel for hosting. The content tools are in Python.

| Folder | |
|---|---|
| `app/`, `components/` | Pages and what they are made of |
| `lib/` | Data, login, progress and search |
| `messages/ar.json` | Every text of the interface |
| `content/` | The curriculum: sciences, stages, books and lessons |
| `pipeline/` | Tools that check the content and prepare it for the database |
| `supabase/` | Database migrations and the prepared content |
| `tests/` | Tests of the app |

## Other files

| File | |
|---|---|
| `SETUP.md` | Putting it online, step by step, and the keys each part needs |
| `STATUS.md` | What is finished, what was tested, what waits for the owner |
| `content/REVIEW.md` | Titles without a link, and notes about links and lessons |
| `content/missing-links.xlsx` | The titles without a link, as a table to fill in |
| `content/lists.xlsx` | Every book, series and lesson with its links. A snapshot: it does not update by itself |
| `content/madhhab_review.csv` | Entries tagged as Shafi'i-school content |
| `BUILD_GUIDE.md`, `CLAUDE.md` | The specification, and the rules for Claude Code |

The passages in `content/sciences` are copied from the source book, and their rights belong to its author.
