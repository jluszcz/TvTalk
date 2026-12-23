# Phone Interface Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give phones and tablets an app-style interface built around writing notes during an episode, leaving desktop unchanged.

**Architecture:** Loading, mutations, timer, feed and compose logic move out of today's components into hooks. A new set of screens under `frontend/phone/` uses those hooks; `App` picks phone screens or the existing desktop components with one media query. Decisions live in pure modules with tests; components are wiring.

**Tech Stack:** Preact 11 with htm, plain CSS bundled by esbuild, Hono on Cloudflare Workers, D1, Vitest (Workers runtime, no DOM).

**Spec:** `docs/superpowers/specs/2026-12-23-mobile-app-ui-design.md`

## Global Constraints

- Read root `AGENTS.md` and `frontend/AGENTS.md` before any task; every rule there still holds.
- Desktop looks and behaves exactly as before.
- The phone layout query is exactly `(pointer: coarse), (max-width: 640px)`, in JS and in CSS.
- Arriving at an episode never reveals it. `reveal` keeps one call site per layout, on the Show button.
- Never disable or blur a focused textarea while posting. Text controls are at least 16px. Touch targets are at least 44px.
- Every fetch goes through `useRefreshGuard`, except the timer check, whose rules are in Task 6.
- Restart, Stop and Delete go through `ConfirmButton`. "Skip" means the timer; "Won't watch" means the status.
- No new dependencies, no service worker, no migration.
- Comments and docs describe the code as it is, never how it changed. Placeholder names only: Alice, Bob & Carol, Dave & Erin, Frank, Grace.
- Before every commit: `npm run build`, `npm test`, `npm run lint`, `npm run format:check` all pass. Commit with the `jluszcz:commit` skill.
- Never test by hand against a preview deployment: it writes to the production database.

## Review Focus

1. A note is posted, the person leaves the episode before the reply arrives, then comes back: the box must be empty, not holding text that already posted. (Task 7)
2. A timer check is in flight when someone taps Skip: the older answer must not undo the tap. (Task 6)
3. The address names an episode the season does not have (`/Survivor/51/99`): say so, with a way back, not a blank screen. (Task 9)
4. The timer passes three idle hours while Watch is open: the running-episode card goes away by itself. (Task 12)
5. A show is really called "Shows" or "Activity": its links must open the show, not the tab. (Task 11)

## Files

| File | Responsibility |
| --- | --- |
| `frontend/use-season.js` | One season's data, mutations, timer check |
| `frontend/use-episode.js` | Reply, edit, menu and compose state for one episode |
| `frontend/use-watch-timer.js` | Ticking offset, optimistic skip and correction |
| `frontend/use-feed.js`, `frontend/feed-opening.js` | Feed data and badge; what an open feed shows |
| `frontend/drafts.js` | Unsent notes, kept in memory per episode |
| `frontend/layout.js` | The phone query, `useIsPhone` |
| `frontend/phone/*.js` | Phone shell, screens, sheet, gestures |
| `frontend/phone/model.js` | Pure decisions behind the phone screens |
| `frontend/phone.css` | Phone screen styles, imported at the top of `styles.css` |

`phone.css` comes before the base rules, so any rule there that restyles a shared class (`.post` and so on) needs a `.phone` ancestor to win.

## Branches

Stacked: `mobile/shared-logic` (Tasks 1-4) from `main`, `mobile/episode-screen` (5-9), `mobile/tabs-watch` (10-13), `mobile/screens` (14-17). Create each with `git switch -c <branch> <parent>`, then `git branch --set-upstream-to=<parent>`. Do not stop between them. Do not push or open pull requests until the owner says so.

---

# Pull request 1: shared logic, no visible change

### Task 1: Season data and mutations

**Files:**
- Create: `frontend/use-season.js`
- Modify: `frontend/discussion.js` (`SeasonView`)

**Interfaces:**
- Produces: `useSeason(seasonId, { onEdited }) -> { data, loading, error, actions, refreshAfterEdit, refreshAfterMove }`
- `actions`: `reveal(ep)`, `hide(ep)`, `addPost(ep, body, replyToId, { onFailure, onPosted })`, `removePost(id)`, `editPost(id, body)`, `setReaction(id, emoji, on)`, `setTimer(ep, action)`, `setTimerSkip(ep, delta)`, `setOffsetAdjust(ep, secs)`, `setStatus(ep, status, reason)`. Each resolves `true` or `false`, as `mutate` does. `onPosted(postId)` runs once the post succeeds.
- Produces: `SeasonPage({ season, route, routeEpisode, backHref, onOpenEpisode })`, today's markup and scroll effects, where `season` is what `useSeason` returned. `SeasonView` keeps its props and becomes `useSeason` plus `SeasonPage`.

- [ ] **Step 1:** Create the branch and commit the spec and this plan.
- [ ] **Step 2:** Run `npm run dev` with seeded local data and save 1280px-wide screenshots of `/`, a show, a season, and an open episode, locked and revealed, with and without a timer. Keep them in the scratchpad: they are the desktop baseline for every pull request.
- [ ] **Step 3:** Move the code. `mutate`, the guard, `useRefreshOnFocus` and every comment explaining them move as they are.
- [ ] **Step 4:** Run the four checks. Expected: all pass with no test edited.
- [ ] **Step 5:** Compare desktop with the baseline: post, reply, edit, react, delete, reveal, hide. Commit `refactor(frontend): separate season data from its page`.

### Task 2: Episode and compose state

**Files:**
- Create: `frontend/use-episode.js`
- Modify: `frontend/discussion.js` (`EpisodeBoard`, `PostForm`)

