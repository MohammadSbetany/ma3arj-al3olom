# Status, 28 December 2026

Version 0.1: built and tested on one computer. **Not ready for the public yet.** The reasons are in the second half.

## Content

| | Count |
|---|---|
| Sciences | 75, in 8 fields |
| Stages and chapters | 195 |
| Different references | 1,331 |
| With a link | 1,285 |
| Without a link | 46, shown as a title only |
| Stages with the author's own text | 195 of 195 |
| Tagged Shafi'i, shown since 2026-12-26 | 145 references and 4 whole sciences |
| Lessons with their real titles and order | 5,685 |

Titles come from the links file made earlier from the book's PDF. The author's text, the order, the step numbers and the alternatives come from the PDF itself (pages 446 to 583). Lesson lists come from YouTube's own player and its oEmbed service.

On 27 December 2026 the 210 titles without a link were searched one by one (the owner's own finds, archive.org by title and inside the text of its books, the Prophet's Mosque, Waqfeya, Shamela and Ketab Online libraries, and web search): 105 now have a link that was opened and checked against the title and the author. On 28 December 2026 the remaining 105 were searched again (indexes built from the Saaid and Moswarat libraries, the Quran-sciences and Lisan al-Arab libraries, publishers' and lecturers' own sites, and three search engines): 21 more now have a checked link. A last pass the same day (the two search engines again without quotes, the live Waqfeya search, archive.org by exact title, and the IslamHouse index) found one more; the working files are kept in the Claude project folder under link-search. The same day the owner sent 38 links: 28 were checked and added; after a second round 7 more were added, and two titles that are not books were removed from the steps and stay in the author's text.

The order was checked again, page by page, on 27 December 2026. Nothing the book mentions is left out, except «خزانة الأدب», which the owner removed. `content/lists.xlsx` lists every book, video and article with its links; `pipeline validate` prints the table for every science.

## How the app behaves now

- **Author's text:** every stage has what the author wrote for it, open above its books and videos; a press closes it. The introductions at the top of a science work the same way. Those on the home page start closed.
- **Transcript:** shown beside a video only when the lesson has one. None is loaded yet.
- **Steps:** each step has one number. Things to read or watch together, and alternatives, share a number. Optional and look-up items have a flag and no number, unless the whole stage is optional. Where the owner said one book is enough, the step has a note.
- **Titles without a link** are shown and can be marked done.
- **كتاب معارج العلوم:** a page in the top bar with the book's title, author and description, and links to read it or open its file. The file is the owner's own copy, the first edition (2020), kept in the owner's Google Drive. The app's stages, texts and page numbers come from the same edition. A second edition (2025) exists and has not been compared with it in full; the author permits sharing it.
- **Login:** Google only. The first time, it asks for a name; the device then stays logged in. Everything works as a guest.
- **Books:** a button opens the book's file, or downloads it when the browser cannot show it. A book in several volumes has one numbered button per volume. 28 books only have a web page to open or to read on.
- **Videos:** a finished lesson can be marked unfinished again.
- **Sound lessons and lessons outside YouTube:** a series that only has sound files or a page on another site opens on its own page, with one button per lesson («الدروس الصوتية»). The files play in the browser from archive.org; nothing is copied.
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
| 5 Text and search | **Code only.** Import, splitting and word search were tested with placeholder text. Faqieh and OCR have not been run |
| 6 Assistant | **Removed** at the owner's request on 27 December 2026, with its tables, keys, tests and every mention in the app |
| 7 Admin and launch | Reports and account deletion are built. The owner sees open reports in a bar under the header (`ADMIN_EMAILS`). The admin, dashboard, notes, past-conversations, data export, sources and terms pages were removed at the owner's request; owner tasks are SQL in `SETUP.md`. Load test: below. Not done: backup restore test |

## 1,000 learners at the same time

Measured on 27 December 2026 on one Mac: **one** server process, a real Postgres with 1,000 accounts, half of the visitors logged in. Old and new versions were run one after the other.

