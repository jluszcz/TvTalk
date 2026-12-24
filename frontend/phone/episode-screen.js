import { h } from 'preact';
import { useState, useRef, useEffect, useLayoutEffect } from 'preact/hooks';
import htm from 'htm';
import { formatOffset, formatAdjust, seasonParts } from '../utils.js';
import { useSeason, useTimerSync } from '../use-season.js';
import { useEpisode, usePostForm } from '../use-episode.js';
import { useWatchTimer } from '../use-watch-timer.js';
import { useDraft } from '../drafts.js';
import { PostList } from '../post.js';
import { SKIP_REASONS } from '../discussion.js';
import { MoveNotesDialog } from '../manage.js';
import { ConfirmButton } from '../confirm-button.js';
import { Icon } from '../icons.js';
import { SeasonScreen } from './season-screen.js';
import { ScreenHead } from './shell.js';
import { Sheet } from './sheet.js';
import { useKeyboard } from './use-keyboard.js';
import {
    episodeMenuItems,
    findEpisode,
    hiddenNotesLabel,
    placeShift,
    showsCorrection,
} from './model.js';

const html = htm.bind(h);

// A season on a phone: its page, or one of its episodes full screen. Both draw
// from one useSeason, so moving between them fetches nothing. The rest of the
// props are SeasonScreen's.
export function PhoneSeason({
    seasonId,
    seasonHref,
    episode,
    error,
    onBack,
    onEdited,
    onSettledAway,
    settledAway,
    ...page
}) {
    const own = useSeason(seasonId, { onEdited, onSettledAway });
    const season = { ...own, error: own.error ?? error };

    // Someone back before their note was saved has a list fetched without it.
    const { refresh } = own;
    const settledRef = useRef(settledAway);
    useEffect(() => {
        if (settledRef.current === settledAway) return;
        settledRef.current = settledAway;
        refresh();
    }, [settledAway, refresh]);

    if (episode != null) {
        return html`<${EpisodeScreen}
            season=${season}
            episode=${episode}
            seasonHref=${seasonHref}
            onBack=${onBack}
        />`;
    }
    return html`<${SeasonScreen}
        season=${season}
        seasonHref=${seasonHref}
        onBack=${onBack}
        ...${page}
    />`;
}

export function EpisodeScreen({ season, episode, seasonHref, onBack }) {
    const { data, loading, error } = season;
    const ep = data && findEpisode(data, episode);
    if (ep) {
        return html`<${OpenEpisode}
            key=${`${data.season.id}:${episode}`}
            season=${season}
            ep=${ep}
            onBack=${onBack}
        />`;
    }
    return html`
        <div class="phone episode-screen">
            <${ScreenHead} title=${`Episode ${episode}`} onBack=${onBack} />
            <div class="episode-list">
                ${error && html`<div class="error">${error}</div>`}
                ${loading && html`<div class="loading">Loading…</div>`}
                ${
                    data &&
                    html`<div class="notice">
                        This season has no episode ${episode}.${' '}
                        <a href=${seasonHref}>Go to the season</a>
                    </div>`
                }
            </div>
        </div>
    `;
}

// Tapping a control must not take focus from the note box: on a phone that puts
// the keyboard away.
const keepFocus = (e) => e.preventDefault();

