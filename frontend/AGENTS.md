# Frontend

Conventions and gotchas for the Preact frontend under `frontend/`. Split out of the root `AGENTS.md` so it loads
only when working on these files. There is no DOM test suite: put any decision worth testing in a pure module
(`utils.js`, `routes.js`, `refresh-guard.js`, `submit-guard.js`) and keep components as wiring.

## Requests and races

- **Optimistic mutations race the focus refetch.** Every fetch in `App` and `useSeason` goes through
  `useRefreshGuard`: only the newest fetch may apply, and a refresh asked for mid-mutation waits for the last
  mutation to settle. Keep the rules in `createRefreshGuard`, not the hook.
- **Every `api()` request carries a timeout, and `REQUEST_TIMEOUT_MS` is a bug fix, not tuning.** A phone suspending a
  backgrounded page can leave a fetch that never settles, and an in-memory guard (`useSubmitGuard`'s `busy`,
  `useRefreshGuard`'s in-flight count) waiting on it then locks the form forever. **An in-memory guard is a one-way
  door unless the request it waits on is guaranteed to settle** — ask that of any new await around a network call.
  The timeout is generous because a retried request the server already received posts twice.
- **`api()` sends `redirect: 'manual'`** so an expired Access session is legible: followed, Access's login redirect
  fails like being offline. An opaque redirect or a 401 means signed out; a 403 is deliberately excluded, since
  that one is ours. The message names reopening the app, because a home-screen app has no reload button.
- **Add, edit and move forms are not optimistic**: new rows need the server's id, and server validation (duplicate
  names, the episode-count shrink guard) can refuse what the client can't predict. Where a form makes two requests,
  a half-success must leave the form retryable without repeating the half that saved — a created show switches the
  picker onto itself; a saved show leaves only the season fields to resend.
- **Moving notes refetches outside `beginMutation`/`endMutation`**, which would queue the fetch and close the dialog
  over notes that had not moved yet.
- **`POST /api/feed/seen` must send `Content-Type: application/json` and a `{}` body** — the route rejects a request
  without them as a CSRF guard (see `src/index.js`). Skip the call while the feed has never loaded, or it marks unseen
  items seen before they were shown.
- **Reactions send an explicit `on` and offsets an absolute total**, computed from what the server last said, so a
  double tap or retry can't desync.
- **The timer check (`useTimerSync`) has a second refresh guard.** On the season's own, starting a check would discard a
  full refresh in flight. Mutations count on both, so a check under way when someone taps Skip cannot undo the tap. It
  reads the timer alone, never notes, so nothing anyone wrote appears mid-show because of it.

## Phone screens

- `App` picks `phone/` or the desktop components with `useIsPhone`. Both draw from the same hooks (`useSeason`,
  `useEpisode`, `useWatchTimer`, `useFeed`), which is where behaviour belongs; a rule written in one layout is a bug in
  the other. What a phone screen decides goes in `phone/model.js`.
- **Phone drafts live in a module-level store (`drafts.js`), not a component**, because a post can finish after its
  screen has closed. Held in state, the text would be back in the box, already posted, when the person returned. The
  submit guard lives there too, so returning mid-post cannot send it twice.
- **iOS does not shrink the page for its keyboard**; `useKeyboard` sizes the episode screen to `visualViewport` instead.
  Desktop Chrome's device emulation shows no keyboard, so only a real device tests it.
- **No transform, and no animation fill mode, on anything that contains a sheet.** Sheets and the note menu are
  `position: fixed` inside the screen, and a transformed ancestor becomes what they are fixed to. A stacking context on
  the note list would likewise trap the note menu under the note box.
- Screens slide only for a tapped link or the app's own back arrow (`slideFor`). An iOS edge swipe has already moved the
  page by the time `popstate` fires, and sliding again would play it twice.
- **An Activity opening marks read only a response fetched since it opened** (`feed-opening.js`). Switching to the tab,
  returning to the app with it showing, and pulling to refresh are each an opening; stamping the list already in hand
  would clear notes nobody was shown.
- **A change can outlive its season screen**: swiping back mid-post is ordinary. `useSeason` hands the outcome to
  `onSettledAway` once it has closed, because an error set on a closed screen is an error nobody sees.
- Safari has no scroll anchoring, so the episode list holds the reader's place itself (`placeShift`) with the browser's
  turned off. Chrome would otherwise hide a regression.
- Pulling to refresh opens a gap above the list instead of moving the list, for the same reason. The episode screen does
  not take the gesture: a pull there is someone scrolling back through notes.
- Marking a season seen waits for the board's write and then refetches the season, because it unlocks every episode and
  only the server's answer carries the notes.
- Controls beside the note box call `preventDefault` on `mousedown` and are never `disabled`: either way a tap would take
  focus from the box, and the keyboard with it.

## Spoilers

- **Expanding and revealing are separate handlers (`onToggle` vs `onReveal`) and must stay that way.** Arriving from
  a feed line expands a board but must never reveal it: Hide re-locks but cannot unsee. `reveal` in `use-season.js`
  should have exactly one call site per layout, on the button that says Show.
- Statuses and authors render on a locked board; the server sends them outside the gate on purpose.
- `reply_to` may be `{ id, locked: true }`, which never carries a body. A 404 on posting a reply means the parent was
  deleted and will never come back, so `replyTargetGone` drops the chip instead of wedging the compose box.

