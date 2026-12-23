import { describe, it, expect } from 'vitest';
import {
    episodeMenuItems,
    showsCorrection,
    isKeyboardOpen,
    findEpisode,
    hiddenNotesLabel,
} from '../../frontend/phone/model.js';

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
        expect(showsCorrection({ phase, myCount, adjustSecs })).toBe(shown),
    );
});

describe('isKeyboardOpen', () => {
    it.each([
        [844, 508, 1, true],
        [844, 760, 1, false], // Safari's toolbar, not a keyboard
        [844, 422, 2, false], // pinch zoom
    ])('%i to %i at %ix: %s', (layoutHeight, viewportHeight, scale, open) =>
        expect(isKeyboardOpen({ layoutHeight, viewportHeight, scale })).toBe(open),
    );
});

describe('findEpisode', () => {
    it('is null past the end of the season', () => {
        const data = { episodes: [{ episode: 1 }] };
        expect(findEpisode(data, 1)).toBe(data.episodes[0]);
        expect(findEpisode(data, 99)).toBeNull();
    });
});

describe('hiddenNotesLabel', () => {
    const bob = { name: 'Bob', mine: true };
    const carol = { name: 'Carol', mine: false };
    const frank = { name: 'Frank', mine: false };
    const grace = { name: 'Grace', mine: false };
    it.each([
        [
            { readable: false, count: 7, authors: [frank, grace], posts: [] },
            '7 notes from Frank, Grace',
        ],
        [{ readable: false, count: 1, authors: [frank], posts: [] }, '1 note from Frank'],
        // A partner's notes are never hidden, so they are not who is behind the lock.
        [
            {
                readable: false,
                count: 3,
                authors: [bob, carol, frank],
                posts: [
                    { author_name: 'Bob', mine: true },
                    { author_name: 'Carol', mine: false },
                ],
            },
            '1 note from Frank',
        ],
        [{ readable: false, count: 1, authors: [bob], posts: [{ author_name: 'Bob' }] }, ''],
        [{ readable: true, count: 1, authors: [frank], posts: [{ author_name: 'Frank' }] }, ''],
    ])('%o', (ep, label) => expect(hiddenNotesLabel(ep)).toBe(label));
});
