import { useState, useEffect, useCallback } from 'preact/hooks';
import { api } from './api.js';
import { useRefreshGuard, useRefreshOnFocus } from './hooks.js';
import { withServerSkew } from './utils.js';

// The feed and its unread count.
//
// Fetches through useRefreshGuard like every other fetch in the app, so a slow
// response cannot overwrite a newer one, and refetches on focus so the badge is
// right after the tab has been in the background.
export function useFeed({ enabled }) {
    const [data, setData] = useState(null);
    const [error, setError] = useState(null);
    // Whether the badge has been cleared optimistically. Deliberately separate
    // from the per-event `unread` flags, which keep their marks until the next
    // fetch — otherwise every mark would vanish from under you at the moment
    // you opened the panel to read them.
    const [seen, setSeen] = useState(false);

    const fetchFeed = useCallback(
        async () => withServerSkew(await api('/api/feed'), Date.now()),
        [],
    );
    const applyFeed = useCallback((next) => {
        setData(next);
        setSeen(false);
    }, []);
    const { refresh: guarded, beginMutation, endMutation } = useRefreshGuard(fetchFeed, applyFeed);

    // Every feed route refuses someone off the roster, so for them `enabled` is
    // false and nothing here ever makes a request.
    const refresh = useCallback(async () => (enabled ? guarded() : false), [enabled, guarded]);
    useRefreshOnFocus(refresh, setError);

    useEffect(() => {
        refresh().catch((err) => setError(err.message));
    }, [refresh]);

    const markSeen = useCallback(async () => {
        setSeen(true);
        // Brackets the same optimistic-write race every other mutation in this
        // app guards against: a focus refetch landing between the optimistic
        // setSeen(true) and this POST resolving would otherwise apply a
        // response fetched before the server was stamped, carrying the old
        // unread_count — the badge would come back and stay wrong until some
        // later fetch. beginMutation defers that refetch until endMutation
        // below lets it through.
        beginMutation();
        try {
            // The empty body is not a payload — the server stamps its own clock
            // and ignores whatever arrives. It is the content type that matters:
            // the route requires it so that a cross-site POST has to clear a
            // preflight first (see the route in src/index.js), and a request
            // announcing JSON should carry some.
            await api('/api/feed/seen', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: '{}',
            });
        } catch {
            // Not worth a banner in the header: the badge coming back is the
            // whole story, and the next open retries it.
            setSeen(false);
        } finally {
            endMutation();
        }
    }, [beginMutation, endMutation]);

    const unread = seen ? 0 : (data?.unread_count ?? 0);

    return { data, error, unread, refresh, markSeen };
}