function OpenEpisode({ season, ep, onBack }) {
    const { data, error, actions, refreshAfterMove } = season;
    const meId = data.me?.id ?? null;
    const screenRef = useRef(null);
    const listRef = useRef(null);
    const inputRef = useRef(null);
    const keyboard = useKeyboard(screenRef);
    const draft = useDraft(`${data.season.id}:${ep.episode}`);
    const episode = useEpisode({ ep, meId, actions, draft, inputRef });
    const timer = useWatchTimer({
        session: ep.session,
        adjustSecs: ep.adjust_secs ?? 0,
        serverSkewMs: data.serverSkewMs,
        onAction: (action) => actions.setTimer(ep.episode, action),
        onAdjust: (secs) => actions.setOffsetAdjust(ep.episode, secs),
        onSkip: (delta) => actions.setTimerSkip(ep.episode, delta),
    });
    useTimerSync(season, ep.episode, timer.phase === 'running' || timer.phase === 'paused');

    const [menuOpen, setMenuOpen] = useState(false);
    const [moving, setMoving] = useState(false);

    // Where the reader is, as of the last scroll or change: at the end or not, and
    // each note from the top of the view down.
    const placeRef = useRef({ atEnd: true, notes: [] });
    const measure = () => {
        const list = listRef.current;
        const { top, height } = list.getBoundingClientRect();
        const all = [...list.querySelectorAll('.post')].map((note) => {
            const box = note.getBoundingClientRect();
            return { id: note.id, top: box.top - top, bottom: box.bottom - top };
        });
        placeRef.current = {
            atEnd: list.scrollHeight - list.scrollTop - height < 24,
            notes: all.filter((note) => note.bottom > 0),
        };
        return all;
    };

    // Opens on the latest notes, and stays with them when the list gets shorter:
    // the keyboard opening, or the note box growing, takes room from its bottom.
    // Unless a note is being edited, which is then what has to stay in view.
    useLayoutEffect(() => {
        const list = listRef.current;
        const keepUp = () => {
            const editor = document.activeElement?.closest('.episode-list .post-edit');
            if (editor) editor.scrollIntoView({ block: 'nearest' });
            else if (placeRef.current.atEnd) list.scrollTop = list.scrollHeight;
            measure();
        };
        keepUp();
        const observer = new ResizeObserver(keepUp);
        observer.observe(list);
        return () => observer.disconnect();
    }, []);

    // A refetch does not move the reader. The browser's own way of seeing to that
    // is turned off in phone.css: Safari lacks it, and the two would add up.
    useLayoutEffect(() => {
        const { notes } = placeRef.current;
        const shift = placeShift(notes, measure());
        if (shift !== 0) listRef.current.scrollTop += shift;
        measure();
    }, [ep.posts]);

    // A note goes wherever its time puts it, which need not be the end, so the one
    // just posted is found by id once it arrives.
    const postedRef = useRef(null);
    useEffect(() => {
        const note = postedRef.current && document.getElementById(`post-${postedRef.current}`);
        if (!note) return;
        postedRef.current = null;
        note.scrollIntoView({ block: 'nearest' });
    }, [ep.posts]);
    const post = (body) => episode.submitPost(body, { onPosted: (id) => (postedRef.current = id) });

    const { show, number } = seasonParts(data.season, data.season.show);
    const items = episodeMenuItems({ ep, meId, phase: timer.phase, myCount: episode.myCount });
    const hidden = hiddenNotesLabel(ep);

    return html`
        <div class=${'phone episode-screen' + (keyboard ? ' keyboard' : '')} ref=${screenRef}>
            <div class="episode-top">
                <${ScreenHead}
                    title=${`Episode ${ep.episode}`}
                    subtitle=${`${show} · ${number}`}
                    onBack=${onBack}
                    onMenu=${items.length > 0 && (() => setMenuOpen(true))}
                    menuOpen=${menuOpen}
                />
                ${meId && html`<${EpisodeClock} timer=${timer} myCount=${episode.myCount} />`}
            </div>
            ${error && html`<div class="error">${error}</div>`}
            ${
                // Kept off the list, which opens at its end and would leave this
                // scrolled out of sight.
                hidden &&
                html`<div class="hidden-notes">
                    <span>🔒 ${hidden}</span>
                    ${
                        meId &&
                        html`<button type="button" onClick=${() => actions.reveal(ep.episode)}>
                            Show
                        </button>`
                    }
                </div>`
            }
            <div class="episode-list" ref=${listRef} onScroll=${measure}>
                ${episode.skips && html`<p class="episode-skip-line">${episode.skips}</p>`}
                <${PostList}
                    placed=${episode.placed}
                    meId=${meId}
                    onReply=${episode.startReply}
                    onDelete=${actions.removePost}
                    editingId=${episode.editingId}
                    onStartEdit=${episode.setEditingId}
                    onCancelEdit=${() => episode.setEditingId(null)}
                    onSaveEdit=${episode.saveEdit}
                    menuFor=${episode.menuFor}
                    onToggleMenu=${episode.toggleMenu}
                    onReact=${episode.react}
                />
            </div>
            ${
                meId &&
                html`<${Dock}
                    draft=${draft}
                    inputRef=${inputRef}
                    onPost=${post}
                    onCancelReply=${episode.cancelReply}
                />`
            }
            ${
                menuOpen &&
                html`<${EpisodeMenu}
                    items=${items}
                    timer=${timer}
                    mySkip=${episode.mySkip}
                    onStatus=${(status, reason) => actions.setStatus(ep.episode, status, reason)}
                    onMove=${() => setMoving(true)}
                    onHide=${() => actions.hide(ep.episode)}
                    onClose=${() => setMenuOpen(false)}
                />`
            }
            ${
                moving &&
                html`<${MoveNotesDialog}
                    season=${data.season}
                    episode=${ep.episode}
                    count=${episode.myCount}
                    onMoved=${async () => {
                        await refreshAfterMove();
                        setMoving(false);
                    }}
                    onCancel=${() => setMoving(false)}
                />`
            }
        </div>
    `;
}

