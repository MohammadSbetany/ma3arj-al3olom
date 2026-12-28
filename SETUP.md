# Setup

Each part works without the ones after it. Put keys in `.env.local` (copy `.env.example`). Never commit that file.

## 1. GitHub

```sh
git remote remove origin 2>/dev/null
gh auth login
gh repo create ma3arj-al3olom --private --source . --push
```

This is already done for this project: `git push` is enough.

Without the `gh` tool: create an empty **private** repository on github.com, then run the two commands it shows under "push an existing repository". CI starts by itself.

## 2. Google login, then Supabase

Google is the only way to log in. Create the keys once; they work on your computer first and online later.

1. At console.cloud.google.com create a project, open **Google Auth Platform**, press **Get started**, and choose **External** as the audience. While the app is in testing, add your Gmail address under **Audience > Test users**.
2. **Clients > Create client**, type **Web application**. Under **Authorized redirect URIs** add `http://localhost:3000/auth/callback`.
3. Put the two values it shows in `.env.local`, then restart `pnpm dev`:
   ```sh
   GOOGLE_CLIENT_ID=...
   GOOGLE_CLIENT_SECRET=...
   ```

That is all you need on your computer. The rest of this section is for going online.

1. Create a project at supabase.com, in a region near your students.
   The app does not use Supabase's **Data API**: turn it off.
2. Copy into a new file `.env.online` (git ignores it): the project URL as `NEXT_PUBLIC_SUPABASE_URL`, the publishable key as `NEXT_PUBLIC_SUPABASE_ANON_KEY`, the secret key as `SUPABASE_SERVICE_ROLE_KEY`, the connection string in **transaction pooler** mode as `DATABASE_URL`, and your address in `ADMIN_EMAILS`. Do not put them in `.env.local`: `pnpm dev` would then work on the online data.
3. Create the tables and load the content. The first command uses port 5432 of the same address (session mode):
   ```sh
   set -a; . ./.env.online; set +a
   npx supabase@latest db push --remote="${DATABASE_URL/:6543/:5432}"
   cd pipeline && uv sync && uv run pipeline import
   ```
   (`uv` comes from https://docs.astral.sh/uv.)
4. **Authentication > URL Configuration**: set the site URL, and add `https://YOUR-DOMAIN/auth/callback` and `http://localhost:3000/auth/callback` to the redirect URLs.
5. **Authentication > Providers**: turn on **Google** and paste the same client ID and secret. Turn **Email** off.
6. **Your site's address on Google's page.** In Google, add `https://YOUR-DOMAIN/auth/callback` to the client's redirect URIs, and give the host `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` too. Google then returns to your site, which hands Google's proof to Supabase. Without these two keys the login goes through Supabase, and Google shows its address instead; that way needs the callback address that Supabase shows among the redirect URIs.

## 3. Vercel (hosting)

Import the GitHub repository at vercel.com, add every variable from `.env.online` under Environment Variables, and deploy. The built-in local database is switched off there, so step 2 comes first. `vercel.json` says that this is one Next.js app; without it, Vercel takes the `pipeline` folder for a second one.

### For 1,000 learners at the same time

The app is ready for it (measurements in `STATUS.md`). These choices are made outside the code:

1. **Same region.** `vercel.json` puts the app in Frankfurt (`fra1`), next to the Supabase project. If the database is elsewhere, change it there. Every page asks the database, so distance is felt on each click.
2. **Transaction pooler.** `DATABASE_URL` must be the pooler address (port 6543), not the direct one. Each server keeps up to `DATABASE_POOL` connections (5 unless you change it); the pooler shares them out.
3. **Signing keys.** In Supabase **Authentication > JWT Keys**, use asymmetric keys (new projects have them). The app then checks a learner's session by itself. With the old shared secret it must ask the login server at every page.
4. **Plans.** Free plans are for trying out: they pause, and they limit traffic and database size. Compare the current limits on both pricing pages before the launch. The book's PDF is in Google Drive and uses none of this traffic; Drive may pause a file for a while when very many people download it at once.
5. **Certificate (recommended).** Download it from Supabase **Database > Settings > SSL Configuration** and put its text in `DATABASE_CA_CERT`. The connection is encrypted without it; with it, the app also proves that it is talking to your database.

After changing content online, visitors see it within a minute (`CONTENT_CACHE_SECONDS`).

## 4. Series lengths and missing lessons (YouTube key)

Create a key for **YouTube Data API v3** in Google Cloud, set `YOUTUBE_API_KEY`, then:

```sh
cd pipeline && uv run pipeline youtube && uv run pipeline import
```

This adds lesson durations, completes the five series longer than 200 lessons, and marks removed videos. YouTube's policy asks for a refresh at least every 30 days.

## 5. Text for search

| Text | Command | Before you run it |
|---|---|---|
| Lesson transcripts from Faqieh | `uv run pipeline faqieh` | Takes hours. It can resume. Ask Faqieh for permission before the public launch |
| Transcripts you made with `tafrigh` | put the files in `content/source/transcripts/`, then `uv run pipeline asr` | Only for audio you may use |
| A book | `uv run pipeline books ...` (run it alone to see the options) | Set the book's rights first, with the reason (see Owner tasks). Reading a scan needs `GEMINI_API_KEY` |

Then build the index for the search page: `uv run pipeline chunk`.

## 6. Optional

- `SENTRY_DSN`: error reports. Cookies, request bodies and search words are never sent.
- `R2_*`: private storage for PDFs you may host. Upload the file, then set `pdf_path` and `page_count` on the book.

## Everyday work

- **Change a science:** edit its file in `content/sciences/`, then `pnpm seed`. Locally, the change appears at the next start. Online, run `pipeline import`.
- **Update an online copy after new migrations** (such as `0006`, which removes the assistant's tables): the commands of section 2, step 3.
- **Hide the Shafi'i content again:** see Owner tasks.
- **Start the local database from zero:** `pnpm db:reset`.

## Owner tasks

**Learners' reports:** put your Google address in `ADMIN_EMAILS` (in `.env.local` on your computer, and in `.env.online` and the host's settings online), then log in with it. A bar with the open reports appears under the header, for you only. «تم» closes a report. To get them by email too, make a free account at resend.com with that same address, create a key with **Sending access**, and put it in `RESEND_API_KEY` in the host's settings (at most 20 emails a day).

There are no admin pages. For the rest, run these in the Supabase SQL editor, one at a time.

```sql
-- Reports from learners, and removal requests (kind = 'rights'). Check these regularly.
select r.id, r.kind, r.body, r.created_at, coalesce(l.title, b.title) title
from reports r left join lessons l on l.id = r.lesson_id left join resources b on b.id = r.resource_id
where r.resolved_at is null order by r.id desc;
update reports set resolved_at = now() where id = 1;

-- Allow a book's text to be shown. The reason is required.
update resources set rights = 'permission_granted', rights_note = 'REASON' where slug = 'BOOK-SLUG';
-- Hide a book or series. An import will not publish it again.
update resources set status = 'reviewed' where slug = 'SLUG';

-- The Shafi'i content is shown. To hide it again:
update madhhabs set enabled = false where slug = 'shafii';

-- Correct a transcript line. A re-import keeps it.
update transcript_segments set content = 'TEXT', corrected = true where lesson_id = 1 and idx = 1;
```