## State ownership

- `replyTo`, `editingId` and `menuFor` live in `useEpisode` and the draft it is given: episode-scoped, one at a time per
  board, and never following you to another episode. Clear them with functional updates keyed on the id, so a late response can't
  close a chip or editor raised on a different note.
- `SeasonView` renders errors as a banner **above** the view. Never early-return on `error`: it would unmount the open
  episode and unposted text on a transient failure.
- `FeedPanel` snapshots the data it opened with, so a refetch landing while it is open can't clear the unread marks
  out from under the reader. `null` means still loading, not empty.
- Menus and panels split into an always-rendered trigger and a panel that mounts only while open (`PostMenu` /
  `PostMenuPanel`, `FeedBell` / `FeedPanel`), so a board of fifty notes carries one Escape listener, not fifty.
- The watch-timer nudges keep their own optimistic total with a sequence counter, because the `adjustSecs` prop is
  two round trips behind and responses can land out of order. `settledAdjust` restores from the last value known to
  be stored, not the prop captured at tap time. The ± panel shows Skip while a session is live and Correct when none
  is, so the wrong mode is never one tap from the right one.

## Routing

- URLs name shows by slug and seasons by number, never by id. `App` resolves a route against the board **once** and
  holds the ids, so a rename in a refetch can't unmount an open season and the text being typed in it.
- `/shows` and `/activity` are the phone layout's tabs, and `/` is Watch there. On a desktop all three are the board, so a
  link sent from a phone works anywhere. The names are reserved: a show called "Shows" gets a suffixed slug.
- Phone screens scroll inside themselves, so the browser restores nothing on Back; `Screen` remembers each history
  entry's position itself.
- Asset URLs in `index.html` must be absolute: the shell is served at every depth.
- Scrolling to an episode on arrival waits on `loading`, not `data`: they land in separate renders, and keyed on
  `data` alone the effect ran against a document with no episode cards and never ran again. The decision is
  `shouldScrollToEpisode`, kept out of the effect so it can be tested.
- A `NowWatching` jump to a season folded inside a collapsed show opens the show first and carries the season to the
  next render through `pendingJump`.

## Text boxes

- **Never disable a focused textarea while posting**: on a phone that tears down the keyboard. `busy` gates submit
  instead, and success clears only the text that posted, compared against the **raw** box contents (phones leave a
  trailing space).
- Both boxes autosize through CSS alone: an invisible `::after` replica shares the textarea's grid cell. Every
  property that decides where a line breaks belongs on the `.post-input, .post-input-wrap::after` pair, never the
  textarea alone. The replica's trailing space and the doubled `max-height` are load-bearing. **Do not reintroduce
  a measure-by-collapsing autosizer** — on iOS it shook the page on every keystroke.
- Text controls are at least 16px on phones, since Safari zooms in on focusing anything smaller and never zooms out.
- The iOS Previous/Next/Done bar belongs to the keyboard; nothing a page does can hide it.

## CSS and layout

- Theming is `light-dark()` only. **No component reads the theme to draw an icon** — if dark mode needs more presence,
  move the colour, not the shape. The light/dark switch picking sun or moon is the one exception.
- `icons.js` is the only icon system. A button hosting a `.bi` needs its own `font-size`, because `.bi` sizes in `em`
  and buttons don't inherit the page font.
- The phone layout applies to a finger at any size (`pointer: coarse`) or a window of 640px or less. The query is written
  out in both `layout.js` and `styles.css`. The block that uses it in `styles.css` covers only what both layouts draw
  (notes, their menu, forms, the activity list); keep it after every base rule it overrides, since media queries add no
  specificity. Everything only a phone draws is in `phone.css`. Every `:hover` sits behind `@media (hover: hover)`.
- Nothing on the bottom edge of a phone sheet should be tappable: while iOS Safari's toolbar is collapsed, that strip
  belongs to Safari. That is why sheet close buttons sit top-right and `.post-menu` keeps its bottom padding —
  keep it on the menu, not the last item.
- Rows that show and hide a control must not move the controls around it: `.episode-actions` pins its height and
  wraps in reverse, and the timer's Reset leads its right-aligned row.
- Anything that destroys what cannot be got back asks through `ConfirmButton`, never a native `confirm()`: the label
  becomes a question in place, so nothing around it moves.
- On screen, "Skip" means the watch timer and "Won't watch" means an episode status, which the code and API call
  `skipping`.
- The note meta line is two fixed-width gutters so every body lines up; nothing optional may join it (`· edited`
  trails the body instead).
- `row-flash` animates `box-shadow`, not `background-color`, because the cells it crosses have different backgrounds.
- Author stripe colours are spread around the hue wheel so all six are distinguishable at 3px; change a value, not
  the scheme.
- Menus are deliberately not `role="menu"`, which promises arrow-key roving they don't implement. Focus on open goes
  to the first action, not the close button.
- The emoji picker filters `emoji-data.json` through `isReactionEmoji` **at load**, so the engine deciding is the
  engine rendering. Off-screen groups rely on `content-visibility: auto`; don't add a windowing library.
- The manifest link's `crossorigin="use-credentials"` is load-bearing behind Access. There is deliberately no service
  worker (a cached board is a stale board).
- `viewport-fit=cover` lets the page run under the notch and the home indicator, so anything pinned to a screen edge pads
  itself with `env(safe-area-inset-*)`.