const NUDGES = [
    [-60, '−1m'],
    [-15, '−15s'],
    [15, '+15s'],
    [60, '+1m'],
];

// The clock, and what moves it. With a live timer the buttons skip it; with none
// they correct notes already posted, which is why that row says so.
function EpisodeClock({ timer, myCount }) {
    const { phase, offset, pendingAdjust } = timer;
    const nudges = (act, middle) => html`
        <div class="clock-row">
            ${NUDGES.slice(0, 2).map(
                ([delta, text]) =>
                    html`<button type="button" class="clock-btn" onClick=${() => act(delta)}>
                        ${text}
                    </button>`,
            )}
            ${middle}
            ${NUDGES.slice(2).map(
                ([delta, text]) =>
                    html`<button type="button" class="clock-btn" onClick=${() => act(delta)}>
                        ${text}
                    </button>`,
            )}
        </div>
    `;

    if (phase === 'none' || phase === 'expired') {
        return html`
            <div class="clock">
                ${phase === 'expired' && html`<p class="clock-note">Timer expired</p>`}
                <button
                    type="button"
                    class="clock-start"
                    onMouseDown=${keepFocus}
                    onClick=${timer.start}
                >
                    Start watching
                </button>
                ${
                    showsCorrection({ phase, myCount, adjustSecs: pendingAdjust }) &&
                    html`<div class="clock-correct">
                        <p class="clock-note">Move notes you've already posted</p>
                        ${nudges(
                            timer.nudgeAdjust,
                            html`<span class="clock-total">${formatAdjust(pendingAdjust)}</span>`,
                        )}
                        <button
                            type="button"
                            class=${'clock-reset' + (pendingAdjust === 0 ? ' off' : '')}
                            onClick=${timer.resetAdjust}
                        >
                            Reset
                        </button>
                    </div>`
                }
            </div>
        `;
    }

    const running = phase === 'running';
    // Without formatOffset's plus sign, which marks a note's place, not a clock.
    const time = formatOffset(offset).slice(1);
    return html`
        <div class="clock">
            <button
                type="button"
                class=${'clock-time' + (running ? '' : ' paused')}
                aria-label=${running ? `Pause timer at ${time}` : `Resume timer from ${time}`}
                onMouseDown=${keepFocus}
                onClick=${timer.togglePause}
            >
                ${time}${!running && html`<span class="clock-state">Paused</span>`}
            </button>
            ${nudges(
                timer.skip,
                html`<button
                    type="button"
                    class="clock-btn clock-pause"
                    aria-label=${running ? 'Pause' : 'Resume'}
                    onClick=${timer.togglePause}
                >
                    <${Icon} name=${running ? 'pause' : 'play'} />
                </button>`,
            )}
        </div>
    `;
}