**Interfaces:**
- Consumes: `actions` from Task 1.
- Produces: `useLocalDraft() -> Draft`, where `Draft` is `{ body, setBody, replyTo, setReplyTo, guard }`. Both setters take a value or an updater; `guard` is a `createSubmitGuard()`.
- Produces: `useEpisode({ ep, meId, actions, draft, inputRef }) -> { placed, startReply(post), cancelReply(), submitPost(body, { onPosted }), editingId, setEditingId, saveEdit(id, body), menuFor, toggleMenu(id), react(id, emoji, on), others, myCount, skips, mySkip, hiddenCount }`
- Produces: `usePostForm({ draft, onPost }) -> { busy, submit(event), keyDown(event) }`
- `useSubmitGuard(guard?)` in `hooks.js` accepts an existing guard and otherwise creates one, as now.

- [ ] **Step 1:** Move the state and handlers with their comments. `replyTo` moves from `EpisodeBoard` into the draft. The functional updates keyed on id stay functional.
- [ ] **Step 2:** Run the four checks. Expected: all pass with no test edited.
- [ ] **Step 3:** By hand on desktop: typing during a slow post keeps the newer text; Escape cancels an edit; a reply to a note deleted in another window drops the chip and keeps the text. Commit `refactor(frontend): separate episode state from its card`.

### Task 3: Watch timer

**Files:**
- Create: `frontend/use-watch-timer.js`
- Modify: `frontend/discussion.js` (`WatchTimer`), `frontend/utils.js`
- Test: `test/frontend/utils.test.js`

**Interfaces:**
- Produces: `clockPhase(session, offset) -> 'none' | 'expired' | 'running' | 'paused'` in `utils.js`
- Produces: `useWatchTimer({ session, adjustSecs, serverSkewMs, onAction, onAdjust, onSkip }) -> { phase, offset, pendingAdjust, start(), stop(), togglePause(), skip(delta), nudgeAdjust(delta), resetAdjust() }`
- Produces: `useClock(session, adjustSecs, serverSkewMs) -> number | null`, the ticking offset alone, used by `useWatchTimer` and Task 12.

- [ ] **Step 1: Write the failing test**

```js
describe('clockPhase', () => {
    const session = { elapsed_secs: 5, running_since: '2026-01-01T00:00:00.000Z' };
    it.each([
        [null, null, 'none'],
        [session, null, 'expired'],
        [session, 5, 'running'],
        [{ ...session, running_since: null }, 5, 'paused'],
    ])('%o at %s is %s', (s, offset, phase) => expect(clockPhase(s, offset)).toBe(phase));
});
```

- [ ] **Step 2:** Run `npx vitest run test/frontend/utils.test.js`. Expected: FAIL, `clockPhase` is not a function.
- [ ] **Step 3:** Implement `clockPhase` and move the timer state into the hook. The sequence counter, `adjustSecsRef`, `pendingSkip` and their comments move as they are.
- [ ] **Step 4:** Run the four checks. Expected: PASS.
- [ ] **Step 5:** By hand on desktop: rapid skips add up; rapid corrections add up; Stop shows Correct; reload keeps the time. Commit `refactor(frontend): separate the watch timer from its controls`.

### Task 4: Feed data

**Files:**
- Create: `frontend/use-feed.js`
- Modify: `frontend/feed.js`

**Interfaces:**
- Produces: `useFeed({ enabled }) -> { data, error, unread, refresh(), markSeen() }`. With `enabled` false it makes no request.
- Produces: `FeedList({ events, shows, nowMs, onChoose })`, exported from `feed.js`: the `<ul>` and nothing around it.

- [ ] **Step 1:** Move fetching, `seen` and `markSeen` into the hook. The once-per-opening effect and the panel's snapshot stay in `feed.js`.
- [ ] **Step 2:** Run the four checks, then compare all of desktop with the baseline, including opening the bell before the feed has loaded. Commit `refactor(frontend): separate feed data from the bell`.

---

# Pull request 2: the episode screen

### Task 5: Layout choice and safe areas

**Files:**
- Create: `frontend/layout.js`, `frontend/phone.css`
- Modify: `public/index.html`, `frontend/styles.css`, `frontend/AGENTS.md`

**Interfaces:**
- Produces: `PHONE_QUERY` and `useIsPhone() -> boolean`, which follows `matchMedia` changes.

- [ ] **Step 1:** Implement `layout.js`. Import `phone.css` on the first line of `styles.css`.
- [ ] **Step 2:** Change the mobile block's `@media (max-width: 640px)` to the phone query, so tablets get the bottom sheets and touch sizes. Correct the comments that name the old query.
- [ ] **Step 3:** Set the viewport to `width=device-width, initial-scale=1.0, viewport-fit=cover`. Pad `.container` by the top, left and right `env(safe-area-inset-*)`. Every bottom sheet (`.post-menu`, `.feed-panel`) gets bottom padding `calc(1.5rem + env(safe-area-inset-bottom))` and, above 760px, `max-width: 760px` centred. Update the comments, and the `frontend/AGENTS.md` line, that say there is no `viewport-fit=cover`.
- [ ] **Step 4:** Run the four checks. In Chrome device emulation check 390x844, 844x390, 820x1180 and desktop 1280 against the baseline. Commit `feat(frontend): use the touch layout on tablets and respect safe areas`.

### Task 6: Timer route and syncing

**Files:**
- Modify: `src/index.js`, `frontend/utils.js`, `frontend/use-season.js`
- Test: `test/worker/discussion.test.js`, `test/frontend/utils.test.js`

