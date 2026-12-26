# Status, 26 December 2026

Version 0.1: built and tested on one computer. **Not ready for the public yet.** The reasons are in the second half.

## Content

| | Count |
|---|---|
| Sciences | 75, in 8 fields |
| Stages and chapters | 195 |
| Different references | 1,319 |
| With a link, shown to students | 1,119 |
| Without a link | 200, not shown; students see how many are missing from a stage |
| Tagged Shafi'i, shown since 2026-12-26 | 142 references and 4 whole sciences |
| Lessons with their real titles and order | 4,565 |

Titles come from the links file made earlier from the book's PDF. Steps and alternatives come from the wording of the Word file. Lesson lists come from YouTube's own player and its oEmbed service.

The app was checked against the whole roadmap in the book (pages 446 to 583) on 26 December 2026. Seven side mentions were missing and were added, without links. `content/book-list.xlsx` lists everything with its links; `pipeline validate` prints the table for every science.

## How the app behaves now

- **Login:** Google only. The first time, it asks for a name; the device then stays logged in. Everything except the assistant works as a guest.
- **Books:** a button opens the book's file, or downloads it when the browser cannot show it. A book in several volumes has one numbered button per volume. 23 books only have a web page to open.
- **Videos:** a finished lesson can be marked unfinished again.
- **Back:** every page has a back button that returns to the page the student came from.
- **Shafi'i content:** shown to everyone.

## The guide's acceptance checks

| Phase | Result |
|---|---|
| 0 Foundation | **Passed**, with the built-in database. Migrations also pass over a real Postgres connection. Google is the only login; it was tested with a stand-in for Google and needs your keys (`SETUP.md`, section 2) for a real test |
| 1 Curriculum | **Passed**: counts table, importing twice changes nothing, a school that is switched off is unreachable by search and database (the Shafi'i one is on, by the owner's choice). Durations are missing until the YouTube key is used |
| 2 Browse | **Passed** at 360 and 1440 px. Lighthouse (mobile): accessibility 100, performance 95 or more on the pages measured |
| 3 Video and progress | **Passed** with a simulated player: skipping does not complete a lesson, resume, guest merge, unavailable videos. The real YouTube player was tested separately with the same settings and played |
| 4 Books | **Reader passed with placeholder text. No book text is loaded.** No book has a documented right to be hosted, so every book opens at its source |
| 5 Text and search | **Code only.** Import, splitting and word search were tested with placeholder text. Faqieh, embeddings and OCR have not been run |
| 6 Assistant | **Code only, never run against the real models.** 26 rule tests pass with a stand-in. The evaluation table in 10.9 has not been measured |
| 7 Admin and launch | Reports, budget and account deletion are built. The admin, dashboard, notes, past-conversations, data export, sources, privacy and terms pages were removed at the owner's request; owner tasks are SQL in `SETUP.md`. Not done: load test, backup restore test |

## Waiting for you

1. `content/REVIEW.md`: 200 references without a link, lesson counts that differ from the book, and 31 places where the author offers alternatives and I grouped them.
2. `content/madhhab_review.csv`: check the Shafi'i tags (18 are marked uncertain). All of them are shown; a tag only matters if the school is hidden again.
3. Permissions (guide, section 15): the book's author or publisher, then Faqieh, then every book you want to host.
4. A qualified person: approves outside references, and reviews and extends the evaluation questions (30 drafts now; the guide asks for at least 25 per topic, plus 150 special ones).
5. Accounts and keys: see `SETUP.md`.
6. Before a public launch: a privacy page (Google asks for one when an app leaves testing) and a page that credits sources. tanzil.net must be credited if its Quran text is loaded.

## Differences from the guide, and why

- **Runs without accounts.** With no keys, the app uses a small Postgres inside itself, with the same migrations and policies. It is switched off on Vercel.
- **The server reads Postgres directly** and sets the visitor's role, instead of using the Supabase client for data. The same policies apply, and one code path serves both databases.
- `0001_init.sql` is exactly the guide's. Additions are in later files: `0002` and `0003` (an `article` kind, several links per book, atomic progress saving, import functions, explicit privileges, the cost of each answer), `0004` (asking for the name at first login) and `0005` (showing the Shafi'i content).
- `source_text` is closed to the public at column level, because it holds sentences from the source book.
- The author's introductions (`author_note`, `goal`) are empty: the Word extraction has errors there, and they need checking against the PDF.
- **Not built:** the الدرر السنية card (needs their key and documentation) and live search in Faqieh (needs a list of approved speakers). Both are listed but off.
- Components use Radix directly, with our own styles, instead of copying in shadcn/ui.
