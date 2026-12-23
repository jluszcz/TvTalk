# Phone interface: design

Items marked **(call)** are the author's proposals. Everything else was decided by the project owner or
follows from how the app works.

## Intent

On a phone, TV Talk is a scaled-down desktop page. The owner wants it to feel like a mobile app. The main thing people do
on a phone is **add comments in real time while watching a show**, so the design starts from that moment: phone in one hand, TV
on, a note to get down before it passes. The long-term home is an app installed to the iOS home screen.

### Goals

- Writing a note mid-episode takes as little attention as possible: the clock and note box are always in place.
- Opening the app during an episode puts you one tap from that episode.
- It behaves like an app: tabs, full screens, back controls, sheets.
- Everything a phone user can do today is still possible.

### Non-goals

- Changing how the desktop looks or behaves.
- Offline use, a service worker, push notifications, or an app-store app.
- Keeping the phone's screen awake while a timer runs.

### Failure, even if it works

- Someone sees another person's notes without choosing to.
- Typed text is lost, or the keyboard closes between notes.
- The clock and the time stamped on a note disagree.
- The page jumps or shakes while typing.

## Approaches

1. **Separate phone screens over shared logic. Chosen.** Phones get their own screens; loading, mutations, timer and spoiler
   rules are shared. Live commenting needs a screen shaped around clock, note box and keyboard. Costs: two layouts to
   maintain, and the timer logic must first be separated from its current display.
2. **Restyle the current page with CSS.** Least code, but tabs, a full-screen episode and a table that becomes a list all fight
   the desktop structure, so it would still feel scaled down.
3. **One app-style design for every device.** Nothing duplicated, but loses the side-by-side table on wide screens, and
   changes desktop, which was not asked for.

## Constraints

- **Desktop is unchanged; phones and tablets get the new layout.** "Phone" in this document means both. The new layout applies when the
  main pointer is a finger (`pointer: coarse`), at any size or orientation, or when the window is at most 640px wide. Turning a
  device therefore never switches layouts. Laptops with a touchscreen stay on desktop.
- **On a tablet it is the same single-column layout,** centred and capped at the page's current 760px width, with bars and backgrounds running
  the full width. Sheets are capped and centred too. There is no side-by-side tablet view. **(call)**
- **Design for the installed app; stay usable in a Safari tab.** With Safari's toolbar collapsed, the first tap on the bottom
  bar may only bring the toolbar back. That is accepted.
- **The bottom swipe area stays clear.** Bars run to the screen edge, their controls sit above
  `env(safe-area-inset-bottom)`. This needs `viewport-fit=cover`, which the project currently avoids, so the top and side insets and
  every existing bottom sheet must be padded for it too.
- **iOS does not shrink the page for the keyboard.** The episode screen must follow `visualViewport`, or the note box ends up
  behind the keyboard.
- The conventions in both `AGENTS.md` files hold, notably: expanding is never revealing, focused textareas are never disabled, text
  controls are at least 16px, every fetch goes through `useRefreshGuard`, destructive actions use `ConfirmButton`, and no measuring autosizer.

## Screens

### Navigation

Three tabs along the bottom: **Watch**, **Shows**, **Activity**, the last with the unread badge. Season and episode screens
have a back arrow; the episode screen hides the tab bar.

| Address | Phone | Desktop |
| --- | --- | --- |
| `/` | Watch | Board |
| `/shows` | Shows | Board |
| `/activity` | Activity | Board |
| `/Survivor` | That show's seasons | Board filtered to it |
| `/Survivor/51` | Season screen | Season page |
| `/Survivor/51/10` | Episode screen | Season page, episode open |

- `shows` and `activity` become reserved slugs, as `api` is. **(call)**
- On a phone, opening an episode adds a history entry, so back returns to where you were. Desktop keeps replacing it.
- The back arrow returns to the previous in-app screen, or to the parent (episode, season, show, Shows) when you arrived by a direct
  link. The iOS edge swipe does the same through history.
- Screens slide on taps, not on an edge swipe, which iOS already animates. No sliding under reduced motion. **(call)**
- Someone not on the roster gets Shows only, with no tab bar and today's read-only notice; `/` shows them Shows. **(call)**

### Episode screen

Top to bottom:

```
 ‹  Episode 4                 ⋯
    Survivor · Season 47
            23:13
   −1m  −15s   ⏸   +15s  +1m
 ---------------------------------
   🔒 7 notes from Frank, Grace · Show
   11:42  No way that alliance lasts
   19:05  Called it!
 ---------------------------------
 ( Write a note…             ) ( ↑ )
        [ swipe area ]
```

- **Clock states**
  - *No timer:* a large **Start watching** button in the clock's place. Below it, when you have notes here or a correction is
    already set, the existing correction controls, labelled as moving notes already posted.
  - *Running:* clock, pause, and the four skip buttons.
  - *Paused:* the same, visibly paused, with resume.
  - *Expired* (three idle hours): "Timer expired" above the no-timer state.
- **Keyboard open:** the clock shrinks and the skip buttons hide. Tapping the clock pauses or resumes, with the keyboard open or
  closed. Tapping the clock or send must not close the keyboard. The note box sits directly above the keyboard.
