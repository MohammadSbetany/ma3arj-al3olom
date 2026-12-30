# Ma3arj Al-3olom
Arabic RTL learning app: sciences → stages → videos and books.
Full spec: BUILD_GUIDE.md. Read the relevant section before starting a task.

## Never
- Invent or recall titles, names, links, Quran, hadith or classical text. Missing data goes to content/REVIEW.md.
- Publish anything with open review lines, or serve text whose rights are link_only or unknown.
- Download audio or video from YouTube, cover its player, or play it in the background.
- Edit an applied migration. Add a new one.
- Bring back the study assistant (removed by the owner, migration 0006), or mention it in the app.
- Write a ruling or a fatwa anywhere in the app.
- Show content of a school whose madhhabs.enabled is false.

## Always
- Logical CSS properties, strings in messages/ar.json, tested at 360px.
- Arabic normalisation through SQL ar_norm() only.
- Service-role key on the server only.
- Work one phase at a time; run its acceptance checks and report real output.

## How it is put together
- One SQL path for both databases: `withActor()` in lib/db sets the Postgres role, so row policies apply everywhere. `asVisitor` for anything public, `asService` only for server work.
- Local mode (no env vars): PGlite in .data/db runs the same migrations and supabase/seed.sql. Cloud mode: Supabase + DATABASE_URL.
- content/*.yaml and content/youtube.json are the source of truth. `pipeline seed` turns them into supabase/seed.sql. Commit both.
- The Shafi'i school is enabled (migration 0005). Which schools show is kept in two places: madhhabs.enabled and SHOWN in pipeline/pipeline/curriculum.py. Change both.
- content/REVIEW.md, content/missing-links.xlsx and content/madhhab_review.csv are the owner's review files. They are git-ignored (owner's decision, 2026-12-28) and exist only on the owner's computer: never commit them, and nothing on GitHub may read them.
- A book opens as PDF or Word, never ZIP or RAR (asked for by the owner on 2026-12-30). The 41 that were archives are single files in the owner's Google Drive, linked as drive.google.com/file/d/ID/view; content/zip-books.xlsx (git-ignored too) is the old list of them. Files that hold only a cover are left out.
- The logo is drawn once in public/icon.svg and repeated in `Logo` (components/stairs.tsx); app/favicon.ico, app/icon.png, app/apple-icon.png and public/icon-*.png are pictures of it. Change them together. Keep the SVG out of app/: Next would then offer it as the tab icon, and Safari before version 26 shows no icon for that.
- content/lists.xlsx is a snapshot of the content for the owner. Nothing reads it, and it does not update by itself.
- Exception to the review-line rule, by the owner's decision (2026-12-27): an entry whose only open point is a missing link is published and shown as a title, and listed in content/REVIEW.md. Never leave out something the book mentions.
- author_note holds the author's words for each stage, science and field, copied from the PDF (book pages 446-583). Never edit it to match the items.
- On a science's page a completion mark or an outside link never stands beside a title: both are on the title's own page. Only a title without a link is marked there, because it has no page. Asked for by the owner twice.
- One group in the YAML is one numbered step, in book order. Things done بالتوازي share a group. Optional and reference items go in their own group and get no number; `pipeline validate` rejects a mixed group.
- /kitab is the page about the book itself (link in the header). The PDF is the first edition, the one the content comes from, in the owner's Google Drive (the id is in the page); never put it in the repository.
- A `note` on a group is the owner's own remark on the step (such as «one is enough»), shown above its items.
- A series that YouTube lists backwards or mixed gets `lesson_order` in its YAML entry: `number` (by the first number in each title), `bracket` (by the number in square brackets) or a list of video ids to put first. A video in a playlist that is no lesson of the series goes in `lesson_skip`.
- A lesson series that is not on YouTube keeps its sound files (labels «الدرس N») or its page in `links`, and opens on /learn/book/[slug] like a book. Sound files play from their own site; never copy them.
- A book link must end in a file (pdf, doc), be a file in Google Drive, or have its slug in pipeline/tests/books_without_file.txt; a pipeline test checks this. List it in content/REVIEW.md under «كتب بلا ملف مباشر» too, for the owner. Check every new link against the title page and the author before adding it.
- Browser tests use port 3210; set E2E_PORT to run several sets at once.
- Login is Google only; browsing works as a guest. There are no dashboard, notes, past-conversations, admin, export, sources or terms pages. Do not bring them back unless the owner asks. /privacy came back at the owner's request on 2026-12-28 (Google needs it, link in the footer; no email on it, people write through its report button): when what is stored about a learner changes, change its text too.
- Online, Google returns to this site itself when GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are set (its page then names the site, not supabase.co), and signInWithIdToken makes the Supabase session. Without them the login goes through Supabase.
- Visits are counted with Umami on the real site only (components/visits.tsx; asked for by the owner on 2026-12-28): no names, no search words, not the owner. The privacy page describes exactly this.
- A new report is also mailed to the first ADMIN_EMAILS address when RESEND_API_KEY is set (lib/mail.ts, at most 20 a day). A failed mail never fails the report.
- The owner (Google address in ADMIN_EMAILS) sees a bar of learners' open reports under the header (components/reports-bar.tsx); «تم» closes one, and it says so when there are none. Asked for by the owner on 2026-12-28. Read reports only through openReports() in lib/reports.ts, which checks isAdmin().
- Imports never override what the owner set in the database (rights, hidden entries).
- Published content is read as a guest and kept in memory for a minute (lib/cache.ts, CONTENT_CACHE_SECONDS; 0 in tests). Never put anything there that belongs to one learner.
- On the iPhone's home screen (and only there: lib/client/iphone-app.ts) files cannot be downloaded, so a book's file goes through components/file-link.tsx, which opens it in Safari. Laptop, Android and normal Safari must keep the plain link. Decided by the owner on 2026-12-28.
- Import Link from components/link, never from next/link: it does not load pages ahead, which would multiply the requests.
- The author's texts on a science's page (introductions and stage) are open and close when pressed; those on the home page start closed (components/author-text.tsx). Decided by the owner on 2026-12-27.
- Migration 0001 still creates the vector extension on the way to 0006, so @electric-sql/pglite-pgvector must stay.
- What is done and what waits for the owner: STATUS.md.

## Commands
pnpm dev | pnpm typecheck | pnpm lint | pnpm test | pnpm test:coverage | pnpm build && pnpm e2e | pnpm db:reset | pnpm links
cd pipeline && uv run pipeline validate|seed|import|youtube|faqieh|asr|books|chunk