| | Before | Now |
|---|---|---|
| A click every 5 to 30 seconds (normal use) | half within 61 ms, 95% within 102 ms | half within 12 ms, 95% within 44 ms, no errors |
| A click every 1 to 5 seconds (extreme) | half within 3 to 5 s | half within 0.24 s, 95% within 3.8 s, no errors |
| 1,000 clicks in the same instant | up to 74 of them failed | all answered, half within 2.7 s |
| Hidden requests when a page opens | 62 on the home page, 32 on a science | none |
| Questions to the login server | one or more for each click of a logged-in learner | none |

The first two columns do not count the hidden requests, so the old version was slower in reality. One extreme run right after a heavy build lost 114 connections; repeated runs lost none. What limits a single process now is drawing the pages, and a host such as Vercel adds more processes by itself. **Online** (28 December 2026, Vercel Hobby and Supabase Free, both in Frankfurt): 1,260 page views, up to 100 at once, all answered with 200. With 10 at once half took under 0.4 s; with 100 at once, 3.4 s, but a plain file was no faster, so the computer sending the requests was probably the limit. Vercel then blocked that address for about a minute. **1,000 learners at once have not been proven online.**

## Security check, 27 December 2026

- No known vulnerability in any package (`pnpm audit`, `pip-audit`), and no key in the Git history.
- Tested: a learner cannot read or change another's data, stored text is closed to browsers, other websites cannot send requests in a learner's name, and login never leads to another site.
- Fixed: a huge request can no longer fill the server's memory; the connection to an online database is always encrypted; pages cannot be placed inside another site's frame; one account cannot flood the database with entries; limits per address no longer stop a whole mosque or university that shares one.
- Checked again on 28 December 2026, with every test: no known vulnerability, no key in the history, and forged logins, requests from other sites, and database or script injection are refused. Fixed: a learner going straight to the database could fill the unused notes table (migration `0008`); open reports are capped at 2,000; searches are limited per address; damaged addresses and cookies no longer cause a server error.
- Known: limits are counted by each server separately, so a large attack must be stopped by the host's firewall. After logging out everywhere, an old session on another device can stay valid for up to an hour.
- The unused `notes` table is kept because it holds notes written earlier.

## Waiting for you

Files 1 and 2 are on the owner's computer only; they are not on GitHub.

1. `content/REVIEW.md` (what waits for a link first, then information; the 26 questions were answered on 28 December 2026): 46 references without a link, 2 sound series the owner is uploading, lesson counts that differ from the book, and the places where the student chooses between alternatives.
2. `content/madhhab_review.csv`: check the Shafi'i tags (18 are marked uncertain). All of them are shown; a tag only matters if the school is hidden again.
3. Permissions (guide, section 15): the book's author or publisher, then Faqieh, then every book you want to host.
4. Accounts and keys: see `SETUP.md`.
5. A page that credits sources. (The privacy page is at `/privacy` since 28 December 2026; the Google app was published the same day.)

## Differences from the guide, and why

- **Runs without accounts.** With no keys, the app uses a small Postgres inside itself, with the same migrations and policies. It is switched off on Vercel.
- **The server reads Postgres directly** and sets the visitor's role, instead of using the Supabase client for data. The same policies apply, and one code path serves both databases.
- `0001_init.sql` is exactly the guide's. Additions are in later files: `0002` and `0003` (an `article` kind, several links per book, atomic progress saving, import functions, explicit privileges), `0004` (asking for the name at first login), `0005` (showing the Shafi'i content), `0006` (removing the assistant) and `0007` (a series can replace its lessons more than once).
- `source_text` is closed to the public at column level, because it holds sentences from the source book.
- `author_note` was copied from the PDF, not from the Word file, which has recognition errors. `goal` is still empty.
- Entries without a link are published as titles. The guide kept them hidden as drafts; the owner decided otherwise on 27 December 2026.
- Components use Radix directly, with our own styles, instead of copying in shadcn/ui.
