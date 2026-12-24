import { useState, useEffect, useRef } from 'preact/hooks';
import { clampAdjust, clockPhase, settledAdjust } from './utils.js';
import { sessionOffsetSecs, MAX_OFFSET_ADJUST_SECS } from '../shared/session.js';

// The ticking offset, or null with no live session. It re-derives the offset
// from the server's session every second rather than counting locally, so a
// pause, a reload, or a second device all land on the same number. It stops at
// the same three-hour staleness point the server uses (shared/session.js),
// because showing a number the server would refuse to stamp would be a promise
// the post cannot keep.
export function useClock(session, adjustSecs, serverSkewMs) {
    // Exists only to force a re-render each second.
    const [, setTick] = useState(0);
    useEffect(() => {
        if (!session?.running_since) return;
        const id = setInterval(() => setTick((t) => t + 1), 1000);
        return () => clearInterval(id);
    }, [session?.running_since]);

    return sessionOffsetSecs(session, Date.now() + serverSkewMs, adjustSecs);
}

// The watch timer without its controls: what to show, and what each control
// does. `onAdjust` and `onSkip` resolve whether the server took the change.
export function useWatchTimer({ session, adjustSecs, serverSkewMs, onAction, onAdjust, onSkip }) {
    // The running total taps accumulate against, seeded from the server's
    // adjust_secs and reconciled below. Not read straight off the adjustSecs
    // prop: mutate() (use-season.js) awaits the PUT and then a refetch that
    // useRefreshGuard defers until every in-flight mutation settles
    // (refresh-guard.js), so the prop can lag a tap by two full round trips.
    // A second tap inside that window would read the same not-yet-updated
    // prop, compute the same total the first tap already sent, and be
    // silently dropped by the `next === current` no-op check below — this
    // local copy is what makes each tap see the previous one's result.
    const [pendingAdjust, setPendingAdjust] = useState(adjustSecs);

    // The last value this component knows the server actually holds, read by
    // nudge/reset below to undo an optimistic update a failed PUT never
    // committed. A ref rather than the adjustSecs prop directly: by the time
    // a rejected request's `await` settles, this component may have
    // re-rendered on a newer prop value, and the closure captured at click
    // time would restore that stale snapshot instead of the current one.
    // Advanced by a successful PUT as well as by the effect below, because the
    // refetch that would carry the new value back into the prop can fail on its
    // own (useRefreshGuard swallows it) — leaving this ref, and so the
    // restore-on-failure path, pointing at a value the server no longer holds
    // until some later refetch succeeds.
    const adjustSecsRef = useRef(adjustSecs);

    // Reconciles once the server's value genuinely changes underneath this
    // component — another device adjusted the same episode, or a later
    // load/focus refetch. Keyed on adjustSecs rather than syncing every
    // render: the eventual echo of a value this component already applied
    // leaves the prop unchanged, so the effect does not re-fire for it and
    // does not clobber a tap made in the meantime. This does not by itself
    // cover a failed PUT — that leaves the server's value, and so this prop,
    // unchanged, which is exactly why nudge/reset below restore from
    // adjustSecsRef explicitly rather than waiting on this effect to notice
    // anything.
    useEffect(() => {
        adjustSecsRef.current = adjustSecs;
        setPendingAdjust(adjustSecs);
    }, [adjustSecs]);

    // The skip amount not yet reflected in the session prop. Unlike
    // pendingAdjust there's no separate stored total to seed from or settle
    // to: a skip is folded straight into elapsed_secs server-side, so once a
    // fresh session prop arrives it already carries every skip that's landed
    // — at which point this resets to zero. Keyed on the session's own
    // primitives rather than the object reference, which changes on every
    // refetch (focus, another mutation) whether or not this episode's
    // session actually moved. `last_activity_at`, not `running_since`: the
    // server stamps `last_activity_at` unconditionally on every accepted
    // timer action, including a skip clamped to exactly zero effect (already
    // at the floor), where `elapsed_secs` numerically doesn't change and
    // `running_since` isn't touched either — keying on those two alone would
    // never fire there, leaving `pendingSkip` stuck at a nonzero optimistic
    // value the server never actually reflected.
    const [pendingSkip, setPendingSkip] = useState(0);
    useEffect(() => {
        setPendingSkip(0);
    }, [session?.elapsed_secs, session?.last_activity_at]);

    const clock = useClock(session, pendingAdjust, serverSkewMs);
    const offset = clock === null ? null : clock + pendingSkip;
    const phase = clockPhase(session, offset);

    // Which nudge is the newest — the same generation-counter pattern
    // refresh-guard.js uses to keep an out-of-order fetch response from
    // overwriting a newer one (there, `startFetch`/`isCurrent`; here, one ref
    // instead of a whole guard object, since only one thing — pendingAdjust —
    // is ever being decided). Two taps close together send two PUTs that can
    // resolve in either order; without this, a slow failure landing after a
    // fast success would restore pendingAdjust to the pre-failure value and
    // stomp a result the server had already confirmed.
    const nudgeSeqRef = useRef(0);

    // Applies a new total optimistically, then settles it once the request
    // that carries it comes back — but only if this is still the newest
    // nudge in flight; see nudgeSeqRef above. `onAdjust` resolves `mutate`'s
    // own success boolean (use-season.js), so there is nothing to poll: a
    // rejected PUT already left an error banner up in SeasonPage, this just
    // stops the control from disagreeing with it once the dust settles.
    const applyAdjust = async (next) => {
        setPendingAdjust(next);
        const seq = (nudgeSeqRef.current += 1);
        const ok = await onAdjust(next);
        const settled = settledAdjust(seq === nudgeSeqRef.current, ok, next, adjustSecsRef.current);
        // Whatever this settles on is also the best thing known about the
        // server: `next` if it accepted the value, the previous known-stored
        // value if it didn't (a no-op assignment), and nothing at all if a
        // newer nudge has taken over — that one settles the ref itself, and an
        // older response must not speak for it here either.
        if (settled !== undefined) {
            adjustSecsRef.current = settled;
            setPendingAdjust(settled);
        }
    };

    // Clamped here as well as server-side so a run of taps stops at the limit
    // instead of collecting a 400 banner per tap. Against pendingAdjust, not
    // the prop, so consecutive taps within one round trip accumulate instead
    // of each computing the same total from a stale base.
    const nudgeAdjust = (delta) => {
        const next = clampAdjust(pendingAdjust, delta, MAX_OFFSET_ADJUST_SECS);
        if (next !== pendingAdjust) applyAdjust(next);
    };

    const resetAdjust = () => applyAdjust(0);

    // Skip needs none of applyAdjust's settle-to-absolute machinery: each tap
    // sends its own delta rather than a total the client owns, and reverting
    // one tap's optimistic bump is exact subtraction regardless of what order
    // two overlapping taps' responses arrive in — (+a then +b), then a late
    // failure of a subtracts a back out, leaving b either way. The effect
    // above is what clears any leftover pendingSkip once the server's own
    // total (the session prop) catches up.
    const skip = async (delta) => {
        setPendingSkip((p) => p + delta);
        const ok = await onSkip(delta);
        if (!ok) setPendingSkip((p) => p - delta);
    };

    return {
        phase,
        offset,
        pendingAdjust,
        start: () => onAction('start'),
        stop: () => onAction('stop'),
        togglePause: () => onAction(phase === 'running' ? 'pause' : 'resume'),
        skip,
        nudgeAdjust,
        resetAdjust,
    };
}
