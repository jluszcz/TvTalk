import { useState, useEffect, useRef } from 'preact/hooks';
import { pullState } from './model.js';

// Pull down to refresh, on the scrolling element `ref`. Returns how far it is
// pulled and whether a refresh is running. Does nothing without `onRefresh`.
export function usePull(ref, onRefresh) {
    const [distance, setDistance] = useState(0);
    const [refreshing, setRefreshing] = useState(false);
    const onRefreshRef = useRef(onRefresh);
    onRefreshRef.current = onRefresh;
    const enabled = Boolean(onRefresh);

    useEffect(() => {
        if (!enabled) return undefined;
        const el = ref.current;
        let from = null;
        let armed = false;
        let busy = false;

        const start = (e) => {
            const { clientX, clientY } = e.touches[0];
            from =
                busy || e.touches.length > 1 ? null : { x: clientX, y: clientY, top: el.scrollTop };
        };
        const move = (e) => {
            if (!from) return;
            const { clientX, clientY } = e.touches[0];
            const pull = pullState({
                startTop: from.top,
                dx: clientX - from.x,
                dy: clientY - from.y,
            });
            armed = pull.armed;
            setDistance(pull.distance);
            // Otherwise iOS stretches the list as well.
            if (pull.distance > 0 && e.cancelable) e.preventDefault();
        };
        const end = async () => {
            if (!from) return;
            const go = armed;
            from = null;
            armed = false;
            setDistance(0);
            if (!go) return;
            busy = true;
            setRefreshing(true);
            // A failure shows as the screen's banner, which onRefresh sees to.
            try {
                await onRefreshRef.current();
            } finally {
                busy = false;
                setRefreshing(false);
            }
        };
        const cancel = () => {
            armed = false;
            end();
        };

        el.addEventListener('touchstart', start, { passive: true });
        // Not passive: a passive listener cannot call preventDefault.
        el.addEventListener('touchmove', move, { passive: false });
        el.addEventListener('touchend', end);
        el.addEventListener('touchcancel', cancel);
        return () => {
            el.removeEventListener('touchstart', start);
            el.removeEventListener('touchmove', move);
            el.removeEventListener('touchend', end);
            el.removeEventListener('touchcancel', cancel);
        };
    }, [ref, enabled]);

    return { distance, refreshing };
}
