import { h } from 'preact';
import { useState, useEffect, useCallback, useRef } from 'preact/hooks';
import htm from 'htm';
import { useFeed } from './use-feed.js';
import { relativeTime, feedLine } from './utils.js';
import { seasonPath } from './routes.js';
import { Icon } from './icons.js';

const html = htm.bind(h);

// A feed line can name a show added or renamed since the board was fetched, which
// has no slug here yet, so it falls back to the id-based address.
function eventPath(event, shows) {
    const show = shows.find((s) => s.name === event.show_name);
    return show
        ? seasonPath(show, event.season_number, event.episode)
        : `/#/season/${event.season_id}/episode/${event.episode}`;
}

// The lines themselves, newest first, each linking to its episode.
export function FeedList({ events, shows, nowMs, onChoose }) {
    return html`
        <ul class="feed-list">
            ${events.map(
                (event) => html`
                    <li
                        key=${`${event.season_id}-${event.episode}-${event.at}-${event.author_name}`}
                    >
                        <a
                            class=${'feed-item' + (event.unread ? ' unread' : '')}
                            href=${eventPath(event, shows)}
                            onClick=${onChoose}
                        >
                            <span class="feed-text">${feedLine(event)}</span>
                            <span class="feed-when">${relativeTime(event.at, nowMs)}</span>
                        </a>
                    </li>
                `,
            )}
        </ul>
    `;
}

