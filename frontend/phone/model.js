// The decisions behind the phone screens, kept apart from the components so they
// can be tested without a DOM.

import { sessionOffsetSecs } from '../../shared/session.js';
import {
    collapseShows,
    isFullyWatched,
    selectableSeasons,
    sortBySeenCount,
    sortSeasons,
} from '../utils.js';

// What the episode screen's ⋯ sheet offers, in order. Restart and Stop need a
// timer that is still live, matching the desktop controls.
export function episodeMenuItems({ ep, meId, phase, myCount }) {
    if (!meId) return [];
    const live = phase === 'running' || phase === 'paused';
    return [
        ...(live ? ['restart', 'stop'] : []),
        'wontWatch',
        ...(myCount > 0 ? ['move'] : []),
        ...(ep.hideable ? ['hide'] : []),
    ];
}

// Whether to offer moving notes already posted. Only with no live timer, when the
// skip buttons are not there to be mistaken for it, and only when there is
// something to move or a correction to take back.
export function showsCorrection({ phase, myCount, adjustSecs }) {
    if (phase === 'running' || phase === 'paused') return false;
    return myCount > 0 || adjustSecs !== 0;
}

// iOS does not report its keyboard, only that less of the page is visible. More
// than a browser toolbar's worth is a keyboard, unless a pinch explains it.
const KEYBOARD_MIN_PX = 150;

export function isKeyboardOpen({ layoutHeight, viewportHeight, scale }) {
    return scale <= 1 && layoutHeight - viewportHeight > KEYBOARD_MIN_PX;
}

export function findEpisode(data, number) {
    return data.episodes.find((ep) => ep.episode === number) ?? null;
}

// Whose notes Show would open, "7 notes from Frank, Grace", or '' when it would
// open none. A partner's notes show on a locked episode, so an author with one
// on screen is not someone behind the lock.
export function hiddenNotesLabel(ep) {
    const hidden = ep.readable ? 0 : ep.count - ep.posts.length;
    if (hidden === 0) return '';
    const shown = new Set(ep.posts.map((p) => p.author_name));
    const names = ep.authors.filter((a) => !a.mine && !shown.has(a.name)).map((a) => a.name);
    return `${hidden} ${hidden === 1 ? 'note' : 'notes'} from ${names.join(', ')}`;
}

// Which screen a resolved address shows. Only a roster member has a Watch or an
// Activity to look at, so for anyone else both are Shows.
export function phoneScreen(target, onRoster) {
    if (target.episode != null) return 'episode';
    if (target.seasonId != null) return 'season';
    if (target.showId != null) return 'show';
    if (!onRoster) return 'shows';
    return target.tab ?? 'watch';
}

export function activeTab(screen) {
    return screen === 'watch' || screen === 'activity' ? screen : 'shows';
}

// Which way a screen slides in, or null for not at all. Never for the browser's
// own Back: on iOS that is an edge swipe, which has already moved the page.
export function slideFor(via, screen) {
    if (via === 'back') return 'back';
    const isTab = activeTab(screen) === screen;
    return via === 'push' && !isTab ? 'in' : null;
}

// What Watch shows: the episode with a live timer, the caller's current seasons
// with the episode each row starts at, and the shows they could add. `me` is
// their board column. A season can shrink below the last episode reached in it,
// so the row stays within the season as it is now.
export function watchContents({ me, shows, seasons, liveSession, nowMs }) {
    const showsById = new Map(shows.map((show) => [show.id, show]));
    const seasonsById = new Map(seasons.map((season) => [season.id, season]));
    const pickOf = (show) => seasonsById.get(me.currently_watching?.[show.id]);

    const isLive = sessionOffsetSecs(liveSession, nowMs) !== null;
    const season = isLive ? seasonsById.get(liveSession.season_id) : null;
    return {
        live: season
            ? { show: showsById.get(season.show_id), season, episode: liveSession.episode }
            : null,
        current: shows.filter(pickOf).map((show) => {
            const pick = pickOf(show);
            const startAt = Math.min(pick.my_last_episode ?? 1, pick.episode_count);
            return { show, season: pick, startAt };
        }),
        addable: shows.filter(
            (show) => !pickOf(show) && selectableSeasons(seasons, me.id, show.id).length > 0,
        ),
    };
}

// The seasons in the order the Shows and show screens list them.
export function inOrder(seasons, { sortMode, userCount, shows }) {
    const sort = sortMode === 'seen' ? sortBySeenCount : sortSeasons;
    return sort(seasons, userCount, shows);
}

const isWatching = (user, season) => user.currently_watching?.[season.show_id] === season.id;

// The Shows screen: a section per show, listing its only season, or the ones
// someone is watching now. A show can run to fifty seasons, which are one tap
// away on its own screen.
export function showsSections({ shows, seasons, users, sortMode }) {
    const order = { sortMode, userCount: users.length, shows };
    return inOrder(collapseShows(seasons), order).map((entry) => {
        const all = entry.group ? entry.seasons : [entry];
        const listed = entry.group
            ? all.filter((season) => users.some((user) => isWatching(user, season)))
            : all;
        return {
            show: shows.find((show) => show.id === entry.show_id),
            seasons: inOrder(listed, order),
            total: all.length,
        };
    });
}

// One season's line: who is on it now, and how many columns have seen it.
export function seasonSummary(season, users, meId) {
    const watching = users.filter((user) => isWatching(user, season));
    const mine = watching.some((user) => user.id === meId);
    const others = watching.filter((user) => user.id !== meId).map((user) => user.name);
    return {
        watching: mine ? ['You', ...others] : others,
        seen: season.watched_by.length,
        of: users.length,
        complete: isFullyWatched(season, users.length),
    };
}

const PULL_ARMED_PX = 64;
const PULL_MAX_PX = 96;

// How far a finger has pulled a list down, and whether letting go there would
// refresh it. The list follows at half speed. Only from its top, and only when
// the movement is more down than across: a row that scrolls sideways is not a
// pull.
export function pullState({ startTop, dx, dy }) {
    const pulling = startTop <= 0 && dy > Math.abs(dx);
    const distance = pulling ? Math.min(dy / 2, PULL_MAX_PX) : 0;
    return { distance, armed: distance >= PULL_ARMED_PX };
}

// How far to scroll so that notes arriving or leaving do not move the reader.
// Both lists are `{ id, top }` in order: the notes in view or below it before
// the change, and every note after it. Follows the first that is in both.
export function placeShift(before, after) {
    const tops = new Map(after.map(({ id, top }) => [id, top]));
    const kept = before.find(({ id }) => tops.has(id));
    return kept ? tops.get(kept.id) - kept.top : 0;
}

// What to say when a change fails after its screen has closed. `episode` is set
// when it was a note being posted there.
export function settledAwayMessage({ message, episode }) {
    return episode == null
        ? `Your last change wasn't saved. ${message}`
        : `Your note on Episode ${episode} wasn't posted, and is still in its box. ${message}`;
}