**Interfaces:**
- Produces: `GET /api/seasons/:season_id/episodes/:episode/timer -> { now, session, adjust_secs }`. `session` has the discussion response's three fields, or is `null`. A stale session is returned as it is, so the client can show "expired". It writes nothing.
- Produces: `mergeTimer(data, episode, timer, receivedMs) -> data` in `utils.js`
- Produces: `useTimerSync(season, episode, live)` in `use-season.js`; `TIMER_SYNC_MS = 10_000`.

- [ ] **Step 1: Write the failing Worker tests**

```js
describe('GET /api/seasons/:season_id/episodes/:episode/timer', () => {
    const read = (email, episode = 7) =>
        req('GET', `/api/seasons/45/episodes/${episode}/timer`, { email });

    it("gives both halves of a shared column the same timer", async () => {
        await timer('bob@example.com', 7, 'start');
        const { session, adjust_secs, now } = await (await read('carol@example.com')).json();
        expect(session.running_since).not.toBeNull();
        expect(adjust_secs).toBe(0);
        expect(Date.parse(now)).not.toBeNaN();
    });

    it("does not show another column's timer", async () => {
        await timer('bob@example.com', 7, 'start');
        expect((await (await read('alice@example.com')).json()).session).toBeNull();
    });

    it('does not count as activity', async () => {
        await timer('alice@example.com', 7, 'start');
        const old = new Date(Date.now() - 3_600_000).toISOString();
        await env.DB.prepare('UPDATE watch_sessions SET last_activity_at = ?').bind(old).run();
        const { session } = await (await read('alice@example.com')).json();
        expect(session.last_activity_at).toBe(old);
        const row = await env.DB.prepare('SELECT last_activity_at FROM watch_sessions').first();
        expect(row.last_activity_at).toBe(old);
    });

    it('answers 403 before 404', async () => {
        expect((await read('stranger@example.com', 99)).status).toBe(403);
        expect((await read('alice@example.com', 99)).status).toBe(404);
    });
});
```

- [ ] **Step 2: Write the failing client tests**

```js
describe('mergeTimer', () => {
    const data = {
        now: '2026-01-01T00:00:10.000Z',
        serverSkewMs: 0,
        episodes: [
            { episode: 1, session: null, adjust_secs: 0, posts: [] },
            { episode: 2, session: null, adjust_secs: 0, posts: [] },
        ],
    };
    const session = { elapsed_secs: 9, running_since: null, last_activity_at: 'x' };

    it('replaces one episode and leaves the others untouched', () => {
        const timer = { now: '2026-01-01T00:00:20.000Z', session, adjust_secs: 15 };
        const next = mergeTimer(data, 2, timer, Date.parse('2026-01-01T00:00:19.000Z'));
        expect(next.episodes[1]).toMatchObject({ session, adjust_secs: 15 });
        expect(next.episodes[1].posts).toBe(data.episodes[1].posts);
        expect(next.episodes[0]).toBe(data.episodes[0]);
        expect(next.now).toBe(timer.now);
        expect(next.serverSkewMs).toBe(1000);
    });

    it('ignores an answer older than what is on screen', () => {
        const timer = { now: '2026-01-01T00:00:05.000Z', session, adjust_secs: 0 };
        expect(mergeTimer(data, 2, timer, 0)).toBe(data);
    });
});
```

- [ ] **Step 3:** Run both files. Expected: FAIL, with 404 or HTML for the route and `mergeTimer` not a function.
- [ ] **Step 4:** Implement the route through `callerAndEpisode`, checking `me` first, and `mergeTimer`.
- [ ] **Step 5:** Implement `useTimerSync`. It checks every `TIMER_SYNC_MS` while the document is visible and `live` is true, and swallows failures. It must **not** use the season's own refresh guard, since starting a fetch there would discard a full refresh in flight. Give it a second `createRefreshGuard()`, and have `mutate` call `beginMutation` and `endMutation` on both. That discards any check in flight when a tap is made. Ignore the second guard's `endMutation` result, because the season refresh already follows.
- [ ] **Step 6:** Run the four checks. Expected: PASS. Commit `feat: keep a shared watch timer in step across devices`.

### Task 7: Drafts that outlive the screen

**Files:**
- Create: `frontend/drafts.js`
- Test: `test/frontend/drafts.test.js`

**Interfaces:**
- Consumes: the `Draft` shape from Task 2, `bodyAfterPost`.
- Produces: `createDraftStore() -> { get(key), update(key, patch | fn), subscribe(key, fn) -> unsubscribe, guard(key) }`. `get` returns `{ body: '', replyTo: null }` for an unknown key; `guard(key)` always returns the same submit guard for a key.
- Produces: `useDraft(key) -> Draft`, backed by one module-level store. Key: `` `${seasonId}:${episode}` ``.

- [ ] **Step 1: Write the failing test**

```js
describe('createDraftStore', () => {
    it('starts empty and keeps episodes apart', () => {
        const store = createDraftStore();
        store.update('45:1', { body: 'called it' });
        expect(store.get('45:1')).toEqual({ body: 'called it', replyTo: null });
        expect(store.get('45:2')).toEqual({ body: '', replyTo: null });
    });

    it('clears a posted note with nobody subscribed, as when its screen has closed', () => {
        const store = createDraftStore();
        const stop = store.subscribe('45:1', () => {});
        store.update('45:1', { body: 'called it' });
        stop();
        store.update('45:1', (d) => ({ body: bodyAfterPost(d.body, 'called it') }));
        expect(store.get('45:1').body).toBe('');
    });

    it('still refuses a second submit after leaving and coming back mid-post', () => {
        const store = createDraftStore();
        expect(store.guard('45:1').begin()).toBe(true);
        expect(store.guard('45:1').begin()).toBe(false);
    });
});
```

