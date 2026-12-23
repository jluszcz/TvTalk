import { describe, it, expect } from 'vitest';
import { createDraftStore } from '../../frontend/drafts.js';
import { bodyAfterPost } from '../../frontend/utils.js';

describe('createDraftStore', () => {
    it('starts empty and keeps episodes apart', () => {
        const store = createDraftStore();
        store.update('45:1', { body: 'called it' });
        expect(store.get('45:1')).toEqual({ body: 'called it', replyTo: null });
        expect(store.get('45:2')).toEqual({ body: '', replyTo: null });
    });

    it('clears a posted note with nobody subscribed, as when its screen has closed', () => {
        const store = createDraftStore();
        const stop = store.subscribe('45:1', () => {});
        store.update('45:1', { body: 'called it' });
        stop();
        store.update('45:1', (d) => ({ body: bodyAfterPost(d.body, 'called it') }));
        expect(store.get('45:1').body).toBe('');
    });

    it('still refuses a second submit after leaving and coming back mid-post', () => {
        const store = createDraftStore();
        expect(store.guard('45:1').begin()).toBe(true);
        expect(store.guard('45:1').begin()).toBe(false);
    });
});
