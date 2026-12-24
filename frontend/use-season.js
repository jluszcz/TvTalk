import { useState, useEffect, useLayoutEffect, useCallback, useRef } from 'preact/hooks';
import { api } from './api.js';
import { useRefreshGuard, useRefreshOnFocus } from './hooks.js';
import { createRefreshGuard } from './refresh-guard.js';
import { withServerSkew, mergeTimer } from './utils.js';

// How often an open episode screen checks a live timer someone else may share.
const TIMER_SYNC_MS = 10_000;

// One season's discussion and everything that changes it, with no opinion about
// how it is drawn: the desktop page and the phone screens share it. `onEdited`
// runs after an edit to the season or its show has been saved. `onSettledAway`
// runs when a change finishes after the page has closed, when nothing here is on
// screen to show it: with `{ message, episode }` if it failed, `episode` being
// where a note was meant for, or with nothing if it was saved.
export function useSeason(seasonId, { onEdited, onSettledAway }) {
    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);

    // One request: the discussion response names each note's author itself, so
    // there is no roster to fetch and merge here.
    const fetchDiscussion = useCallback(
        async () => withServerSkew(await api(`/api/seasons/${seasonId}/discussion`), Date.now()),
        [seasonId],
    );

    const { refresh, beginMutation, endMutation } = useRefreshGuard(fetchDiscussion, setData);
    useRefreshOnFocus(refresh, setError);

    useEffect(() => {
        setLoading(true);
        refresh()
            .catch((err) => setError(err.message))
            .finally(() => setLoading(false));
    }, [refresh]);

    // The timer check has a guard of its own. On the one above, starting a check
    // would discard a full refresh in flight. Mutations count on both, so a
    // check already under way when a tap is made cannot undo it.
    const [timerGuard] = useState(createRefreshGuard);

    const checkTimer = useCallback(
        async (episode) => {
            const token = timerGuard.startFetch();
            if (token === null) return;
            try {
                const timer = await api(`/api/seasons/${seasonId}/episodes/${episode}/timer`);
                if (!timerGuard.isCurrent(token)) return;
                const receivedMs = Date.now();
                setData((cur) => cur && mergeTimer(cur, episode, timer, receivedMs));
            } catch {
                // The next check, or the next refetch, says the same thing.
            } finally {
                timerGuard.endFetch();
            }
        },
        [timerGuard, seasonId],
    );

    const closedRef = useRef(false);
    useLayoutEffect(() => {
        closedRef.current = false;
        return () => {
            closedRef.current = true;
        };
    }, []);
    const onSettledAwayRef = useRef(onSettledAway);
    onSettledAwayRef.current = onSettledAway;

    // Resolves true on success and false on failure so callers that need to know
    // (PostForm keeps the user's typed text on failure rather than clearing a box
    // it never actually posted) can gate on it; the other callers just ignore it.
    const mutate = useCallback(
        async (run, { suppressError, onFailure, postingTo } = {}) => {
            beginMutation();
            timerGuard.beginMutation();
            let saved = false;
            try {
                await run();
                saved = true;
                if (closedRef.current) {
                    onSettledAwayRef.current?.();
                    return true;
                }
                // Goes through the guard rather than fetching inline: called while
                // the mutation is still in flight, this defers (mutationsInFlight
                // > 0) and queues a refresh; endMutation() below then runs it once
                // the last mutation settles. fetchDiscussion() returns the whole
                // view, so there is nothing to preserve across a refresh.
                await refresh();
                setError(null);
                return true;
            } catch (err) {
                // A caller may need to know *why* it failed, not only that it
                // did: PostForm's reply chip is dropped on a 404, because the
                // chip is the thing that will keep failing. Notification only —
                // it runs before the banner decision and does not change it.
                // Saved, and only the refetch failed, with nobody left to see it.
                if (closedRef.current && saved) return true;
                onFailure?.(err);
                if (closedRef.current) {
                    if (!suppressError?.(err)) {
                        onSettledAwayRef.current?.({ message: err.message, episode: postingTo });
                    }
                    return false;
                }
                // Some failures are expected and already self-explanatory in the
                // UI (a stale timer session 409s and the chip falls back to its
                // expired state on refetch) — those skip the error banner but
                // still refresh, best-effort, so the UI reflects the rejection.
                if (suppressError?.(err)) {
                    await refresh().catch(() => {});
                } else {
                    setError(err.message);
                }
                return false;
            } finally {
                // No check is owed: the season refresh that follows covers it.
                timerGuard.endMutation();
                endMutation();
            }
        },
        [refresh, beginMutation, endMutation, timerGuard],
    );

    const reveal = (episode) =>
        mutate(() =>
            api(`/api/seasons/${seasonId}/episodes/${episode}/reveal`, { method: 'POST' }),
        );

    const hide = (episode) =>
        mutate(() =>
            api(`/api/seasons/${seasonId}/episodes/${episode}/reveal`, { method: 'DELETE' }),
        );

    // `onFailure` is how the compose box learns a reply's parent is gone; see
    // submitPost in use-episode.js, and replyTargetGone in utils.js for why that
    // matters. `onPosted` gets the new note's id as soon as the server has it,
    // before the refetch that brings the note itself.
    const addPost = (episode, body, replyToId, { onFailure, onPosted } = {}) =>
        mutate(
            async () => {
                const { post } = await api(`/api/seasons/${seasonId}/episodes/${episode}/posts`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ body, reply_to_post_id: replyToId }),
                });
                onPosted?.(post.id);
            },
            { onFailure, postingTo: episode },
        );

    const removePost = (postId) => mutate(() => api(`/api/posts/${postId}`, { method: 'DELETE' }));

    const editPost = (postId, body) =>
        mutate(() =>
            api(`/api/posts/${postId}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ body }),
            }),
        );

    const setReaction = (postId, emoji, on) =>
        mutate(() =>
            api(`/api/posts/${postId}/reactions`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ emoji, on }),
            }),
        );

    // pause/resume 409 once the session has gone stale server-side (see
    // shared/session.js) — that's not an app error, it's the expected outcome
    // of waiting too long, so it's suppressed here rather than surfaced as a
    // banner. The refetch that follows shows the session as gone and the chip
    // falls back to its expired / "Start watching" state on its own.
    const setTimer = (episode, action) =>
        mutate(
            () =>
                api(`/api/seasons/${seasonId}/episodes/${episode}/timer`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ action }),
                }),
            { suppressError: (err) => err.status === 409 },
        );

    // Absolute rather than a delta, matching the route: a retried or duplicated
    // PUT then still lands on the same total instead of compounding. The
    // accumulation that makes a run of taps add up lives entirely on
    // useWatchTimer's side, in a local total it seeds from adjust_secs — this
    // call only ever carries what that total already is.
    const setOffsetAdjust = (episode, adjustSecs) =>
        mutate(() =>
            api(`/api/seasons/${seasonId}/episodes/${episode}/offset`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ adjust_secs: adjustSecs }),
            }),
        );

    // Skip sends its own delta rather than an absolute total the way
    // setOffsetAdjust does: each tap is a distinct, intentional jump — the
    // same as pause banking a running segment — not a display total to
    // converge on, so there's no accumulation-on-retry hazard for an
    // absolute value to guard against. See useWatchTimer's skip for how a
    // failed tap still reverts exactly, regardless of what order two
    // overlapping taps' responses land in.
    const setTimerSkip = (episode, deltaSecs) =>
        mutate(
            () =>
                api(`/api/seasons/${seasonId}/episodes/${episode}/timer`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ action: 'skip', delta_secs: deltaSecs }),
                }),
            { suppressError: (err) => err.status === 409 },
        );

    // Absolute, matching the route: a retried PUT lands on the same state rather
    // than toggling back out of it, and changing the reason is one request.
    const setStatus = (episode, status, reason) =>
        mutate(() =>
            api(`/api/seasons/${seasonId}/episodes/${episode}/status`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ status, reason }),
            }),
        );

    // The move has committed by the time this runs, so a plain refetch is
    // enough: starting a fetch discards any older one still in flight, which
    // may have read the notes where they were. Not bracketed in begin/endMutation
    // like refreshAfterEdit below, which would defer this fetch and resolve
    // before the view updates, closing the dialog over notes that have not moved
    // yet. A failure here is a refetch failure, not a failed move, so it goes on
    // the banner rather than in the dialog, which closes either way.
    const refreshAfterMove = () => refresh().catch((err) => setError(err.message));

    // For a refetch asked for by the page itself: never rejects, and shows what
    // went wrong.
    const refreshShown = useCallback(
        () =>
            refresh().then(
                () => setError(null),
                (err) => setError(err.message),
            ),
        [refresh],
    );

    // Through the guard, like every other mutation here, so an in-flight focus
    // refresh can't overwrite values EditSeasonForm just saved with a response
    // fetched before the save. Shared by onSaved and onChanged below: onSaved
    // also closes the form, onChanged doesn't, since a show-saved/season-failed
    // result needs the header updated without losing the form's typed values.
    const refreshAfterEdit = async () => {
        beginMutation();
        try {
            await refresh();
        } finally {
            endMutation();
        }
        // The board too, whose copy of the names is what the address is made of.
        // Not awaited: it has its own guard, and must not hold the form open.
        onEdited();
    };

    return {
        data,
        loading,
        error,
        actions: {
            reveal,
            hide,
            addPost,
            removePost,
            editPost,
            setReaction,
            setTimer,
            setTimerSkip,
            setOffsetAdjust,
            setStatus,
        },
        refresh: refreshShown,
        refreshAfterEdit,
        refreshAfterMove,
        checkTimer,
    };
}

// Keeps a live timer in step with the other half of a shared column. The timer
// alone, never the notes, so watching along brings nobody's notes with it.
export function useTimerSync({ checkTimer }, episode, live) {
    useEffect(() => {
        if (!live) return undefined;
        const id = setInterval(() => {
            if (document.visibilityState === 'visible') checkTimer(episode);
        }, TIMER_SYNC_MS);
        return () => clearInterval(id);
    }, [checkTimer, episode, live]);
}