- [ ] **Step 2:** Run `npx vitest run test/frontend/drafts.test.js`. Expected: FAIL, module not found.
- [ ] **Step 3:** Implement. `setBody` and `setReplyTo` write to the store, never to component state, so a post finishing after its screen closed still clears it.
- [ ] **Step 4:** Run the four checks. Expected: PASS. Commit `feat(frontend): keep unsent notes when leaving an episode`.

### Task 8: Back navigation

**Files:**
- Modify: `frontend/routes.js`, `frontend/hooks.js` (`useRoute`), `frontend/script.js`
- Test: `test/frontend/routes.test.js`

**Interfaces:**
- Produces: `parentPath(target, shows, seasons) -> string`
- Produces: `useRoute() -> { route, setRoute, navigate(path), goBack(fallbackPath) }`. Each pushed entry stores `{ depth }` in `history.state`, one more than the entry before. `goBack` calls `history.back()` when depth is above 0, and otherwise replaces the address with the fallback.

- [ ] **Step 1: Write the failing test**

```js
describe('parentPath', () => {
    it.each([
        ['/Survivor/51/10', '/Survivor/51'],
        ['/Survivor/51', '/Survivor'],
        ['/Survivor', '/'],
    ])('%s goes up to %s', (from, to) =>
        expect(parentPath(resolve(from), shows, seasons)).toBe(to));
});
```

- [ ] **Step 2:** Run it. Expected: FAIL, `parentPath` is not a function.
- [ ] **Step 3:** Implement. The address-tidying effect in `script.js` calls `replaceState(null, …)`, which would erase the depth: pass `window.history.state` instead.
- [ ] **Step 4:** Run the four checks. Check desktop Back still leaves a season without stepping through its episodes. Commit `feat(frontend): add in-app back navigation`.

### Task 9: The episode screen

**Files:**
- Create: `frontend/phone/model.js`, `frontend/phone/episode-screen.js`, `frontend/phone/sheet.js`, `frontend/phone/use-keyboard.js`
- Modify: `frontend/script.js`, `frontend/discussion.js`, `frontend/icons.js`, `frontend/phone.css`, `README.md`, `frontend/AGENTS.md`
- Test: `test/frontend/phone-model.test.js`

**Interfaces:**
- Consumes: Tasks 1-8.
- Produces in `model.js`: `episodeMenuItems({ ep, meId, phase, myCount }) -> string[]`, `showsCorrection({ phase, myCount, adjustSecs }) -> boolean`, `isKeyboardOpen({ layoutHeight, viewportHeight, scale }) -> boolean`, `findEpisode(data, number) -> episode | null`
- Produces: `Sheet({ label, onClose, children })`: scrim, close button top right, Escape, focus on the first item. Reused by Tasks 12-15.
- Produces: `PhoneSeason({ seasonId, route, episode, backHref, onBack, navigate, onEdited })`. It owns `useSeason` and shows `EpisodeScreen` when `episode` is set, `SeasonPage` otherwise, so moving between them does not refetch. Mount with `key=${seasonId}`.
- Produces: `EpisodeScreen({ season, episode, onBack })`

- [ ] **Step 1: Write the failing test**

```js
describe('episodeMenuItems', () => {
    const ep = { hideable: false };
    it.each([
        [{ ep, meId: 'a', phase: 'none', myCount: 0 }, ['wontWatch']],
        [{ ep, meId: 'a', phase: 'expired', myCount: 0 }, ['wontWatch']],
        [{ ep, meId: 'a', phase: 'paused', myCount: 0 }, ['restart', 'stop', 'wontWatch']],
        [
            { ep: { hideable: true }, meId: 'a', phase: 'running', myCount: 2 },
            ['restart', 'stop', 'wontWatch', 'move', 'hide'],
        ],
        [{ ep, meId: null, phase: 'none', myCount: 0 }, []],
    ])('%o', (state, items) => expect(episodeMenuItems(state)).toEqual(items));
});

describe('showsCorrection', () => {
    it.each([
        ['none', 0, 0, false],
        ['none', 1, 0, true],
        ['expired', 0, 15, true],
        ['running', 3, 15, false],
        ['paused', 3, 15, false],
    ])('%s, %i notes, %is: %s', (phase, myCount, adjustSecs, shown) =>
        expect(showsCorrection({ phase, myCount, adjustSecs })).toBe(shown));
});

describe('isKeyboardOpen', () => {
    it.each([
        [844, 508, 1, true],
        [844, 760, 1, false], // Safari's toolbar, not a keyboard
        [844, 422, 2, false], // pinch zoom
    ])('%i to %i at %ix: %s', (layoutHeight, viewportHeight, scale, open) =>
        expect(isKeyboardOpen({ layoutHeight, viewportHeight, scale })).toBe(open));
});

describe('findEpisode', () => {
    it('is null past the end of the season', () => {
        const data = { episodes: [{ episode: 1 }] };
        expect(findEpisode(data, 1)).toBe(data.episodes[0]);
        expect(findEpisode(data, 99)).toBeNull();
    });
});
```

