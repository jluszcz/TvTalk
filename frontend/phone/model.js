// The decisions behind the phone screens, kept apart from the components so they
// can be tested without a DOM.

import { sessionOffsetSecs } from '../../shared/session.js';
import { selectableSeasons } from '../utils.js';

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
