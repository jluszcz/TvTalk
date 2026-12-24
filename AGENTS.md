# AGENTS.md

This file provides guidance to AI coding agents when working with code in this repository.

## Project Overview

**TV Talk** is a shared tracker for which seasons of which TV shows a small group (<5 people) has watched, with a
spoiler-gated discussion board per episode. It is a Cloudflare Worker with a D1 database and a Preact frontend;
identity comes from Cloudflare Access. The frontend's conventions and gotchas live in `frontend/AGENTS.md`, which
loads only when working on files under `frontend/`.

`shared/` holds the rules the Worker and the browser bundle must compute identically (the watch-timer offset, what
counts as one emoji); put any new rule of that kind there rather than in either side.

## Build & Bundling

Edit `frontend/`, never `public/script.js` — it is gitignored build output. `frontend/emoji-data.json` and the
`public/` icons are committed so tests, lint and CI need no pre-step; regenerate the emoji data with
`npm run emoji:generate` (deliberately not part of the build: Unicode ships a new set about once a year).
`assets/icon-source.png` lives outside `public/` because everything under `public/` is served with its own URL.

`wrangler.toml` deliberately has no `[build]` hook. A hook would double-build on deploy and, worse, fire the
one-shot minified build at `wrangler dev` startup — clobbering the watcher's unminified, sourcemapped bundle until
the next file edit. The tradeoff: a bare `wrangler dev` or `wrangler deploy` serves whatever is already in
`public/`, so always go through the npm scripts.

`scripts/insert-test-post.py` inserts a fake discussion note straight into the local D1 file, for exercising the
discussion UI; it cannot reach production.

## Validation

**Before committing any change, run `npm run build`, `npm test`, `npm run lint`, and `npm run format:check` locally
and confirm they all pass.** These are exactly the checks CI runs. The two pre-commit hooks only format and
sanity-check — they are no substitute — and never bypass either with `--no-verify`.

### Preview deployments

Cloudflare's GitHub integration (configured in the dashboard, not `wrangler.toml`) publishes every pull request as
its own Worker version with a preview URL. Three consequences:

- The build it runs has to bundle the frontend, or the preview serves `index.html` with nothing behind it.
- A preview uses the same bindings as production, so it reads and writes the **production D1** — there is no
  preview database. Clicking around a preview toggles real watched rows and posts real notes.
- On a hostname the Access application does not front, no token arrives and `DEV_USER_EMAIL` isn't there to fall
  back on, so every API route answers 403 over an empty board. That is the first thing to check when a preview looks
  broken, and it is the intended failure — see below for why the plaintext header is not a fallback.

## Authentication & identity

- Access forwards identity two ways: a plaintext `Cf-Access-Authenticated-User-Email` header and a signed JWT.
  **Only the token is trusted** (`src/access.js`). Do not reintroduce reads of the plaintext header: a Worker answers
  on every hostname bound to it (`*.workers.dev` included), and on one Access doesn't front that header is
  client-controlled and would let anyone act as any roster member. The `aud` check is what keeps a token minted for
  a different Access application out.
- `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD` are runtime secrets, deliberately not committed `[vars]`. Missing settings
  fail closed with a 500; neither case ever falls back to the header or to `DEV_USER_EMAIL`.
- Worker tests authenticate with real signed tokens (`test/worker/access-token.js`), so the suites exercise the
  production verification path.

## Data model

**A `users` row is a board column, not a person.** A couple shares one column through two `user_emails` rows.
Everything about _watching_ — watched, currently-watching, reveals, timers, statuses — attributes to `users.id`,
taken from the caller, never the client. Authorship, reactions and the feed's read mark key on the individual's
email, because a byline and an unread badge belong to a person. The email is never serialized to the client.

- Every episode-scoped table keys on the season's surrogate `id`, so none of them need to know shows exist. A
  season's `(show_id, number)` is its identity and never changes; the PATCH route rejects an attempt.
- `url` is `''` for no link, not `NULL`, so the client has one thing to test.
- `watch_offsets` is deliberately not a column on `watch_sessions`: `start` zeroes that row and would take the
  correction with it, and a correction must be writable with no session at all. It is applied on read, which keeps
  `posts.offset_secs` meaning what the writer's timer actually read.
- `episode_statuses.reason` is `NOT NULL`, so a new status that takes a reason is a route-only change, while one that
  takes none needs the column made nullable first.
- The roster contains real names and emails, so it is loaded from the gitignored `roster.sql`, never a migration.
  Shows and seasons are added from the app; nothing is deletable through the API, so cleanup is done directly in D1.
- TV Talk is the database's only consumer; the Outwatch site named in `0003`'s header only redirects here.

## API rules

Request and response shapes live in `src/index.js`. What follows is the reasoning a reader can't recover from it.