- [ ] **Step 2:** Run `npx vitest run test/frontend/phone-model.test.js`. Expected: FAIL, module not found.
- [ ] **Step 3:** Implement `model.js`. The keyboard threshold is 150px.
- [ ] **Step 4: Keyboard.** `useKeyboard(ref) -> boolean` listens to `visualViewport` `resize` and `scroll`, writes `--vv-top` and `--vv-height` on the element, and returns whether the keyboard is open. The screen is `position: fixed` at `--vv-top` with height `--vv-height`: a column of header, clock, scrolling list (`overscroll-behavior: contain`), dock. The dock's bottom padding is the safe-area inset, or 0 with the keyboard open. The list must not create a stacking context or carry a transform, or the fixed note sheets inside it end up trapped under the dock.
- [ ] **Step 5: Clock.** Phases as in the spec. `none` and `expired` show **Start watching**, with "Timer expired" above it when expired. When `showsCorrection` is true, −1m −15s total +15s +1m and Reset sit below, labelled "Move notes you've already posted". Otherwise the clock is a button that pauses and resumes, above −1m −15s pause +15s +1m. With the keyboard open the clock shrinks and that row is hidden. The clock and send buttons call `preventDefault` on `mousedown`, so a tap does not blur the box.
- [ ] **Step 6: List and dock.** Reuse `PostList`, the reply chip and the replica-sized text box. Locked: "🔒 7 notes from Frank, Grace · Show", counting hidden notes only. With nothing hidden the line is absent. Start at the end of the list on arrival. After posting, hold the id from `onPosted` and scroll to that note when it appears in `ep.posts`; no other refetch scrolls. Off the roster: no clock and no dock.
- [ ] **Step 7: ⋯ sheet.** Items from `episodeMenuItems`, labelled Restart, Stop, Won't watch, Move comments, Hide discussion. Won't watch swaps the sheet's body for Recap, Reunion and, when set, I'll watch it. Move opens the existing `MoveNotesDialog`.
- [ ] **Step 8: Wiring.** In `App`, a phone with a season route renders `PhoneSeason`, and an episode route hides `Header`. On phones, episode headings in `SeasonPage` navigate to the episode's address, adding a history entry, instead of expanding. An episode that does not exist shows "This season has no episode 99." with a link to the season. Call `useTimerSync` with `live` true when the phase is `running` or `paused`. Errors are a banner under the header.
- [ ] **Step 9:** Update README (what phones show) and `frontend/AGENTS.md`: the phone query, why the timer check has its own guard, why drafts live outside components, the visual viewport, and the transform trap.
- [ ] **Step 10:** Run the four checks, compare desktop with the baseline, and walk every clock phase in emulation at 390x844, 844x390 and 820x1180, light and dark. In two windows signed in as one column, pause in one and see it in the other within 10 seconds. Commit `feat(frontend): add a full-screen episode view for phones`.

---

# Pull request 3: tabs, Watch and Activity

Activity is built in full here rather than in the last pull request: its tab has to hold the feed from the start, and a temporary holder would be thrown away.

### Task 10: Board additions

**Files:**
- Modify: `src/index.js` (`GET /api/board`)
- Test: `test/worker/index.test.js`

**Interfaces:**
- Produces, added to the response: `now`; `live_session: { season_id, episode, elapsed_secs, running_since, last_activity_at, adjust_secs } | null`; and `my_last_episode: number | null` on each season, the highest episode the caller's column has posted in or has a timer row for.

- [ ] **Step 1: Write the failing tests**

```js
describe('GET /api/board — the caller\'s place', () => {
    const board = async (email) => (await req('GET', '/api/board', { email })).json();
    const session = (user, season, episode, minutesAgo) => {
        const at = new Date(Date.now() - minutesAgo * 60_000).toISOString();
        return env.DB.prepare('INSERT INTO watch_sessions VALUES (?, ?, ?, 0, ?, ?)')
            .bind(user, season, episode, at, at)
            .run();
    };

    it('returns the most recently active live session with its correction', async () => {
        await session('user-bob', 1, 3, 60);
        await session('user-bob', 41, 2, 5);
        await env.DB.prepare(
            "INSERT INTO watch_offsets VALUES ('user-bob', 41, 2, -15, '2026-01-01T00:00:00.000Z')",
        ).run();
        const { live_session, now } = await board('carol@example.com');
        expect(live_session).toMatchObject({ season_id: 41, episode: 2, adjust_secs: -15 });
        expect(Date.parse(now)).not.toBeNaN();
    });

    it('leaves out a session idle for over three hours', async () => {
        await session('user-alice', 1, 3, 181);
        expect((await board('alice@example.com')).live_session).toBeNull();
    });

    it("tells nobody about anyone else's place", async () => {
        await session('user-bob', 1, 3, 5);
        for (const email of ['alice@example.com', 'stranger@example.com', undefined]) {
            const { live_session, seasons } = await board(email);
            expect(live_session).toBeNull();
            expect(seasons.every((s) => s.my_last_episode === null)).toBe(true);
        }
    });

    it('takes the highest episode posted in or timed', async () => {
        await session('user-alice', 1, 3, 600);
        await req('POST', '/api/seasons/1/episodes/5/posts', {
            body: { body: 'called it' },
            email: 'alice@example.com',
        });
        const { seasons } = await board('alice@example.com');
        expect(seasons.map((s) => [s.id, s.my_last_episode])).toEqual([[1, 5], [41, null]]);
    });
});
```

- [ ] **Step 2:** Run `npx vitest run test/worker/index.test.js`. Expected: FAIL on the missing fields.
- [ ] **Step 3:** Implement. Chain the caller's queries off `callerUser` inside the existing `Promise.all`, and use `sessionOffsetSecs` to decide what is live, not SQL.
- [ ] **Step 4:** Run the four checks. Expected: PASS. Commit `feat(api): return the caller's running timer and last episode with the board`.

### Task 11: Tabs and shell

**Files:**
- Create: `frontend/phone/phone-app.js`, `frontend/phone/shell.js`
- Modify: `frontend/routes.js`, `frontend/script.js`, `frontend/phone/model.js`, `frontend/icons.js`, `frontend/phone.css`
- Test: `test/frontend/routes.test.js`, `test/frontend/phone-model.test.js`