- **Posting:** the keyboard stays up and the posted note is scrolled into view, wherever its time places it. Opening the
  screen starts at the end of the list. A refetch does not move the reader.
- **Shared timers stay in sync.** Two people sharing a column may watch together on separate phones. While the episode screen is visible
  with a live timer, it checks the timer about every 10 seconds, so a pause, skip, restart or stop on one phone shows on the other.
  The check covers the timer alone, never notes, so nobody's notes appear mid-show because of it. It must not overwrite a tap still being
  saved, and a failed check is silent. A phone with no live timer picks up one started elsewhere on focus or after posting. **(call)**
- **Others' notes** stay hidden behind a line giving how many and who, with **Show**. Arriving never reveals.
- **⋯ sheet:** Restart, Stop, Won't watch, Move comments, Hide discussion; each appears only when it applies today. Restart and Stop ask first.
- **Notes** keep their existing content and ⋯ menu: reply, edit, delete, react. The reply chip sits above the note box.
- **Drafts:** unsent text survives rotating the phone and leaving the episode, until the app is reloaded. **(call)**
- Someone not on the roster sees no clock and no note box.

### Watch

- **Running or paused episode:** a card with show, season, episode, live clock and **Back to episode**. If several timers are live, the
  most recently active one shows. Couples share a timer, as today.
- **Your current seasons:** one card per show you have a current season in, with a sideways-scrolling row of episode numbers and
  **All**, which opens the season. The row starts at the last episode your column posted in or timed. **(call)**
- **Choosing seasons:** a **Change** control on each card and a "Watch another show" row open a sheet offering the same choices as
  today's Now Watching pickers, including "not watching". With nothing current, the screen is that prompt. **(call)**

### Shows

- One section per show, listing the seasons someone is currently watching, then **All N seasons**, which opens the show. A show with one
  season lists it directly. This avoids fifty Survivor rows. **(call)**
- Each row has the season, who is watching it now, note count, and how many columns have seen it. The show screen lists every season, with
  fully seen ones grayed and last, as on the board.
- A header ⋯ holds sort order, Add season and the light/dark switch. **(call)**

### Season

Replaces the inline-expanding page on phones:

- Who has seen it, one row per column, with only yours switchable, and who is watching it now.
- One row per episode: number, note count, who wrote, lock, and Won't watch. Tapping opens the episode screen.
- A header ⋯ holds Edit season and the season's outside link.

### Activity

The feed as a full screen, following the existing rules: unread marks hold while it is open, and opening it marks everything seen only once it has loaded.
Tapping a line opens the episode without revealing it.

Switching to the tab, pulling to refresh, and returning to the app with the tab showing each count as a new opening: the list is replaced by
the fresh response, earlier marks clear, and what is new is marked and then recorded as seen. If that fetch fails, the old
list stays and nothing is recorded. **(call)**

### Everywhere

- Errors are a banner under the header, never replacing the screen.
- Pull down to refresh on Watch, Shows, Season and Activity. The installed app has no reload button. The episode screen refreshes on
  focus and after each post, as today, and does not take the gesture. **(call)**

## API additions

`GET /api/board` also returns, for the caller only:

- the most recently active live session, with season, episode, session fields and that episode's correction, or `null`;
- per season, the last episode the caller's column posted in or timed, or `null`;
- the server's time, used for clock skew as the discussion response does.

A new read-only route returns the caller's timer for one episode: session fields, correction, and server time. It checks the caller before
the episode, like every episode route, and does not count as activity, so an open screen cannot keep an abandoned timer from expiring.

The displayed clock uses `sessionOffsetSecs` in `shared/session.js`. No migration is needed.

## Shared logic

Before any phone screen exists, these move out of their components with no visible change:

- season loading and every discussion mutation, from `SeasonView`;
- reply, edit and draft state, from `EpisodeBoard` and `PostForm`;
- timer state, including pending skip and correction handling, from `WatchTimer`;
- feed loading and marking seen, from `FeedBell`.

The ordering and optimistic rules in the timer are bug fixes with comments explaining them. They move as they are.

## Delivery

Four stacked pull requests, built in one go without stopping for a trial between them. Each still works on its own:

1. **Shared logic.** No visible change.
2. **Episode screen.** On phones, tapping an episode opens it; the rest stays as it is. Includes the safe-area and keyboard work,
   and the timer route with its syncing.
3. **Tabs and Watch,** with the `/api/board` addition. Shows and Activity tabs work from the start, holding the existing board and feed.
4. **Shows, show, season and Activity screens.** Removes phone styling the table no longer needs.

Each updates README and `AGENTS.md` where they describe what changed.

## Testing

- There is no DOM test suite. Decisions go in pure modules with tests: addresses, which layout applies, back targets, clock state,
  which ⋯ items show, Watch and Shows contents.
- The API additions get Worker tests: caller only, stale sessions excluded, off-roster callers, and reading a timer not extending it.
- By hand on an iPhone and an iPad, installed and in Safari, against local dev: keyboard opening, posting several notes in a row, rotation, edge swipe,
  bottom taps, light and dark, and two phones sharing one timer. Not against a preview, which writes to the production database.
- Desktop compared before and after each pull request.

## Left to the builder

File layout, hook boundaries, how sliding and pull-to-refresh are implemented, exact sizes, icons and wording.
