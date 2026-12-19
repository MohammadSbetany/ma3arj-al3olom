# معارج العلوم (Ma3arj Al-3olom)

An Arabic, right-to-left web app: pick an Islamic science, follow its stages, study the lessons and books, and keep your progress. The study assistant cites every statement and never gives fatwas.

## Run it on your computer (no accounts needed)

You need [Node.js 22](https://nodejs.org) or newer.

```sh
npm install -g pnpm
pnpm install
pnpm dev
```

Open http://localhost:3000. The first page takes a few seconds while the local database is built. Press «دخول» and type any name: the first user becomes the admin and sees «الإدارة».

## Files

| | |
|---|---|
| `SETUP.md` | Putting it online, step by step, and the keys each part needs |
| `STATUS.md` | What is finished, what was tested, what waits for you |
| `content/REVIEW.md` | Doubts in the content that need your decision |
| `content/madhhab_review.csv` | Entries hidden as Shafi'i-school content, for your approval |
| `BUILD_GUIDE.md`, `CLAUDE.md` | The specification, and the rules for Claude Code |

Keep the repository **private**: `content/sciences` holds sentences copied from the source book.