**Interfaces:**
- Produces: `parseRoute` and `resolveRoute` carry `tab: 'shows' | 'activity'` for `/shows` and `/activity`, whatever the letter case. `targetPath` returns the tab's address, `pageTitle` returns `Shows · TV Talk` and `Activity · TV Talk`, and `parentPath` of a show becomes `/shows`.
- Produces in `model.js`: `phoneScreen(target, onRoster) -> 'watch' | 'shows' | 'activity' | 'show' | 'season' | 'episode'`, `activeTab(screen) -> 'watch' | 'shows' | 'activity'`
- Produces: `PhoneApp`, which receives everything `App` holds. `Screen({ title, subtitle, onBack, menu, error, children })`. `TabBar({ active, unread })`, made of ordinary links.
- `App` keeps all board state and mutations and returns `PhoneApp` or today's markup.

- [ ] **Step 1: Write the failing tests**

```js
// routes.test.js. Also change parentPath's last row to ['/Survivor', '/shows'].
describe('tab addresses', () => {
    it.each(['/shows', '/activity'])('%s keeps its address', (path) =>
        expect(targetPath(resolve(path), shows, seasons)).toBe(path));

    it('leaves a show with a tab\'s name its own link', () => {
        expect(slugs('Shows', 'Activity')).toEqual(['Shows~1', 'Activity~2']);
        const list = withSlugs([{ id: 1, name: 'Shows' }]);
        expect(resolveRoute(parse('/Shows~1'), list, []).showId).toBe(1);
    });
});

// phone-model.test.js
describe('phoneScreen', () => {
    const at = (t) => ({ showId: null, seasonId: null, episode: null, ...t });
    it.each([
        [at({}), true, 'watch'],
        [at({}), false, 'shows'],
        [at({ tab: 'activity' }), true, 'activity'],
        [at({ tab: 'activity' }), false, 'shows'],
        [at({ tab: 'shows' }), true, 'shows'],
        [at({ showId: 1 }), true, 'show'],
        [at({ showId: 1, seasonId: 70 }), true, 'season'],
        [at({ showId: 1, seasonId: 70, episode: 3 }), false, 'episode'],
    ])('%o, on the roster %s: %s', (target, onRoster, screen) =>
        expect(phoneScreen(target, onRoster)).toBe(screen));
});
```

- [ ] **Step 2:** Run both files. Expected: FAIL.
- [ ] **Step 3:** Implement the pure parts. `activeTab` returns `shows` for a show or season.
- [ ] **Step 4: Shell.** The tab bar is Watch, Shows, Activity with the unread badge, its background running to the screen edge and its links above the safe-area inset. It is hidden on the episode screen and for anyone off the roster, who sees the existing read-only notice. Headers and content are centred at 760px. Each screen scrolls inside itself.
- [ ] **Step 5: Slides.** A screen opened by a tap slides in from the right, and the back arrow slides from the left. Tab switches, `popstate` that the back arrow did not cause, and reduced motion do not slide. Use a CSS animation with no fill mode: a lasting transform would trap `position: fixed` sheets.
- [ ] **Step 6: Contents for now.** Shows and show hold today's `Board`; Season keeps `SeasonPage`, with its old back link and the old `Header` hidden. On phones "All shows" goes to `/shows`, not `/`. Watch shows today's `NowWatching` until Task 12. The Shows header ⋯ holds the light/dark switch.
- [ ] **Step 7:** Run the four checks. Desktop at `/shows` and `/activity` shows the board. Commit `feat(frontend): add tabs to the phone layout`.

### Task 12: Watch

**Files:**
- Create: `frontend/phone/watch-screen.js`
- Modify: `frontend/script.js`, `frontend/phone/model.js`, `frontend/phone/phone-app.js`, `frontend/phone.css`
- Test: `test/frontend/phone-model.test.js`

**Interfaces:**
- Consumes: `live_session`, `my_last_episode`, `now` (Task 10); `useClock` (Task 3); `Sheet` (Task 9).
- Produces: `watchContents({ me, shows, seasons, liveSession, nowMs }) -> { live, current, addable }`. `live` is `{ show, season, episode } | null`, `current` is `[{ show, season, startAt }]`, `addable` is `show[]`: shows with no current pick and at least one `selectableSeasons` entry.
- `App` keeps `liveSession` and `serverSkewMs` from the board, using `withServerSkew`.

- [ ] **Step 1: Write the failing test**

```js
describe('watchContents', () => {
    const shows = [{ id: 1, name: 'Survivor' }, { id: 2, name: 'The Traitors' }];
    const seasons = [
        { id: 70, show_id: 1, number: 47, episode_count: 5, watched_by: [], my_last_episode: 9 },
        { id: 80, show_id: 2, number: 2, episode_count: 12, watched_by: [], my_last_episode: null },
    ];
    const me = { id: 'a', currently_watching: { 1: 70 } };
    const nowMs = Date.parse('2026-01-01T03:00:00.000Z');
    const liveSession = {
        season_id: 80, episode: 4, elapsed_secs: 0, running_since: null,
        last_activity_at: '2026-01-01T00:00:00.000Z', adjust_secs: 0,
    };
    const contents = (over) =>
        watchContents({ me, shows, seasons, liveSession, nowMs, ...over });

    it('finds the running episode, whether or not its season is a current pick', () =>
        expect(contents().live).toEqual({ show: shows[1], season: seasons[1], episode: 4 }));

    it('drops it once three idle hours have passed', () =>
        expect(contents({ nowMs: nowMs + 1000 }).live).toBeNull());

    it('starts the row within the season, however long the season is now', () =>
        expect(contents().current).toEqual([{ show: shows[0], season: seasons[0], startAt: 5 }]));

    it('starts at episode 1 with nothing posted or timed', () =>
        expect(contents({ me: { id: 'a', currently_watching: { 2: 80 } } }).current[0].startAt).toBe(1));

    it('offers only shows without a pick', () =>
        expect(contents().addable).toEqual([shows[1]]));
});
```

