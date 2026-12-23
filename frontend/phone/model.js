// The decisions behind the phone screens, kept apart from the components so they
// can be tested without a DOM.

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