// The panel: the scrim, the list, and the phone layout's close button. Split
// out of FeedBell so its Escape listener and its scrim are subscribed only
// while it is open — the same split PostMenu/PostMenuPanel draws, for the same
// reason.
//
// `onDismiss` (Escape, the scrim, the close button) hands focus back to the
// bell; `onClose` (choosing a feed line) does not, matching PostMenu's items —
// a feed line navigates away, so there is nowhere for focus to usefully return
// to.
function FeedPanel({ data, shows, error, onClose, onDismiss }) {
    const panelRef = useRef(null);

    useEffect(() => {
        const handler = (e) => {
            if (e.key === 'Escape') onDismiss();
        };
        document.addEventListener('keydown', handler);
        return () => document.removeEventListener('keydown', handler);
    }, [onDismiss]);

    // What the panel opened with, frozen for as long as it stays open — not a
    // read of the live `data` prop, which FeedBell can replace out from under
    // it. `data` is shared with the badge, and useRefreshGuard can run a
    // queued refetch (beginMutation/endMutation in openPanel below) while the
    // panel is still on screen; applying that response here would re-render
    // the open list with every `unread` mark cleared, mid-read. The spec's
    // rule is that a mark holds until the *next* fetch, not until whichever
    // fetch happens to land while the panel is open, so the panel has to keep
    // looking at the response it was opened with. FeedPanel mounts fresh each
    // time the panel opens, so the snapshot naturally refreshes on the next
    // open.
    //
    // Not a bare useState initialiser, though: the panel can open before the
    // first fetch has ever resolved, and an initialiser runs once, on mount.
    // Freezing `null` there left the panel on "Loading…" for as long as it
    // stayed open — the response arriving was just a new prop into an
    // already-mounted component, and only closing and reopening it recovered.
    // So adopt the first non-null response, and only that one: once the
    // snapshot holds something, this stops firing and a later refetch still
    // cannot clear the marks out from under a reader.
    const [snapshot, setSnapshot] = useState(() => data);
    useEffect(() => {
        if (snapshot == null && data != null) setSnapshot(data);
    }, [snapshot, data]);

    // Focus the first real item, not the first button: .feed-close leads in
    // DOM order (it's the sheet's top-right corner), so a selector list that
    // included it would win here the same way PostMenuPanel's focus effect
    // documents avoiding for '.post-menu-close'. It's also display: none on a
    // pointer device, where a selector that could only match it would be a
    // silent no-op and leave a keyboard user's focus in the document instead
    // of the panel. Falls back to the panel itself — given a tabIndex below
    // for exactly this — when there is nothing to focus yet: still loading,
    // empty, or errored.
    useEffect(() => {
        const first = panelRef.current?.querySelector('.feed-item');
        (first ?? panelRef.current)?.focus();
    }, []);

    // Re-renders once a minute, the finest step an age is shown in, so the ages
    // below move on while the panel is open.
    const [tick, setTick] = useState(0);
    useEffect(() => {
        const id = setInterval(() => setTick((t) => t + 1), 60_000);
        return () => clearInterval(id);
    }, []);
    void tick;

    const events = snapshot?.events ?? [];
    // The server's time now rather than when it answered: the panel can open long
    // after the response it shows arrived.
    const nowMs = Date.now() + (snapshot?.serverSkewMs ?? 0);

    return html`
        <div class="feed-scrim" onClick=${onDismiss}></div>
        <div
            class="feed-panel"
            ref=${panelRef}
            role="group"
            aria-label="Recent activity"
            tabindex="-1"
        >
            <button class="feed-close" onClick=${onDismiss} aria-label="Close">
                <${Icon} name="x" />
            </button>
            ${
                error
                    ? html`<p class="feed-empty">Couldn't load activity.</p>`
                    : !snapshot
                      ? html`<p class="feed-empty">Loading…</p>`
                      : events.length === 0
                        ? html`<p class="feed-empty">Nothing new yet.</p>`
                        : html`<${FeedList}
                              events=${events}
                              shows=${shows}
                              nowMs=${nowMs}
                              onChoose=${onClose}
                          />`
            }
        </div>
    `;
}

// The bell and its badge.
export function FeedBell({ shows }) {
    const { data, error, unread, markSeen } = useFeed({ enabled: true });
    const [open, setOpen] = useState(false);
    const triggerRef = useRef(null);

    const close = useCallback(() => setOpen(false), []);
    // Escape, the scrim, and the close button leave you where you started, so
    // they hand focus back to the trigger — matching PostMenu's `dismiss`.
    // Choosing a feed line does not: it navigates away, so `close` (not this)
    // is what that path uses.
    const dismiss = useCallback(() => {
        triggerRef.current?.focus();
        close();
    }, [close]);

    // Marking read is driven by an effect rather than by the click, because
    // the two things it needs — the panel being open and there being a
    // response to mark — do not always arrive together. Opening before the
    // first fetch resolves has nothing to stamp yet, and stamping anyway would
    // burn unread marks the panel never got to show; but the click has long
    // since returned by the time the response lands, so nothing was left to
    // retry it and that opening never marked anything read at all. Keyed on
    // both, it fires whenever the pair is first satisfied, whichever order
    // they arrive in.
    //
    // The ref makes it once per opening rather than once per response: the
    // POST's own endMutation can release a queued refetch, and that new `data`
    // must not stamp the server a second time.
    const markedRef = useRef(false);
    useEffect(() => {
        if (!open) {
            markedRef.current = false;
            return;
        }
        if (!data || markedRef.current) return;
        markedRef.current = true;
        markSeen();
    }, [open, data, markSeen]);

    const label = unread > 0 ? `What's new (${unread} unread)` : "What's new";

    return html`
        <div class="feed-wrap">
            <button
                ref=${triggerRef}
                class="feed-btn"
                aria-haspopup="true"
                aria-expanded=${open}
                aria-label=${label}
                title=${label}
                onClick=${() => (open ? close() : setOpen(true))}
            >
                <${Icon} name="bell" />
                ${unread > 0 ? html`<span class="feed-badge">${unread}</span>` : null}
            </button>
            ${
                open &&
                html`<${FeedPanel}
                    data=${data}
                    shows=${shows}
                    error=${error}
                    onClose=${close}
                    onDismiss=${dismiss}
                />`
            }
        </div>
    `;
}
