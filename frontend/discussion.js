import { h } from 'preact';
import { useState, useEffect, useRef } from 'preact/hooks';
import htm from 'htm';
import {
    seasonLabel,
    linkLabel,
    formatOffset,
    formatAdjust,
    shouldScrollToEpisode,
} from './utils.js';
import { useSeason } from './use-season.js';
import { useWatchTimer } from './use-watch-timer.js';
import { useLocalDraft, useEpisode, usePostForm } from './use-episode.js';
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
                            actions=${actions}
                            onMoved=${refreshAfterMove}
                        />`,
                )}
            </div>
        </div>
    `;
}

// One episode's board. Locked boards are the default: you see the count and who
// wrote, plus your own notes, and nothing else until you choose to open it.
function EpisodeBoard({ ep, season, meId, serverSkewMs, open, onToggle, actions, onMoved }) {
    // Owned here rather than inside PostForm so tapping Reply can focus the box.
    const inputRef = useRef(null);
    const draft = useLocalDraft();
    const {
        placed,
        startReply,
        cancelReply,
        submitPost,
        editingId,
        setEditingId,
        saveEdit,
        menuFor,
        toggleMenu,
        react,
        others,
        myCount,
        skips,
        mySkip,
        hiddenCount,
    } = useEpisode({ ep, meId, actions, draft, inputRef });
    // Whether the skip menu is open. Episode-scoped for the same reason menuFor
    // is — one open menu per board, by construction — and local rather than in
    // SkipControl so tapping a different episode's control cannot leave two open.
    const [skipMenuOpen, setSkipMenuOpen] = useState(false);
    // Whether the move dialog is up. Episode-scoped like the menus above: the
    // dialog moves this board's notes and no other's.
    const [moving, setMoving] = useState(false);

    const summary =
        ep.count === 0 ? 'no notes' : `${ep.count} ${ep.count === 1 ? 'note' : 'notes'}`;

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
                                            onClick=${() => actions.reveal(ep.episode)}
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
                                            onClick=${() => actions.hide(ep.episode)}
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
                                                return actions.setStatus(
                                                    ep.episode,
                                                    status,
                                                    reason,
                                                );
                                            }}
                                        />`
                                    }
                                    ${
                                        meId &&
                                        html`<${WatchTimer}
                                            session=${ep.session}
                                            adjustSecs=${ep.adjust_secs ?? 0}
                                            serverSkewMs=${serverSkewMs}
                                            onAction=${(action) => actions.setTimer(ep.episode, action)}
                                            onAdjust=${(secs) => actions.setOffsetAdjust(ep.episode, secs)}
                                            onSkip=${(delta) => actions.setTimerSkip(ep.episode, delta)}
                                        />`
                                    }
                                </div>
                            `
                        }
                        <${PostList}
                            placed=${placed}
                            meId=${meId}
                            onReply=${startReply}
                            onDelete=${actions.removePost}
                            editingId=${editingId}
                            onStartEdit=${setEditingId}
                            onCancelEdit=${() => setEditingId(null)}
                            onSaveEdit=${saveEdit}
                            menuFor=${menuFor}
                            onToggleMenu=${toggleMenu}
                            onReact=${react}
                        />
                        ${
                            hiddenCount > 0 &&
                            html`<div class="hidden-note">— ${hiddenCount} notes hidden —</div>`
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
                                draft=${draft}
                                onCancelReply=${cancelReply}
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
export const SKIP_REASONS = [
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

// The ticking chip and its controls; the timer itself is use-watch-timer.js.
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

    const {
        phase,
        offset,
        pendingAdjust,
        start,
        stop,
        togglePause,
        skip,
        nudgeAdjust,
        resetAdjust,
    } = useWatchTimer({ session, adjustSecs, serverSkewMs, onAction, onAdjust, onSkip });
    const running = phase === 'running';

    const chip =
        offset === null
            ? html`
                  ${phase === 'expired' && html`<span class="timer-expired">timer expired</span>`}
                  <button class="timer-btn" onClick=${start}>Start watching</button>
              `
            : html`
                  <button
                      class=${'timer-chip' + (running ? ' running' : '')}
                      title=${running ? 'Pause' : 'Resume'}
                      aria-label=${
                          (running ? 'Pause timer at ' : 'Resume timer from ') +
                          formatOffset(offset)
                      }
                      onClick=${togglePause}
                  >
                      ${running ? '▶' : '⏸'} ${formatOffset(offset)}
                  </button>
                  <${ConfirmButton}
                      class="timer-btn"
                      label="Restart"
                      question="Restart?"
                      hint="Press again to restart the timer from zero."
                      onConfirm=${start}
                  />
                  <${ConfirmButton}
                      class="timer-btn"
                      label="Stop"
                      question="Stop?"
                      hint="Press again to stop the timer and lose its place."
                      onConfirm=${stop}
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
                              <button class="timer-btn" onClick=${() => skip(-60)}>−1m</button>
                              <button class="timer-btn" onClick=${() => skip(-15)}>−15s</button>
                              <button class="timer-btn" onClick=${() => skip(15)}>+15s</button>
                              <button class="timer-btn" onClick=${() => skip(60)}>+1m</button>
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
function PostForm({ inputRef, draft, onCancelReply, onPost }) {
    const { body, replyTo } = draft;
    const { busy, submit, keyDown } = usePostForm({ draft, onPost });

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
                    onInput=${(e) => draft.setBody(e.target.value)}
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
