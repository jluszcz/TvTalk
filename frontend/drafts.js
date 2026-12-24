import { useState, useCallback, useLayoutEffect } from 'preact/hooks';
import { createSubmitGuard } from './submit-guard.js';

const EMPTY = { body: '', replyTo: null };

// Unsent notes by episode, held outside any component so that leaving an episode
// keeps what was typed, and a post that finishes after its screen has closed
// still clears the text it sent. In memory only: a reload starts afresh.
export function createDraftStore() {
    const drafts = new Map();
    const guards = new Map();
    const listeners = new Map();

    const notify = (key) => listeners.get(key)?.forEach((fn) => fn());

    return {
        get: (key) => drafts.get(key) ?? EMPTY,

        update(key, change) {
            const current = drafts.get(key) ?? EMPTY;
            const patch = typeof change === 'function' ? change(current) : change;
            drafts.set(key, { ...current, ...patch });
            notify(key);
        },

        subscribe(key, fn) {
            if (!listeners.has(key)) listeners.set(key, new Set());
            listeners.get(key).add(fn);
            return () => listeners.get(key).delete(fn);
        },

        // One submit guard per episode, for the same reason as the text: coming
        // back while a post is still going must not let it be sent again. Tells
        // subscribers when it changes, so a returning screen's spinner stops.
        guard(key) {
            if (!guards.has(key)) {
                const guard = createSubmitGuard();
                guards.set(key, {
                    ...guard,
                    begin() {
                        const began = guard.begin();
                        if (began) notify(key);
                        return began;
                    },
                    end() {
                        guard.end();
                        notify(key);
                    },
                });
            }
            return guards.get(key);
        },
    };
}

const store = createDraftStore();

// The draft for one key, in the shape useLocalDraft (use-episode.js) returns.
export function useDraft(key) {
    const [, rerender] = useState(0);
    // Before paint, so nothing can change between drawing a draft and watching it.
    useLayoutEffect(() => store.subscribe(key, () => rerender((n) => n + 1)), [key]);

    const set = useCallback(
        (field, value) =>
            store.update(key, (draft) => ({
                [field]: typeof value === 'function' ? value(draft[field]) : value,
            })),
        [key],
    );
    return {
        ...store.get(key),
        setBody: (value) => set('body', value),
        setReplyTo: (value) => set('replyTo', value),
        guard: store.guard(key),
    };
}
