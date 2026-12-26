# معارج العلوم (Ma3arj Al-3olom)

An Arabic, right-to-left web app: pick an Islamic science, follow its stages, study the lessons and books, and keep your progress. The study assistant cites every statement and never gives fatwas.

## Run it on your computer (no accounts needed)

You need [Node.js 22](https://nodejs.org) or newer.

```sh
npm install -g pnpm
pnpm install
pnpm dev
```

Open http://localhost:3000. The first page takes a few seconds while the local database is built. You can use everything as a guest. Logging in is with Google only and needs keys first (`SETUP.md`, section 2).

After pulling new changes, stop `pnpm dev` and start it again: the local database updates itself.

## Files

| | |
|---|---|
| `SETUP.md` | Putting it online, step by step, and the keys each part needs |
| `STATUS.md` | What is finished, what was tested, what waits for you |
| `content/book-list.xlsx` | Every book, series, lesson and article in the source book, each title with its links, and what has no link. A snapshot of `content/sciences`: it does not update by itself |
| `content/REVIEW.md` | Doubts in the content that need your decision |
| `content/madhhab_review.csv` | Entries tagged as Shafi'i-school content (shown since migration 0005) |
| `BUILD_GUIDE.md`, `CLAUDE.md` | The specification, and the rules for Claude Code |

Keep the repository **private**: `content/sciences` holds sentences copied from the source book.
