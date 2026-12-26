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
2. From **Project Settings**, copy into `.env.local`: the project URL, the anon (publishable) key, the service role (secret) key, and the connection string in **transaction pooler** mode as `DATABASE_URL`.
3. Create the tables and load the content:
   ```sh
   npx supabase login
   npx supabase link
   npx supabase db push
   cd pipeline && uv sync && uv run pipeline import
   ```
   (`uv` comes from https://docs.astral.sh/uv.)
4. **Authentication > URL Configuration**: set the site URL, and add `https://YOUR-DOMAIN/auth/callback` and `http://localhost:3000/auth/callback` to the redirect URLs.
5. **Authentication > Providers**: turn on **Google** and paste the same client ID and secret. Turn **Email** off. In Google, add the callback address that Supabase shows there to the client's redirect URIs.

## 3. Vercel (hosting)

Import the GitHub repository at vercel.com, add every variable from `.env.local` under Environment Variables, and deploy. The built-in local database is switched off there, so step 2 comes first.

Answers with outside references can take up to 40 seconds. Check that your Vercel plan allows functions that long (the route asks for 120 seconds).

## 4. Series lengths and missing lessons (YouTube key)

Create a key for **YouTube Data API v3** in Google Cloud, set `YOUTUBE_API_KEY`, then:

```sh
cd pipeline && uv run pipeline youtube && uv run pipeline import
```

This adds lesson durations, completes the five series longer than 200 lessons, and marks removed videos. YouTube's policy asks for a refresh at least every 30 days.

## 5. Text for search and the assistant

The assistant can only quote text that is in the database.

| Text | Command | Before you run it |
|---|---|---|
| Lesson transcripts from Faqieh | `uv run pipeline faqieh` | Takes hours. It can resume. Ask Faqieh for permission before the public launch |
| Transcripts you made with `tafrigh` | put the files in `content/source/transcripts/`, then `uv run pipeline asr` | Only for audio you may use |
| A book | `uv run pipeline books ...` (run it alone to see the options) | Set the book's rights first, with the reason (see Owner tasks) |
| The Quran text used to check quotations | `uv run pipeline quran` | Download it from tanzil.net first. Until then, any answer containing an aya is rejected |

Then build the index. The second command prints the cost and spends nothing until you add `CONFIRM=yes`:

```sh
uv run pipeline chunk
CONFIRM=yes uv run pipeline embed      # needs GEMINI_API_KEY
```

Without `GEMINI_API_KEY` the assistant still works, searching by words only.

## 6. The assistant

1. Set `ANTHROPIC_API_KEY`, `DAILY_QUESTION_LIMIT` and `MONTHLY_AI_BUDGET_USD`. The assistant stops at the monthly budget; the rest of the app keeps working. Also set a spending limit in the Claude Console.
2. Test that the three kinds of citation work together: `pnpm ai:citations www.alukah.net` (web search must be enabled in the Console).
3. Outside references stay off until you approve each one, by name and per topic, with the SQL in Owner tasks.
4. Have a qualified person review and extend `evals/questions.yaml`, then run `pnpm ai:eval`. Open the assistant to the public only when every row passes.

## 7. Optional

- `SENTRY_DSN`: error reports. Questions, cookies and request bodies are never sent.
- `R2_*`: private storage for PDFs you may host. Upload the file, then set `pdf_path` and `page_count` on the book.

## Everyday work

- **Change a science:** edit its file in `content/sciences/`, then `pnpm seed`. Locally, the change appears at the next start. Online, run `pipeline import`.
- **Update an online copy after new migrations** (such as `0005`, which shows the Shafi'i content): `npx supabase db push`, then `cd pipeline && uv run pipeline import`.
- **Hide the Shafi'i content again:** see Owner tasks.
- **Start the local database from zero:** `pnpm db:reset`.

## Owner tasks

There are no admin pages. Run these in the Supabase SQL editor, one at a time.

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

-- Approve an outside reference, then choose its topics (never fiqh: the database refuses it).
update trusted_sources set enabled = true, approved_by = 'NAME', approved_at = now() where host = 'HOST';
insert into trusted_source_topics (source_id, science_id)
select t.id, s.id from trusted_sources t, sciences s where t.host = 'HOST' and s.slug = 'TOPIC-SLUG';

-- Correct a transcript line. A re-import keeps it.
update transcript_segments set content = 'TEXT', corrected = true where lesson_id = 1 and idx = 1;

-- What the assistant cost this month.
select count(*) questions, sum(cost_usd) usd from messages
where role = 'assistant' and created_at >= date_trunc('month', now());
```
