import { describe, it, expect } from 'vitest';
import { createFeedOpening } from '../../frontend/feed-opening.js';

describe('createFeedOpening', () => {
    const old = { events: ['old'] };
    const fresh = { events: ['fresh'] };
    const later = { events: ['later'] };

    it('shows what it has, unstamped, until the fresh list arrives', () => {
        const opening = createFeedOpening();
        opening.open(old);
        expect(opening.receive(old)).toEqual({ shown: old, stamp: false });
        expect(opening.receive(fresh)).toEqual({ shown: fresh, stamp: true });
    });

    it('stamps once per opening and holds the marks against later refetches', () => {
        const opening = createFeedOpening();
        opening.open(null);
        opening.receive(fresh);
        expect(opening.receive(fresh)).toEqual({ shown: fresh, stamp: false });
        expect(opening.receive(later)).toEqual({ shown: fresh, stamp: false });
    });

    it('takes the next list when opened again', () => {
        const opening = createFeedOpening();
        opening.open(null);
        opening.receive(fresh);
        opening.open(fresh);
        expect(opening.receive(later)).toEqual({ shown: later, stamp: true });
    });
});