- **`Cache-Control: no-store` is set before the handler runs**, so `app.onError` responses carry it too — a throw
  never comes back through the middleware. Nothing is cacheable: the spoiler gate gives the same URL different
  bodies for different people.
- **Check the caller before the episode.** Answering 404 for an imaginary episode ahead of 403 for a stranger would
  let someone off the roster map the seasons.
- **Not-yours and doesn't-exist are both 404** (delete, edit, reply targets), so routes can't probe which post ids
  are real.
- **Show and season URLs must be `''` or `http(s)`**: the value becomes an `href`, and a `javascript:` URL would run
  in every viewer's session.
- **Check-and-write races are closed in one statement**: duplicate names via `INSERT … ON CONFLICT DO NOTHING
RETURNING`, currently-watching via `INSERT … WHERE NOT EXISTS`, the episode-count shrink guard via a conditional
  `UPDATE`. Two gaps are known and accepted: an episode-scoped write can land above a concurrent shrink, and two
  people adding different new emoji at 11 can push a note past the 12-reaction cap. The cap is a layout guard, and
  closing either costs more legibility than the miscount costs anyone.
- **Absolute, not toggles**: reactions take `on`, offsets take a value, statuses take a state, so a retried request
  is idempotent. An offset of `0` and a `null` status delete the row, so "none" has one representation.
- **The spoiler rule is enforced server-side**: a foreign note body is readable only once the caller has watched the
  season or revealed that episode, and a locked body is never serialized. `authors` and `statuses` are deliberately
  outside the gate — knowing who posted or who is skipping says nothing about the episode. The caller's own posts
  always pass the gate, so their `reactions.names` can name a partner who reacted without posting; that disclosure is
  accepted on a shared-household board.
- **`reply_to` can be `{ id, locked: true }`**: the reply link is frozen at write time while visibility is recomputed
  on every read (a season unmarked, an episode re-locked), so the two can disagree.
- **Deleting a note detaches its replies** rather than leaving a `[deleted]` ghost, which would preserve exactly what
  the author removed. Moving notes to another episode detaches any reply link the move would stretch across two
  episodes, and folds the offset-correction difference into `offset_secs` so each note's displayed time is unchanged.
- **The feed groups by sitting (`FEED_GROUP_GAP_MS`), not calendar day**: `created_at` is UTC, so a day boundary
  falls mid-evening in Eastern time. It reads live from `posts`, so a deleted note leaves the feed with no cleanup.
  `unread_count` counts the whole window, so the badge can exceed the list.
- **`POST /api/feed/seen` requires `Content-Type: application/json`** (415 otherwise) even though it ignores the body.
  Without it the request is a CORS _simple_ request, and a hostile page could clear someone's badge cross-site with
  the Access cookie attached. Every other mutation is already protected by its schema rejecting a non-JSON body.
- **Timer `skip` only affects notes written after it; an offset correction moves notes already written.** The
  frontend offers one or the other depending on whether a session is live. A correction is one constant shift per
  `(user, season, episode)`, not per session: it also moves notes posted before a skip, and survives a timer
  restart, shifting the fresh session's notes too. Recovery is a Reset, so neither case is damaging — but don't offer
  "just restart the timer" as the fix for a bad correction.
- **`GET …/timer` is not activity.** Phones poll it to keep a couple's clocks in step, so if it touched
  `last_activity_at` a screen left open would keep a forgotten timer alive forever.
- **The board's `live_session` and `my_last_episode` are the caller's alone.** Where someone else is up to within a
  season is not shown anywhere, and the board must not become the place that leaks it.
- **Stale sessions (three hours idle) answer 409** to pause/resume/skip, so the caller starts a new session instead
  of reviving the old one.

## Rules

- **Never commit real names or email addresses.** The real roster lives only in the gitignored `roster.sql`.
  Anything committed — migrations, seeds, README, both AGENTS.md files, `docs/`, tests, `.dev.vars.example` — uses
  fake placeholders only, and the fake names must not be the real people's names.
- **Use the standard placeholder cast** from `roster.example.sql` and the test suites: `Alice` (a solo column),
  `Bob & Carol` and `Dave & Erin` (shared columns), then `Frank`, `Grace`; emails follow the name
  (`alice@example.com`). One cast means a real name slipped into a document stands out.
- A real name usually arrives by being pasted in from a chat, an issue, or a prompt. Rename to the standard cast as
  you write, not in a cleanup pass.

## Configuration Notes

Workers Logs is on and unsampled, so a report like "it wouldn't submit" can be checked against which requests arrived
and what they answered. A request Access turned away never reaches the Worker, so a **missing** line is itself the
answer that separates an expired session from a status the app chose. Retention is 3 days.

The `database_id` in `wrangler.toml` is a routing identifier, not a secret.