// The note box, always in reach. Nothing here is ever disabled: a disabled button
// lets a tap through to the page, which would put the keyboard away. The submit
// guard is what refuses an empty note or a second send.
function Dock({ draft, inputRef, onPost, onCancelReply }) {
    const { body, replyTo } = draft;
    const { busy, submit, keyDown } = usePostForm({ draft, onPost });
    return html`
        <form class="dock post-form" onSubmit=${submit}>
            ${
                replyTo &&
                html`<div class="reply-chip">
                    <span class="reply-chip-text"
                        >↰ ${replyTo.author_name}: ${replyTo.snippet}</span
                    >
                    <button
                        type="button"
                        class="post-action"
                        aria-label="Cancel reply"
                        onMouseDown=${keepFocus}
                        onClick=${onCancelReply}
                    >
                        <${Icon} name="x" />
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
                    aria-label="Write a note"
                    value=${body}
                    onInput=${(e) => draft.setBody(e.target.value)}
                    onKeyDown=${keyDown}
                ></textarea>
            </div>
            <button
                type="submit"
                class="send-btn"
                aria-label=${busy ? 'Posting' : 'Post'}
                aria-busy=${busy}
                aria-disabled=${busy || !body.trim()}
                onMouseDown=${keepFocus}
            >
                ${busy ? html`<span class="spinner" aria-hidden="true"></span>` : html`<${Icon} name="arrowUp" />`}
            </button>
        </form>
    `;
}

function EpisodeMenu({ items, timer, mySkip, onStatus, onMove, onHide, onClose }) {
    const [choosingReason, setChoosingReason] = useState(false);
    // Every item closes the sheet first, then acts.
    const choose = (act) => () => {
        onClose();
        act();
    };

    if (choosingReason) {
        return html`
            <${Sheet} key="reason" label="Won't watch" onClose=${onClose}>
                ${SKIP_REASONS.map(
                    ([value, text]) => html`
                        <button
                            key=${value}
                            type="button"
                            class="sheet-item"
                            aria-pressed=${mySkip?.reason === value}
                            onClick=${choose(
                                () => mySkip?.reason !== value && onStatus('skipping', value),
                            )}
                        >
                            ${text}
                        </button>
                    `,
                )}
                ${
                    mySkip &&
                    html`<button
                        type="button"
                        class="sheet-item"
                        onClick=${choose(() => onStatus(null, null))}
                    >
                        I'll watch it
                    </button>`
                }
            <//>
        `;
    }

    const ITEMS = {
        restart: () =>
            html`<${ConfirmButton}
                class="sheet-item"
                icon="restart"
                label="Restart"
                question="Restart from zero?"
                hint="Press again to restart the timer from zero."
                onConfirm=${choose(timer.start)}
            />`,
        stop: () =>
            html`<${ConfirmButton}
                class="sheet-item"
                icon="stop"
                label="Stop"
                question="Stop and lose your place?"
                hint="Press again to stop the timer and lose its place."
                onConfirm=${choose(timer.stop)}
            />`,
        wontWatch: () =>
            html`<button type="button" class="sheet-item" onClick=${() => setChoosingReason(true)}>
                <${Icon} name="skipForward" />
                ${mySkip ? `Won't watch ${mySkip.reason}` : "Won't watch"}
            </button>`,
        move: () =>
            html`<button type="button" class="sheet-item" onClick=${choose(onMove)}>
                <${Icon} name="move" />Move comments
            </button>`,
        hide: () =>
            html`<button type="button" class="sheet-item" onClick=${choose(onHide)}>
                <${Icon} name="eyeOff" />Hide discussion
            </button>`,
    };
    return html`<${Sheet} key="actions" label="This episode" onClose=${onClose}>
        ${items.map((item) => ITEMS[item]())}
    <//>`;
}