- [ ] **Step 2:** Run it. Expected: FAIL, `watchContents` is not a function.
- [ ] **Step 3:** Implement it.
- [ ] **Step 4: Screen.** The live card shows show, season, episode, the clock from `useClock`, "Paused" when paused, and **Back to episode**. It re-renders each minute while paused, so an expired one goes away. Season cards have a sideways row of episode links that starts scrolled to `startAt`, **All**, and **Change**. Change opens a sheet of `selectableSeasons` plus "Not watching". "Watch another show" opens a sheet of `addable`, then that show's seasons. With no picks, the screen is "What are you watching?" and that button. Changes go through the existing `setCurrentlyWatching`.
- [ ] **Step 5:** `App` refetches the board when leaving a season, which is what fills the live card on the way back from an episode: check it does. Run the four checks. Commit `feat(frontend): open on what you're watching`.

### Task 13: Activity

**Files:**
- Create: `frontend/feed-opening.js`, `frontend/phone/activity-screen.js`
- Modify: `frontend/phone/phone-app.js`, `frontend/phone.css`, `README.md`, `frontend/AGENTS.md`
- Test: `test/frontend/feed-opening.test.js`

**Interfaces:**
- Consumes: `useFeed`, `FeedList` (Task 4). `PhoneApp` calls `useFeed({ enabled: onRoster })` once, for the badge and this screen.
- Produces: `createFeedOpening() -> { open(currentData), receive(data) -> { shown, stamp } }`. `open` waits for a response newer than `currentData`; `receive` says what to show and whether to call `markSeen` now.

- [ ] **Step 1: Write the failing test**

```js
describe('createFeedOpening', () => {
    const old = { events: ['old'] };
    const fresh = { events: ['fresh'] };
    const later = { events: ['later'] };

    it('shows what it has, unstamped, until the fresh list arrives', () => {
        const opening = createFeedOpening();
        opening.open(old);
        expect(opening.receive(old)).toEqual({ shown: old, stamp: false });
        expect(opening.receive(fresh)).toEqual({ shown: fresh, stamp: true });
    });

    it('stamps once per opening and holds the marks against later refetches', () => {
        const opening = createFeedOpening();
        opening.open(null);
        opening.receive(fresh);
        expect(opening.receive(fresh)).toEqual({ shown: fresh, stamp: false });
        expect(opening.receive(later)).toEqual({ shown: fresh, stamp: false });
    });

    it('takes the next list when opened again', () => {
        const opening = createFeedOpening();
        opening.open(null);
        opening.receive(fresh);
        opening.open(fresh);
        expect(opening.receive(later)).toEqual({ shown: later, stamp: true });
    });
});
```

- [ ] **Step 2:** Run it. Expected: FAIL, module not found.
- [ ] **Step 3:** Implement. Mounting the screen, and `visibilitychange` to visible while it shows, each call `open` and then `refresh`. A failed refresh leaves the list and stamps nothing. Empty reads "Nothing new yet."
- [ ] **Step 4:** Update README for tabs and Watch, `frontend/AGENTS.md` for tab addresses, the no-fill-mode slide rule and what counts as an opening, and root `AGENTS.md` for the two API additions (the timer read is deliberately not activity).
- [ ] **Step 5:** Run the four checks, compare desktop with the baseline, and walk the tabs at all three sizes, on and off the roster. Commit `feat(frontend): add the activity tab`.

---

# Pull request 4: Shows, show and Season screens

### Task 14: Shows and show

**Files:**
- Create: `frontend/phone/shows-screen.js`
- Modify: `frontend/phone/model.js`, `frontend/phone/phone-app.js`, `frontend/phone.css`
- Test: `test/frontend/phone-model.test.js`

**Interfaces:**
- Produces: `showsSections({ shows, seasons, users, sortMode }) -> [{ show, seasons, total }]`, where `seasons` is the show's only season or those someone is watching now, and `total` counts them all.
- Produces: `seasonSummary(season, users, meId) -> { watching: string[], seen, of, complete }`, with "You" first in `watching`.
- `sortMode` (`'season' | 'seen'`) lives in `PhoneApp`, so it survives moving between screens.

- [ ] **Step 1: Write the failing test**

```js
describe('showsSections', () => {
    const shows = [{ id: 1, name: 'Survivor' }, { id: 2, name: 'The Traitors' }, { id: 3, name: 'Alone' }];
    const s = (id, show_id, number, watched_by = []) => ({ id, show_id, number, watched_by });
    const seasons = [s(70, 1, 46), s(71, 1, 47), s(80, 2, 2, ['a', 'b']), s(90, 3, 1), s(91, 3, 2)];
    const users = [
        { id: 'a', name: 'Alice', currently_watching: { 1: 71 } },
        { id: 'b', name: 'Bob & Carol', currently_watching: { 1: 71 } },
    ];
    const ids = (sections) => sections.map((x) => [x.show.name, x.seasons.map((y) => y.id), x.total]);

    it('lists only what someone is watching, and finished shows last', () =>
        expect(ids(showsSections({ shows, seasons, users, sortMode: 'season' }))).toEqual([
            ['Alone', [], 2],
            ['Survivor', [71], 2],
            ['The Traitors', [80], 1],
        ]));

    it('summarises a season', () => {
        expect(seasonSummary(seasons[1], users, 'b')).toEqual({
            watching: ['You', 'Alice'], seen: 0, of: 2, complete: false,
        });
        expect(seasonSummary(seasons[2], users, 'b').complete).toBe(true);
    });
});
```

- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Implement, ordering sections with `collapseShows` and then `sortSeasons` or `sortBySeenCount`.
- [ ] **Step 4: Screens.** A row shows the season, subtitle, "▶ You, Alice", note count and "3 of 5 seen", and links to the season. Each show with more than one season ends with **All N seasons**. The show screen lists every season in the chosen order with complete ones grayed. The ⋯ sheet on both holds sort order, Add season (roster only) and the light/dark switch. Add season opens `AddSeasonForm` in a sheet, then goes to that show, following `Board`'s existing `onDone`, which only moves on if the person has not gone elsewhere.
- [ ] **Step 5:** Run the four checks. Commit `feat(frontend): list shows and seasons on phones`.

### Task 15: Season

**Files:**
- Create: `frontend/phone/season-screen.js`
- Modify: `frontend/phone/episode-screen.js` (`PhoneSeason`), `frontend/phone/phone-app.js`, `frontend/use-season.js`, `frontend/discussion.js`, `frontend/phone.css`

**Interfaces:**
- Consumes: `useSeason`, the board's `users` and `toggle(season, checked)`, `skipLabel`, `Sheet`.
- Produces: `SeasonScreen({ season, boardSeason, users, meId, onToggleWatched, onBack })`. `useSeason` also returns `refresh`.

- [ ] **Step 1:** Implement. One row per column with a switch, yours first and the only one enabled, and "▶" beside anyone on this season. Then one link per episode: number, note count, other authors, 🔒 when locked, and `skipLabel`. The ⋯ sheet holds Edit season (roster only), which opens `EditSeasonForm` in a sheet, and the outside link labelled with `linkLabel`.
- [ ] **Step 2:** Marking a season seen opens every episode in it, and unmarking locks them again, so `onToggleWatched` waits for the board's `toggle` and then calls the season's `refresh`.
- [ ] **Step 3:** Remove the phone branch from `SeasonPage`, which is now desktop only.
- [ ] **Step 4:** Run the four checks. Check that marking and unmarking changes the locks at once, and that a failed change puts the switch back and shows the banner. Commit `feat(frontend): add a season screen for phones`.

### Task 16: Pull to refresh

**Files:**
- Create: `frontend/phone/use-pull.js`
- Modify: `frontend/phone/model.js`, `frontend/phone/shell.js`, the Watch, Shows, Season and Activity screens
- Test: `test/frontend/phone-model.test.js`

**Interfaces:**
- Produces: `pullState({ startTop, dx, dy }) -> { distance, armed }`; `Screen` takes an optional `onRefresh() -> Promise`.

- [ ] **Step 1: Write the failing test**

```js
describe('pullState', () => {
    it.each([
        [{ startTop: 0, dx: 0, dy: 60 }, { distance: 30, armed: false }],
        [{ startTop: 0, dx: 0, dy: 128 }, { distance: 64, armed: true }],
        [{ startTop: 0, dx: 0, dy: 900 }, { distance: 96, armed: true }],
        [{ startTop: 40, dx: 0, dy: 200 }, { distance: 0, armed: false }],
        [{ startTop: 0, dx: 0, dy: -50 }, { distance: 0, armed: false }],
        [{ startTop: 0, dx: 90, dy: 80 }, { distance: 0, armed: false }], // the episode row
    ])('%o', (pull, state) => expect(pullState(pull)).toEqual(state));
});
```

- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Implement. Pull at half the finger's distance, capped at 96px, armed from 64px. The spinner stays until `onRefresh` settles; a failure shows the banner. Attach `touchmove` as non-passive. Move only the spinner and the space above the list, never a transform on an ancestor of a sheet.
- [ ] **Step 4:** Wire it up: Watch, Shows and show refetch the board; Season refetches the season and the board; Activity starts a new opening. The episode screen does not take it. Run the four checks. Commit `feat(frontend): pull down to refresh on phones`.

### Task 17: Clean up and check

**Files:**
- Modify: `frontend/styles.css`, `frontend/board.js`, `README.md`, `AGENTS.md`, `frontend/AGENTS.md`

- [ ] **Step 1:** In `styles.css`, delete phone rules for things phones no longer render: the board table, Now Watching strip, board controls, feed panel, and season and episode cards. Search every class for uses in `frontend/` first. Keep rules shared with the note menu, forms and dialogs. In `board.js`, remove phone-only markup such as `abbreviateName` headers only if no desktop rule uses it.
- [ ] **Step 2:** Make README and both `AGENTS.md` files describe the finished phone layout, and drop gotchas about removed markup.
- [ ] **Step 3:** Run the four checks. Compare desktop with the baseline one last time, and walk every phone screen in emulation at all three sizes, light and dark, on and off the roster.
- [ ] **Step 4:** Commit `refactor(frontend): drop phone styles for the desktop board`.
- [ ] **Step 5:** Give the owner this checklist, to run on an iPhone and an iPad, installed and in Safari, against local dev. Serve it with `node build.js --watch` and `npx wrangler dev --ip 0.0.0.0`.
  1. Post three notes in a row: the keyboard stays up and the box never moves behind it.
  2. Tap the clock with the keyboard up: it pauses and the keyboard stays.
  3. Turn the device mid-sentence, then leave the episode and return: the text is still there.
  4. Swipe from the left edge: one slide, landing on the previous screen.
  5. Tap along the bottom edge: the tabs respond and nothing sits under the swipe bar.
  6. Two phones on one column: pause, skip and stop on one show on the other within about 10 seconds.
  7. Leave the app for a few minutes and reopen it: the clock is right.
