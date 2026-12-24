import { useState, useEffect, useCallback, useRef } from 'preact/hooks';
import { createRefreshGuard } from './refresh-guard.js';
import { createSubmitGuard } from './submit-guard.js';
import { parseRoute } from './routes.js';

// The theme in effect before anything has been rendered: a manual choice if one
// was stored, otherwise whatever the OS asks for. Shared by useTheme's initial
// state; nothing else needs to know which theme won.
function preferredTheme() {
    const stored = localStorage.getItem('theme');
    if (stored === 'light' || stored === 'dark') return stored;
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function useTheme() {
    const [theme, setTheme] = useState(preferredTheme);

    useEffect(() => {
        document.documentElement.dataset.theme = theme;
        localStorage.setItem('theme', theme);
    }, [theme]);

    useEffect(() => {
        const mq = window.matchMedia('(prefers-color-scheme: dark)');
        const handler = (e) => {
            // Manual override in localStorage takes priority; only follow OS if none set.
            const stored = localStorage.getItem('theme');
            if (stored === 'light' || stored === 'dark') return;
            setTheme(e.matches ? 'dark' : 'light');
        };
        mq.addEventListener('change', handler);
        return () => mq.removeEventListener('change', handler);
    }, []);

    const toggle = useCallback(() => setTheme((t) => (t === 'dark' ? 'light' : 'dark')), []);

    return { theme, toggle };
}

// Guards a shared-resource refetch against races with optimistic mutations.
// The rules live in `createRefreshGuard` (refresh-guard.js), which is where they
// are tested; this hook is the wiring that gives them a fetcher and somewhere to
// put the data.
//
// `fetcher` returns the data; `apply` writes it to state. refresh() resolves
// true when the response was applied and false when it was stale or deferred.
export function useRefreshGuard(fetcher, apply) {
    // One guard per mounted component, created on first render and kept for the
    // component's life — its counters are the state being guarded.
    const guardRef = useRef(null);
    if (guardRef.current === null) guardRef.current = createRefreshGuard();
    const guard = guardRef.current;

    const refresh = useCallback(async () => {
        const token = guard.startFetch();
        if (token === null) return false;
        try {
            const data = await fetcher();
            if (!guard.isCurrent(token)) return false;
            apply(data);
            return true;
        } finally {
            guard.endFetch();
        }
    }, [guard, fetcher, apply]);

    const beginMutation = useCallback(() => guard.beginMutation(), [guard]);

    const endMutation = useCallback(() => {
        // Best-effort: the mutation's own error banner already reflects
        // reality, and the next focus refresh retries.
        if (guard.endMutation()) refresh().catch(() => {});
    }, [guard, refresh]);

    return { refresh, beginMutation, endMutation };
}

// Wiring around createSubmitGuard: one guard per mounted form, kept for the
// form's life. `busy` is component state purely so the button can render a
// spinner — the guard, not the state, decides whether a submit or a cancel is
// allowed, so the rules stay in one testable place. `existing` is a guard that
// outlives this form, for a note that does.
export function useSubmitGuard(existing) {
    const guardRef = useRef(existing ?? null);
    if (guardRef.current === null) guardRef.current = createSubmitGuard();
    const guard = guardRef.current;
    const [busy, setBusy] = useState(false);

    // Resolves whatever `action` resolves, or false when the guard refused —
    // callers distinguish "posted" from "not posted" on that.
    const run = useCallback(
        async (text, action) => {
            if (!guard.canSubmit(text) || !guard.begin()) return false;
            setBusy(true);
            try {
                return await action(text.trim());
            } finally {
                guard.end();
                setBusy(false);
            }
        },
        [guard],
    );

    const canCancel = useCallback(() => guard.canCancel(), [guard]);

    // The guard as well as the state: one that outlives its form may still be busy
    // with a submit made before this form was mounted.
    return { busy: busy || !guard.canCancel(), run, canCancel };
}

// The current route, and the ways to change it. The routes themselves are
// routes.js; this is the History API around them, small enough that a router
// library would cost more than it saves.
//
// Links are ordinary hrefs, so copy-link, middle-click, and a modified click all
// work; a plain click is intercepted here and becomes a pushState instead of a
// page load.
//
// Every entry pushed here records its `depth`, how many entries this app has
// opened before it, which is how goBack knows whether Back stays in the app, and
// an `id` of its own, so what is remembered about one visit to an address is not
// mistaken for another's.
// A route carries `via`, how it was reached: 'push' for a link, 'back' for
// goBack, 'pop' for the browser's own Back and Forward.
export function useRoute() {
    const [route, setRoute] = useState(() => parseRoute(window.location));

    const navigate = useCallback((path) => {
        const depth = (window.history.state?.depth ?? 0) + 1;
        window.history.pushState({ depth, id: crypto.randomUUID() }, '', path);
        setRoute({ ...parseRoute(window.location), via: 'push' });
    }, []);

    // Set while a Back this app asked for is on its way to popstate.
    const goingBackRef = useRef(false);

    // To wherever this was opened from, or to `fallbackPath` when the app was
    // opened right here and Back would leave it.
    const goBack = useCallback((fallbackPath) => {
        // Back takes a moment to arrive, and until it does the entry still reads as
        // the one being left: a second tap would go back twice.
        if (goingBackRef.current) return;
        if ((window.history.state?.depth ?? 0) > 0) {
            goingBackRef.current = true;
            window.history.back();
            return;
        }
        window.history.replaceState(window.history.state, '', fallbackPath);
        setRoute({ ...parseRoute(window.location), via: 'back' });
    }, []);

    // Back and Forward, and a hash edited by hand.
    useEffect(() => {
        const handler = () => {
            const via = goingBackRef.current ? 'back' : 'pop';
            goingBackRef.current = false;
            setRoute({ ...parseRoute(window.location), via });
        };
        window.addEventListener('popstate', handler);
        return () => window.removeEventListener('popstate', handler);
    }, []);

    useEffect(() => {
        const handler = (e) => {
            if (e.defaultPrevented || e.button !== 0) return;
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
            const link = e.target.closest?.('a[href]');
            if (!link || link.target || link.origin !== window.location.origin) return;
            e.preventDefault();
            const path = link.pathname + link.hash;
            // A link to where you already are adds nothing to go Back to, but it is
            // still an arrival: the season view scrolls to the episode it names.
            if (path !== window.location.pathname + window.location.hash) navigate(path);
            else setRoute(parseRoute(window.location));
        };
        document.addEventListener('click', handler);
        return () => document.removeEventListener('click', handler);
    }, [navigate]);

    return { route, setRoute, navigate, goBack };
}

// Refetch when the tab regains focus, so changes other people made while this
// tab was in the background show up without a reload.
export function useRefreshOnFocus(refresh, onError) {
    useEffect(() => {
        const handler = () => {
            if (document.visibilityState !== 'visible') return;
            refresh().then(
                // A discarded stale response says nothing about server health —
                // only clear the banner when the data actually applied.
                (applied) => applied && onError(null),
                (err) => onError(err.message),
            );
        };
        document.addEventListener('visibilitychange', handler);
        window.addEventListener('focus', handler);
        return () => {
            document.removeEventListener('visibilitychange', handler);
            window.removeEventListener('focus', handler);
        };
    }, [refresh, onError]);
}
