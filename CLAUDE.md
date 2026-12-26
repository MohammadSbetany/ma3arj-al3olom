# Ma3arj Al-3olom
Arabic RTL learning app: sciences → stages → videos and books, with a cited study assistant that never gives fatwas.
Full spec: BUILD_GUIDE.md. Read the relevant section before starting a task.

## Never
- Invent or recall titles, names, links, Quran, hadith or classical text. Missing data goes to content/REVIEW.md.
- Publish anything with open review lines, or serve text whose rights are link_only or unknown.
- Download audio or video from YouTube, cover its player, or play it in the background.
- Edit an applied migration. Add a new one.
- Show an assistant answer that has not passed the checks in section 10.6.
- State a ruling in الفقه unless the open text states it for exactly the same issue, with a citation.
- Give a fatwa in any section, or use anything but the open book or lesson (and its pair) to answer in الفقه.
- Let the assistant use a site that is not enabled in trusted_sources for that topic, or answer from model memory.
- Show content of a school whose madhhabs.enabled is false.
- Rephrase or shorten text from the الدرر السنية API.

## Always
- Logical CSS properties, strings in messages/ar.json, tested at 360px.
- Arabic normalisation through SQL ar_norm() only.
- AI keys and service-role key on the server only.
- Work one phase at a time; run its acceptance checks and report real output.

## How it is put together
- One SQL path for both databases: `withActor()` in lib/db sets the Postgres role, so row policies apply everywhere. `asVisitor` for anything public, `asService` only for server work.
- Local mode (no env vars): PGlite in .data/db runs the same migrations and supabase/seed.sql. Cloud mode: Supabase + DATABASE_URL.
- content/*.yaml and content/youtube.json are the source of truth. `pipeline seed` turns them into supabase/seed.sql. Commit both.
- The Shafi'i school is enabled (migration 0005). Which schools show is kept in two places: madhhabs.enabled and SHOWN in pipeline/pipeline/curriculum.py. Change both.
- content/book-list.xlsx is a snapshot of the content for the owner. Nothing reads it, and it does not update by itself.
- Login is Google only; browsing works as a guest. There are no dashboard, notes, past-conversations, admin, export, sources, privacy or terms pages. Do not bring them back unless the owner asks.
- Imports never override what the owner set in the database (rights, hidden entries).
- The assistant: lib/ai/flow.ts holds the rules and talks to a `Brain` (lib/ai/claude.ts) and a `Store` (lib/ai/store.ts). Test rules with fakes in tests/unit/assistant.test.ts.
- What is done and what waits for the owner: STATUS.md.

## Commands
pnpm dev | pnpm typecheck | pnpm lint | pnpm test | pnpm test:coverage | pnpm build && pnpm e2e | pnpm db:reset
pnpm ai:citations <host> | pnpm ai:eval [--drafts]
cd pipeline && uv run pipeline validate|seed|import|youtube|faqieh|asr|books|quran|chunk|embed|eval
