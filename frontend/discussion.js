import { h } from 'preact';
import { useState, useEffect, useMemo, useRef } from 'preact/hooks';
import htm from 'htm';
import { useSubmitGuard } from './hooks.js';
import {
    seasonLabel,
    linkLabel,
    orderPosts,
    formatOffset,
    formatAdjust,
    clampAdjust,
    settledAdjust,
    quoteSnippet,
    bodyAfterPost,
    replyTargetGone,
    shouldScrollToEpisode,
    skipLabel,
} from './utils.js';
import { sessionOffsetSecs, MAX_OFFSET_ADJUST_SECS } from '../shared/session.js';
import { useSeason } from './use-season.js';
import { PostList } from './post.js';
import { prefersReducedMotion } from './board.js';
import { Icon } from './icons.js';
import { ConfirmButton } from './confirm-button.js';
import { EditSeasonForm, MoveNotesDialog } from './manage.js';

const html = htm.bind(h);

export function SeasonView({ seasonId, onEdited, ...page }) {
    const season = useSeason(seasonId, { onEdited });
    return html`<${SeasonPage} season=${season} ...${page} />`;
}

export function SeasonPage({ season, route, routeEpisode, backHref, onOpenEpisode }) {
    const { data, loading, error, actions, refreshAfterEdit, refreshAfterMove } = season;
    // Whether the edit-season form is showing in place of the Edit button.
    const [editing, setEditing] = useState(false);

    // The route's episode is the expanded board, or null for none, so the address
    // bar always links to what is on screen. A single one, so opening a board
    // closes the rest: they are a tall stack, and leaving them all open buries
    // the one you just opened.
    //
    // Arriving at an episode must NOT reveal it. Expanding a board and revealing
    // it are separate actions here (onToggle vs onReveal) and have to stay that
    // way — Hide discussion can re-lock the board, but not unsee what it showed,
    // so spending someone's reveal on a tap they made in a header panel is not
    // something they can undo. Landing on a locked episode shows the locked board
    // and its Reveal button, which is the right destination.

    // A feed line's whole point is to land you on the episode it names, not
    // merely expand its board off-screen: navigation lands at the top
    // of the document, and the opened card can sit hundreds of pixels below
    // the fold with nothing to show anything happened. Mirrors NowWatching's
    // jump in board.js, including its prefers-reduced-motion check.
    //
    // When to jump is `shouldScrollToEpisode` (utils.js), which is where each of
    // its conditions is explained and tested; this is the wiring. The deps are
    // every input that rule reads — `loading` included, since the cards do not
    // exist until the render that clears it.
    const scrolledEpisodeRef = useRef(null);

    // Every link followed is its own arrival, even to the episode already open,
    // so it clears the mark the jump below would otherwise stop at. A board
    // opened by hand is not an arrival: it is already under the finger. Declared
    // before the jump so it runs first in the same commit.
    useEffect(() => {
        scrolledEpisodeRef.current = route.byHand ? routeEpisode : null;
    }, [route]);

    useEffect(() => {
        const jump = shouldScrollToEpisode({
            routeEpisode,
            ready: !loading && Boolean(data),
            scrolled: scrolledEpisodeRef.current,
        });
        if (!jump) return;
        const card = document.getElementById(`episode-card-${routeEpisode}`);
        if (!card) return;
        card.scrollIntoView({
            block: 'center',
            behavior: prefersReducedMotion() ? 'auto' : 'smooth',
        });
        scrolledEpisodeRef.current = routeEpisode;
    }, [route, routeEpisode, data, loading]);

    const toggleEpisode = (episode) => onOpenEpisode(routeEpisode === episode ? null : episode);

    if (loading) return html`<div class="loading">Loading…</div>`;
    // Only a failure with nothing to show yet (the initial load) gets the view to
    // itself. Once there is data, an error is a banner *above* it, the way the
    // board does it — a failed post must not unmount the view, because that
    // takes the discussion, the open episode, and the text still sitting in the
    // post box with it, and nothing short of a reload or a tab-out brings them
    // back. The one mutation whose failure is recoverable was the one whose
    // failure erased the most.
    if (!data) return error ? html`<div class="error">${error}</div>` : null;

    return html`
        <div class="season-view">
            <a class="back-link" href=${backHref}>← Board</a>
            ${error && html`<div class="error">${error}</div>`}
            <div class="season-view-head">
                <h2 class="season-view-title">${seasonLabel(data.season, data.season.show)}</h2>
                ${
                    (data.season.url || data.season.show.url) &&
                    html`<a
                        class="wiki-link"
                        href=${data.season.url || data.season.show.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        >${linkLabel(data.season.url || data.season.show.url)}</a
                    >`
                }
                ${
                    data.me &&
                    !editing &&
                    html`<button class="sort-btn edit-season-btn" onClick=${() => setEditing(true)}>
                        Edit
                    </button>`
                }
            </div>
            ${
                editing &&
                html`<${EditSeasonForm}
                    season=${data.season}
                    onSaved=${async () => {
                        await refreshAfterEdit();
                        setEditing(false);
                    }}
                    onChanged=${refreshAfterEdit}
                    onCancel=${() => setEditing(false)}
                />`
            }
            ${
                !data.me &&
                html`<div class="notice">
                    You're not on the watch list — you can read what you've opened, but not post.
                </div>`
            }
            <div class="episodes">
                ${data.episodes.map(
                    (ep) =>
                        html`<${EpisodeBoard}
                            key=${ep.episode}
                            ep=${ep}
                            season=${data.season}
                            meId=${data.me?.id ?? null}
                            serverSkewMs=${data.serverSkewMs}
                            open=${routeEpisode === ep.episode}
                            onToggle=${() => toggleEpisode(ep.episode)}
                            onReveal=${actions.reveal}
                            onHide=${actions.hide}
                            onPost=${actions.addPost}
                            onDelete=${actions.removePost}
                            onEdit=${actions.editPost}
                            onReact=${actions.setReaction}
                            onTimer=${actions.setTimer}
                            onOffsetAdjust=${actions.setOffsetAdjust}
                            onSkip=${actions.setTimerSkip}
                            onStatus=${actions.setStatus}
                            onMoved=${refreshAfterMove}
                        />`,
                )}
            </div>
        </div>
    `;
}

// One episode's board. Locked boards are the default: you see the count and who
// wrote, plus your own notes, and nothing else until you choose to open it.
function EpisodeBoard({
    ep,
    season,
    meId,
    serverSkewMs,
    open,
    onToggle,
    onReveal,
    onHide,
    onPost,
    onDelete,
    onEdit,
    onReact,
    onTimer,
    onOffsetAdjust,
    onSkip,
    onStatus,
    onMoved,
}) {
    const placed = useMemo(() => orderPosts(ep.posts), [ep.posts]);

    // Episode-scoped, so the chip and the note it points at cannot drift apart, and
    // so one board's half-written reply does not follow you to another.
    const [replyTo, setReplyTo] = useState(null);
    // Episode-scoped for the same reason as replyTo — one note editable per
    // board at a time, by construction.
    //
    // Passed to PostList below as onStartEdit=${setEditingId} — a raw setter,
    // not a call guarded by EditForm's canCancel(). So clicking the ✎ on a
    // different note unmounts an in-flight EditForm instead of being blocked
    // while its save is still in flight. That's mild, and in fact correct: the
    // user already pressed Save, so letting that save land is the right
    // outcome, not a bug. canCancel() only guards backing out via Cancel or
    // Escape — i.e. not saving at all — it isn't meant to, and doesn't, cover
    // navigating away to edit something else instead.
    const [editingId, setEditingId] = useState(null);
    // Which post's ⋯ menu is open, or null for none — one at a time, same as
    // editingId, and episode-scoped for the same reason.
    const [menuFor, setMenuFor] = useState(null);
    // Whether the skip menu is open. Episode-scoped for the same reason menuFor
    // is — one open menu per board, by construction — and local rather than in
    // SkipControl so tapping a different episode's control cannot leave two open.
    const [skipMenuOpen, setSkipMenuOpen] = useState(false);
    // Whether the move dialog is up. Episode-scoped like the menus above: the
    // dialog moves this board's notes and no other's.
    const [moving, setMoving] = useState(false);
    // Owned here rather than inside PostForm so tapping Reply can focus the box.
    const inputRef = useRef(null);

    const startReply = (post) => {
        setReplyTo({
            id: post.id,
            author_name: post.mine ? 'You' : post.author_name,
            snippet: quoteSnippet(post.body),
        });
        // Raises the keyboard on a phone with the chip already in place.
        inputRef.current?.focus();
    };

    const submitPost = async (body) => {
        const replyToId = replyTo?.id ?? null;
        // A chip whose note was deleted mid-compose can only keep failing, and
        // it takes the whole compose box down with it: the text stays (a failed
        // post must not discard it), so every later attempt sends the same dead
        // parent id and fails identically. Dropping the chip lets the next
        // attempt go out as an ordinary note; the banner says what happened.
        //
        // Both paths clear through a functional update keyed on the id, for the
        // reason saveEdit's does: the user may have raised a chip on a
        // different note while this was in flight, and neither a late success
        // nor a dead parent should close over it.
        const clearChip = () => setReplyTo((cur) => (cur?.id === replyToId ? null : cur));
        const posted = await onPost(ep.episode, body, replyToId, {
            onFailure: (err) => {
                if (replyTargetGone(replyToId, err)) clearChip();
            },
        });
        if (posted) clearChip();
        return posted;
    };

    const saveEdit = async (postId, body) => {
        const saved = await onEdit(postId, body);
        // Stay in the editor on failure: the banner explains why, and the rewritten
        // text is still in the box rather than discarded.
        // The functional update matters: the user may have cancelled this note's
        // editor and opened a different one while this save was in flight, so a
        // stale success must not close an editor it does not own.
        if (saved) setEditingId((cur) => (cur === postId ? null : cur));
    };

    // Choosing an emoji closes the menu, whether it added or removed one.
    const react = (postId, emoji, on) => {
        setMenuFor(null);
        return onReact(postId, emoji, on);
    };

    const summary =
        ep.count === 0 ? 'no notes' : `${ep.count} ${ep.count === 1 ? 'note' : 'notes'}`;
    const others = ep.authors.filter((a) => !a.mine).map((a) => a.name);
    const skips = skipLabel(ep.statuses, meId);
    const mySkip = ep.statuses?.find((s) => s.user_id === meId) ?? null;
    // The caller's own notes are serialized even on a locked board, so this
    // count is exact whether or not the board is readable.
    const myCount = ep.posts.filter((p) => p.mine).length;

    return html`
        <div
            id=${`episode-card-${ep.episode}`}
            class=${'episode-card' + (ep.readable ? '' : ' locked')}
        >
            <button class="episode-head" aria-expanded=${open} onClick=${onToggle}>
                <span class="episode-name">Episode ${ep.episode}</span>
                <span class="episode-meta">
                    ${ep.readable ? '' : '🔒 '}${summary}${
                        others.length ? ` · ${others.join(', ')}` : ''
                    }${skips && html` · <span class="episode-skips">${skips}</span>`}
                </span>
            </button>
            ${
                open &&
                html`
                    <div class="episode-body">
                        ${
                            // The controls sit above the discussion, not below
                            // it, so they hold one position: a board's notes
                            // grow as people post and as revealing unhides
                            // them, and anything underneath that list moves
                            // every time it does.
                            //
                            // One row: show or hide, then the skip control,
                            // then the timer pushed to the right. Rendered
                            // only when it would hold something, so a readable
                            // episode you can't post to doesn't leave an empty
                            // band. The row holds its height on its own
                            // (.episode-actions), so a board with neither
                            // button doesn't drag the timer upward.
                            (!ep.readable || ep.hideable || meId) &&
                            html`
                                <div class="episode-actions">
                                    ${
                                        !ep.readable &&
                                        html`<button
                                            class="reveal-btn"
                                            onClick=${() => onReveal(ep.episode)}
                                        >
                                            Show discussion
                                        </button>`
                                    }
                                    ${
                                        // In the spot Show discussion just
                                        // vacated, so a mis-tap is undone by
                                        // tapping the same place again.
                                        ep.hideable &&
                                        html`<button
                                            class="reveal-btn"
                                            onClick=${() => onHide(ep.episode)}
                                        >
                                            Hide discussion
                                        </button>`
                                    }
                                    ${
                                        // Only when there is something of
                                        // yours here to move: the route
                                        // moves the caller's notes alone.
                                        meId &&
                                        myCount > 0 &&
                                        html`<button
                                            class="skip-btn move-btn"
                                            onClick=${() => setMoving(true)}
                                        >
                                            <${Icon} name="move" />
                                            <span>Move comments</span>
                                        </button>`
                                    }
                                    ${
                                        meId &&
                                        html`<${SkipControl}
                                            mine=${mySkip}
                                            open=${skipMenuOpen}
                                            onToggle=${() => setSkipMenuOpen((v) => !v)}
                                            onChoose=${(status, reason) => {
                                                setSkipMenuOpen(false);
                                                return onStatus(ep.episode, status, reason);
                                            }}
                                        />`
                                    }
                                    ${
                                        meId &&
                                        html`<${WatchTimer}
                                            session=${ep.session}
                                            adjustSecs=${ep.adjust_secs ?? 0}
                                            serverSkewMs=${serverSkewMs}
                                            onAction=${(action) => onTimer(ep.episode, action)}
                                            onAdjust=${(secs) => onOffsetAdjust(ep.episode, secs)}
                                            onSkip=${(delta) => onSkip(ep.episode, delta)}
                                        />`
                                    }
                                </div>
                            `
                        }
                        <${PostList}
                            placed=${placed}
                            meId=${meId}
                            onReply=${startReply}
                            onDelete=${onDelete}
                            editingId=${editingId}
                            onStartEdit=${setEditingId}
                            onCancelEdit=${() => setEditingId(null)}
                            onSaveEdit=${saveEdit}
                            menuFor=${menuFor}
                            onToggleMenu=${(id) => setMenuFor((cur) => (cur === id ? null : id))}
                            onReact=${react}
                        />
                        ${
                            !ep.readable &&
                            ep.count > ep.posts.length &&
                            html`<div class="hidden-note">
                                — ${ep.count - ep.posts.length} notes hidden —
                            </div>`
                        }
                        ${
                            moving &&
                            html`<${MoveNotesDialog}
                                season=${season}
                                episode=${ep.episode}
                                count=${myCount}
                                onMoved=${async () => {
                                    await onMoved();
                                    setMoving(false);
                                }}
                                onCancel=${() => setMoving(false)}
                            />`
                        }
                        ${
                            meId &&
                            html`<${PostForm}
                                inputRef=${inputRef}
                                replyTo=${replyTo}
                                onCancelReply=${() => setReplyTo(null)}
                                onPost=${submitPost}
                            />`
                        }
                    </div>
                `
            }
        </div>
    `;
}

// The two reasons the menu offers, paired with their display text. A list
// rather than two hand-written buttons so adding a third is one line here and
// nothing in the markup.
const SKIP_REASONS = [
    ['recap', 'Recap'],
    ['reunion', 'Reunion'],
];

// The actions-row control for a skip. A menu rather than a toggle, because a
// skip carries a required reason: there is no single-tap state to toggle into.
//
// On screen it is "Won't watch", never "Skip": that word belongs to the timer's
// ± panel, and "not watching" to the board's Now Watching pickers.
//
// Clearing it is its own item rather than a second tap on the active reason,
// so changing your mind about *why* and changing your mind about *whether* are
// never the same gesture — picking the reason already in effect just closes the
// menu, spending no request. The scrim is what makes a tap anywhere off the
// menu dismiss it, matching the note menu in post.js.
function SkipControl({ mine, open, onToggle, onChoose }) {
    // Matching the note menu in post.js: Escape closes the menu, subscribed
    // only while it's open and unsubscribed via the effect's own cleanup.
    useEffect(() => {
        if (!open) return;
        const onKeyDown = (e) => {
            if (e.key === 'Escape') onToggle();
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [open]);

    return html`
        <div class="skip">
            <button
                class=${'skip-btn' + (mine ? ' on' : '')}
                aria-haspopup="true"
                aria-expanded=${open}
                onClick=${onToggle}
            >
                <${Icon} name="skipForward" />
                <span>${mine ? `Won't watch ${mine.reason}` : "Won't watch"}</span>
            </button>
            ${
                open &&
                html`
                    <div class="skip-scrim" onClick=${onToggle}></div>
                    <div
                        class="skip-menu"
                        role="group"
                        aria-label="Why you won't watch this episode"
                    >
                        ${SKIP_REASONS.map(
                            ([value, text]) =>
                                html`<button
                                    key=${value}
                                    class="skip-menu-item"
                                    aria-pressed=${mine?.reason === value}
                                    onClick=${() =>
                                        mine?.reason === value
                                            ? onToggle()
                                            : onChoose('skipping', value)}
                                >
                                    ${text}
                                </button>`,
                        )}
                        ${
                            mine &&
                            html`<button
                                class="skip-menu-item skip-menu-item-clear"
                                onClick=${() => onChoose(null, null)}
                            >
                                I'll watch it
                            </button>`
                        }
                    </div>
                `
            }
        </div>
    `;
}

// The ticking chip. It re-derives the offset from the server's session every
// second rather than counting locally, so a pause, a reload, or a second device
// all land on the same number. It stops at the same three-hour staleness point
// the server uses (shared/session.js), because showing a number the server would
// refuse to stamp would be a promise the post cannot keep.
//
// The ± button opens a panel whose contents are modal on whether a session is
// live — not a manual switch, because the two things it can show disagree
// about what an already-posted note should do, and modality means there's no
// state where the wrong one is a single accidental tap away from the right
// one:
//
// - Live session → Skip: jumps the timer itself (POST .../timer
//   {action:'skip'}), forward or back, without moving anything already
//   posted — the point is to keep pace with the show, not to relitigate
//   notes that already landed correctly.
// - No session (never started, Stopped, or gone stale) → Correct: the
//   original retroactive nudge, unchanged. It moves every note on the
//   episode, including ones already posted, which is exactly right once
//   there's no "going forward" left to distinguish from "already posted."
//
// Restart and Stop both throw away how far in you are, which nothing can bring
// back, so each asks first (ConfirmButton).
//
// Stop, beside Restart, is the deliberate way to reach "no session" without
// waiting three hours for staleness — it's what makes Correct reachable on
// demand once you're done watching.
function WatchTimer({ session, adjustSecs, serverSkewMs, onAction, onAdjust, onSkip }) {
    const [tick, setTick] = useState(0);
    // Local to the timer and deliberately not episode-scoped state up in
    // EpisodeBoard: the row belongs to this control, and nothing outside it
    // needs to know whether it is open.
    const [adjusting, setAdjusting] = useState(false);
    // Whether the panel's short explanation is showing via tap/click — the
    // only way it can show on a phone, which has no hover. On a pointer
    // device it can also appear on hover/focus of the ⓘ button without this
    // ever changing, purely in CSS (`.timer-info-toggle:hover`/`:focus-visible`
    // via `:has()` in styles.css) — the paragraph always renders, and this
    // state only controls its `.open` class, the tap/keyboard path. Also
    // local — it dies with the panel, and the panel dies with `adjusting`.
    const [infoOpen, setInfoOpen] = useState(false);

    // The running total taps accumulate against, seeded from the server's
    // adjust_secs and reconciled below. Not read straight off the adjustSecs
    // prop: mutate() (use-season.js) awaits the PUT and then a refetch that
    // useRefreshGuard defers until every in-flight mutation settles
    // (refresh-guard.js), so the prop can lag a tap by two full round trips.
    // A second tap inside that window would read the same not-yet-updated
    // prop, compute the same total the first tap already sent, and be
    // silently dropped by the `next === current` no-op check below — this
    // local copy is what makes each tap see the previous one's result.
    const [pendingAdjust, setPendingAdjust] = useState(adjustSecs);

    // The last value this component knows the server actually holds, read by
    // nudge/reset below to undo an optimistic update a failed PUT never
    // committed. A ref rather than the adjustSecs prop directly: by the time
    // a rejected request's `await` settles, this component may have
    // re-rendered on a newer prop value, and the closure captured at click
    // time would restore that stale snapshot instead of the current one.
    // Advanced by a successful PUT as well as by the effect below, because the
    // refetch that would carry the new value back into the prop can fail on its
    // own (useRefreshGuard swallows it) — leaving this ref, and so the
    // restore-on-failure path, pointing at a value the server no longer holds
    // until some later refetch succeeds.
    const adjustSecsRef = useRef(adjustSecs);

    // Reconciles once the server's value genuinely changes underneath this
    // component — another device adjusted the same episode, or a later
    // load/focus refetch. Keyed on adjustSecs rather than syncing every
    // render: the eventual echo of a value this component already applied
    // leaves the prop unchanged, so the effect does not re-fire for it and
    // does not clobber a tap made in the meantime. This does not by itself
    // cover a failed PUT — that leaves the server's value, and so this prop,
    // unchanged, which is exactly why nudge/reset below restore from
    // adjustSecsRef explicitly rather than waiting on this effect to notice
    // anything.
    useEffect(() => {
        adjustSecsRef.current = adjustSecs;
        setPendingAdjust(adjustSecs);
    }, [adjustSecs]);

    // The skip amount not yet reflected in the session prop. Unlike
    // pendingAdjust there's no separate stored total to seed from or settle
    // to: a skip is folded straight into elapsed_secs server-side, so once a
    // fresh session prop arrives it already carries every skip that's landed
    // — at which point this resets to zero. Keyed on the session's own
    // primitives rather than the object reference, which changes on every
    // refetch (focus, another mutation) whether or not this episode's
    // session actually moved. `last_activity_at`, not `running_since`: the
    // server stamps `last_activity_at` unconditionally on every accepted
    // timer action, including a skip clamped to exactly zero effect (already
    // at the floor), where `elapsed_secs` numerically doesn't change and
    // `running_since` isn't touched either — keying on those two alone would
    // never fire there, leaving `pendingSkip` stuck at a nonzero optimistic
    // value the server never actually reflected.
    const [pendingSkip, setPendingSkip] = useState(0);
    useEffect(() => {
        setPendingSkip(0);
    }, [session?.elapsed_secs, session?.last_activity_at]);

    useEffect(() => {
        if (!session?.running_since) return;
        const id = setInterval(() => setTick((t) => t + 1), 1000);
        return () => clearInterval(id);
    }, [session?.running_since]);

    const rawOffset = sessionOffsetSecs(session, Date.now() + serverSkewMs, pendingAdjust);
    const offset = rawOffset === null ? null : rawOffset + pendingSkip;
    // `tick` only exists to force this re-render each second.
    void tick;

    // Which nudge is the newest — the same generation-counter pattern
    // refresh-guard.js uses to keep an out-of-order fetch response from
    // overwriting a newer one (there, `startFetch`/`isCurrent`; here, one ref
    // instead of a whole guard object, since only one thing — pendingAdjust —
    // is ever being decided). Two taps close together send two PUTs that can
    // resolve in either order; without this, a slow failure landing after a
    // fast success would restore pendingAdjust to the pre-failure value and
    // stomp a result the server had already confirmed.
    const nudgeSeqRef = useRef(0);

    // Applies a new total optimistically, then settles it once the request
    // that carries it comes back — but only if this is still the newest
    // nudge in flight; see nudgeSeqRef above. `onAdjust` resolves `mutate`'s
    // own success boolean (use-season.js), so there is nothing to poll: a
    // rejected PUT already left an error banner up in SeasonPage, this just
    // stops the control from disagreeing with it once the dust settles.
    const applyAdjust = async (next) => {
        setPendingAdjust(next);
        const seq = (nudgeSeqRef.current += 1);
        const ok = await onAdjust(next);
        const settled = settledAdjust(seq === nudgeSeqRef.current, ok, next, adjustSecsRef.current);
        // Whatever this settles on is also the best thing known about the
        // server: `next` if it accepted the value, the previous known-stored
        // value if it didn't (a no-op assignment), and nothing at all if a
        // newer nudge has taken over — that one settles the ref itself, and an
        // older response must not speak for it here either.
        if (settled !== undefined) {
            adjustSecsRef.current = settled;
            setPendingAdjust(settled);
        }
    };

    // Clamped here as well as server-side so a run of taps stops at the limit
    // instead of collecting a 400 banner per tap. Against pendingAdjust, not
    // the prop, so consecutive taps within one round trip accumulate instead
    // of each computing the same total from a stale base.
    const nudgeAdjust = (delta) => {
        const next = clampAdjust(pendingAdjust, delta, MAX_OFFSET_ADJUST_SECS);
        if (next !== pendingAdjust) applyAdjust(next);
    };

    const resetAdjust = () => applyAdjust(0);

    // Skip needs none of applyAdjust's settle-to-absolute machinery: each tap
    // sends its own delta rather than a total the client owns, and reverting
    // one tap's optimistic bump is exact subtraction regardless of what order
    // two overlapping taps' responses arrive in — (+a then +b), then a late
    // failure of a subtracts a back out, leaving b either way. The effect
    // above is what clears any leftover pendingSkip once the server's own
    // total (the session prop) catches up.
    const applySkip = async (delta) => {
        setPendingSkip((p) => p + delta);
        const ok = await onSkip(delta);
        if (!ok) setPendingSkip((p) => p - delta);
    };

    const chip =
        offset === null
            ? html`
                  ${session && html`<span class="timer-expired">timer expired</span>`}
                  <button class="timer-btn" onClick=${() => onAction('start')}>
                      Start watching
                  </button>
              `
            : html`
                  <button
                      class=${'timer-chip' + (session.running_since ? ' running' : '')}
                      title=${session.running_since ? 'Pause' : 'Resume'}
                      aria-label=${
                          (session.running_since ? 'Pause timer at ' : 'Resume timer from ') +
                          formatOffset(offset)
                      }
                      onClick=${() => onAction(session.running_since ? 'pause' : 'resume')}
                  >
                      ${session.running_since ? '▶' : '⏸'} ${formatOffset(offset)}
                  </button>
                  <${ConfirmButton}
                      class="timer-btn"
                      label="Restart"
                      question="Restart?"
                      hint="Press again to restart the timer from zero."
                      onConfirm=${() => onAction('start')}
                  />
                  <${ConfirmButton}
                      class="timer-btn"
                      label="Stop"
                      question="Stop?"
                      hint="Press again to stop the timer and lose its place."
                      onConfirm=${() => onAction('stop')}
                  />
              `;

    return html`
        <div class="timer-stack">
            <div class="timer">
                ${chip}
                <button
                    class="timer-btn timer-adjust-toggle"
                    aria-expanded=${adjusting}
                    title="Adjust this episode's timer"
                    aria-label="Adjust this episode's timer"
                    onClick=${() => setAdjusting((v) => !v)}
                >
                    <span aria-hidden="true">±</span>
                </button>
            </div>
            ${
                adjusting &&
                (offset === null
                    ? html`<div class="timer-adjust-panel">
                          <div
                              class="timer-adjust"
                              role="group"
                              aria-label="Correct this episode's start"
                          >
                              <button
                                  class="timer-info-toggle"
                                  aria-expanded=${infoOpen}
                                  aria-label="What does Correct do?"
                                  onClick=${() => setInfoOpen((v) => !v)}
                              >
                                  <${Icon} name="info" />
                              </button>
                              ${
                                  pendingAdjust !== 0 &&
                                  html`<button class="timer-btn subtle" onClick=${resetAdjust}>
                                      Reset
                                  </button>`
                              }
                              <button class="timer-btn" onClick=${() => nudgeAdjust(-60)}>
                                  −1m
                              </button>
                              <button class="timer-btn" onClick=${() => nudgeAdjust(-15)}>
                                  −15s
                              </button>
                              <span class="timer-adjust-total">${formatAdjust(pendingAdjust)}</span>
                              <button class="timer-btn" onClick=${() => nudgeAdjust(15)}>
                                  +15s
                              </button>
                              <button class="timer-btn" onClick=${() => nudgeAdjust(60)}>
                                  +1m
                              </button>
                          </div>
                          <p class=${'timer-info-text' + (infoOpen ? ' open' : '')}>
                              Moves every note on this episode, including ones you've already
                              posted. Start the timer again to go back to adjusting live.
                          </p>
                      </div>`
                    : html`<div class="timer-adjust-panel">
                          <div
                              class="timer-adjust"
                              role="group"
                              aria-label="Skip this episode's timer"
                          >
                              <button
                                  class="timer-info-toggle"
                                  aria-expanded=${infoOpen}
                                  aria-label="What does Skip do?"
                                  onClick=${() => setInfoOpen((v) => !v)}
                              >
                                  <${Icon} name="info" />
                              </button>
                              <button class="timer-btn" onClick=${() => applySkip(-60)}>−1m</button>
                              <button class="timer-btn" onClick=${() => applySkip(-15)}>
                                  −15s
                              </button>
                              <button class="timer-btn" onClick=${() => applySkip(15)}>+15s</button>
                              <button class="timer-btn" onClick=${() => applySkip(60)}>+1m</button>
                          </div>
                          <p class=${'timer-info-text' + (infoOpen ? ' open' : '')}>
                              Moves your timer, adjusting where future notes land. Stop to adjust
                              every note posted.
                          </p>
                      </div>`)
            }
        </div>
    `;
}

// Posting is not optimistic: the offset is assigned by the server from your
// live session, so there is nothing correct to render until it answers.
function PostForm({ inputRef, replyTo, onCancelReply, onPost }) {
    const [body, setBody] = useState('');
    const { busy, run } = useSubmitGuard();

    const submit = async (e) => {
        e.preventDefault();
        const posted = await run(body, (trimmed) => onPost(trimmed));
        // The box stays editable during the flight, so it may no longer hold
        // what was submitted: bodyAfterPost clears only the text that actually
        // posted, and leaves anything typed on top of it alone. It compares
        // against the raw `body` captured by this render, not the trimmed text
        // that was sent — see utils.js for why the difference bit.
        if (posted) setBody((current) => bodyAfterPost(current, body));
    };

    // Enter posts, as it would in an <input>. Shift+Enter
    // is the escape hatch for a line break, which renders because .post-body is
    // white-space: pre-wrap. `enterkeyhint="send"` on the box below is what says
    // so on a phone: a textarea's return key is otherwise labelled with a plain
    // ⏎, which promises a newline this form does not give it.
    const keyDown = (e) => {
        if (e.key !== 'Enter' || e.shiftKey) return;
        e.preventDefault();
        submit(e);
    };

    // The textarea deliberately stays enabled while a post is in flight.
    // Disabling a focused textarea blurs it, which on a phone tears the keyboard
    // down mid-post and does not bring it back — you tap the box again for every
    // note. `busy` gates the submit path instead, so a second Enter can't
    // double-post while the first is still going.
    //
    // The box sizes itself to its text through .post-input-wrap's CSS replica
    // (styles.css), which renders `data-value` — so that attribute has to carry
    // the same text the textarea does, or the box stops tracking what you type.
    return html`
        <form class="post-form" onSubmit=${submit}>
            ${
                replyTo &&
                html`<div class="reply-chip">
                    <span class="reply-chip-text"
                        >↰ ${replyTo.author_name}: ${replyTo.snippet}</span
                    >
                    <button
                        type="button"
                        class="post-action"
                        title="Cancel reply"
                        aria-label="Cancel reply"
                        onClick=${onCancelReply}
                    >
                        <span aria-hidden="true">×</span>
                    </button>
                </div>`
            }
            <div class="post-input-wrap" data-value=${body}>
                <textarea
                    ref=${inputRef}
                    class="post-input"
                    rows="1"
                    maxlength="2000"
                    enterkeyhint="send"
                    placeholder="Write a note…"
                    value=${body}
                    onInput=${(e) => setBody(e.target.value)}
                    onKeyDown=${keyDown}
                ></textarea>
            </div>
            <button
                class="post-submit"
                type="submit"
                aria-busy=${busy}
                disabled=${busy || !body.trim()}
            >
                ${busy ? html`<span class="spinner" aria-hidden="true"></span>Posting…` : 'Post'}
            </button>
        </form>
    `;
}
