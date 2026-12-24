import { describe, it, expect } from 'vitest';
import {
    episodeMenuItems,
    showsCorrection,
    isKeyboardOpen,
    findEpisode,
    hiddenNotesLabel,
    phoneScreen,
    activeTab,
    slideFor,
    watchContents,
    showsSections,
    seasonSummary,
    pullState,
    placeShift,
    settledAwayMessage,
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

describe('phoneScreen', () => {
    const at = (t) => ({ showId: null, seasonId: null, episode: null, ...t });
    it.each([
        [at({}), true, 'watch'],
        [at({}), false, 'shows'],
        [at({ tab: 'activity' }), true, 'activity'],
        [at({ tab: 'activity' }), false, 'shows'],
        [at({ tab: 'shows' }), true, 'shows'],
        [at({ showId: 1 }), true, 'show'],
        [at({ showId: 1, seasonId: 70 }), true, 'season'],
        [at({ showId: 1, seasonId: 70, episode: 3 }), false, 'episode'],
    ])('%o, on the roster %s: %s', (target, onRoster, screen) =>
        expect(phoneScreen(target, onRoster)).toBe(screen),
    );
});

describe('activeTab', () => {
    it.each([
        ['watch', 'watch'],
        ['activity', 'activity'],
        ['shows', 'shows'],
        ['show', 'shows'],
        ['season', 'shows'],
    ])('%s lights %s', (screen, tab) => expect(activeTab(screen)).toBe(tab));
});

describe('slideFor', () => {
    it.each([
        ['push', 'season', 'in'],
        ['push', 'episode', 'in'],
        ['push', 'activity', null], // switching tabs
        ['back', 'shows', 'back'],
        ['back', 'season', 'back'],
        ['pop', 'season', null], // an edge swipe, which iOS has already animated
        [undefined, 'season', null], // the first screen
    ])('%s to %s: %s', (via, screen, slide) => expect(slideFor(via, screen)).toBe(slide));
});

describe('watchContents', () => {
    const shows = [
        { id: 1, name: 'Survivor' },
        { id: 2, name: 'The Traitors' },
    ];
    const seasons = [
        { id: 70, show_id: 1, number: 47, episode_count: 5, watched_by: [], my_last_episode: 9 },
        { id: 80, show_id: 2, number: 2, episode_count: 12, watched_by: [], my_last_episode: null },
    ];
    const me = { id: 'a', currently_watching: { 1: 70 } };
    const nowMs = Date.parse('2026-01-01T03:00:00.000Z');
    const liveSession = {
        season_id: 80,
        episode: 4,
        elapsed_secs: 0,
        running_since: null,
        last_activity_at: '2026-01-01T00:00:00.000Z',
        adjust_secs: 0,
    };
    const contents = (over) => watchContents({ me, shows, seasons, liveSession, nowMs, ...over });

    it('finds the running episode, whether or not its season is a current pick', () =>
        expect(contents().live).toEqual({ show: shows[1], season: seasons[1], episode: 4 }));

    it('drops it once three idle hours have passed', () =>
        expect(contents({ nowMs: nowMs + 1000 }).live).toBeNull());

    it('starts the row within the season, however long the season is now', () =>
        expect(contents().current).toEqual([{ show: shows[0], season: seasons[0], startAt: 5 }]));

    it('starts at episode 1 with nothing posted or timed', () =>
        expect(
            contents({ me: { id: 'a', currently_watching: { 2: 80 } } }).current[0].startAt,
        ).toBe(1));

    it('offers only shows without a pick', () => expect(contents().addable).toEqual([shows[1]]));

    it('offers a show again once its pick is cleared, and never one fully watched', () => {
        const watched = seasons.map((s) => ({ ...s, watched_by: ['a'] }));
        const idle = { id: 'a', currently_watching: {} };
        expect(contents({ me: idle }).addable).toEqual(shows);
        expect(contents({ me: idle, seasons: watched }).addable).toEqual([]);
    });
});

describe('showsSections', () => {
    const shows = [
        { id: 1, name: 'Survivor' },
        { id: 2, name: 'The Traitors' },
        { id: 3, name: 'Alone' },
    ];
    const s = (id, show_id, number, watched_by = []) => ({ id, show_id, number, watched_by });
    const seasons = [s(70, 1, 46), s(71, 1, 47), s(80, 2, 2, ['a', 'b']), s(90, 3, 1), s(91, 3, 2)];
    const users = [
        { id: 'a', name: 'Alice', currently_watching: { 1: 71 } },
        { id: 'b', name: 'Bob & Carol', currently_watching: { 1: 71 } },
    ];
    const ids = (sections) =>
        sections.map((x) => [x.show.name, x.seasons.map((y) => y.id), x.total]);

    it('lists only what someone is watching, and finished shows last', () =>
        expect(ids(showsSections({ shows, seasons, users, sortMode: 'season' }))).toEqual([
            ['Alone', [], 2],
            ['Survivor', [71], 2],
            ['The Traitors', [80], 1],
        ]));

    it('summarises a season', () => {
        expect(seasonSummary(seasons[1], users, 'b')).toEqual({
            watching: ['You', 'Alice'],
            seen: 0,
            of: 2,
            complete: false,
        });
        expect(seasonSummary(seasons[2], users, 'b').complete).toBe(true);
    });

    it('puts the show fewest have seen first when sorted by seen count', () => {
        const some = [s(70, 1, 46, ['a']), s(71, 1, 47, ['a']), s(80, 2, 2)];
        expect(
            ids(showsSections({ shows, seasons: some, users, sortMode: 'seen' })).map(([n]) => n),
        ).toEqual(['The Traitors', 'Survivor']);
    });

    it('lists the seasons being watched in order, and counts nobody as watching otherwise', () => {
        const split = [{ ...users[0], currently_watching: { 1: 70 } }, users[1]];
        expect(ids(showsSections({ shows, seasons, users: split, sortMode: 'season' }))[1]).toEqual(
            ['Survivor', [70, 71], 2],
        );
        expect(seasonSummary(seasons[3], users, 'a').watching).toEqual([]);
    });
});

describe('pullState', () => {
    it.each([
        [
            { startTop: 0, dx: 0, dy: 60 },
            { distance: 30, armed: false },
        ],
        [
            { startTop: 0, dx: 0, dy: 128 },
            { distance: 64, armed: true },
        ],
        [
            { startTop: 0, dx: 0, dy: 900 },
            { distance: 96, armed: true },
        ],
        [
            { startTop: 40, dx: 0, dy: 200 },
            { distance: 0, armed: false },
        ],
        [
            { startTop: 0, dx: 0, dy: -50 },
            { distance: 0, armed: false },
        ],
        [
            { startTop: 0, dx: 90, dy: 80 },
            { distance: 0, armed: false },
        ], // the episode row
    ])('%o', (pull, state) => expect(pullState(pull)).toEqual(state));
});

describe('placeShift', () => {
    const before = [
        { id: 'post-7', top: -20 },
        { id: 'post-8', top: 60 },
    ];
    it('follows the first note in view when one lands above it', () =>
        expect(
            placeShift(before, [
                { id: 'post-9', top: -100 },
                { id: 'post-7', top: 55 },
                { id: 'post-8', top: 135 },
            ]),
        ).toBe(75));

    it('follows the next one when that note is gone', () =>
        expect(placeShift(before, [{ id: 'post-8', top: -20 }])).toBe(-80));

    it('stays put when nothing in view is left, or nothing was measured', () => {
        expect(placeShift(before, [{ id: 'post-9', top: 10 }])).toBe(0);
        expect(placeShift([], [{ id: 'post-9', top: 10 }])).toBe(0);
    });
});

describe('settledAwayMessage', () => {
    it('says which note was not posted, and that its text is safe', () =>
        expect(settledAwayMessage({ message: 'Offline.', episode: 3 })).toBe(
            "Your note on Episode 3 wasn't posted, and is still in its box. Offline.",
        ));

    it('speaks of a change for anything else', () =>
        expect(settledAwayMessage({ message: 'Offline.' })).toBe(
            "Your last change wasn't saved. Offline.",
        ));
});
