import { h } from 'preact';
import { useState, useEffect, useRef, useCallback } from 'preact/hooks';
import htm from 'htm';
import { FeedList } from '../feed.js';
import { createFeedOpening } from '../feed-opening.js';
import { Screen } from './shell.js';

const html = htm.bind(h);

// What everyone has been posting. `feed` is the useFeed the tab's badge reads.
// Opening the tab, coming back to the app with it showing, and pulling down each
// count as an opening; see feed-opening.js.
export function ActivityScreen({ feed, shows, error }) {
    const { data, refresh, markSeen } = feed;
    const [shown, setShown] = useState(data);
    const [failed, setFailed] = useState(false);
    const [opening] = useState(createFeedOpening);
    const dataRef = useRef(data);
    dataRef.current = data;

    const look = useCallback(() => {
        opening.open(dataRef.current);
        return refresh().catch(() => setFailed(true));
    }, [opening, refresh]);

    useEffect(() => {
        look();
        const onVisible = () => {
            if (document.visibilityState === 'visible') look();
        };
        document.addEventListener('visibilitychange', onVisible);
        return () => document.removeEventListener('visibilitychange', onVisible);
    }, [look]);

    useEffect(() => {
        setFailed(false);
        const next = opening.receive(data);
        setShown(next.shown);
        if (next.stamp) markSeen();
    }, [opening, data, markSeen]);

    // Exists only to force a re-render each minute, the finest step an age is
    // shown in.
    const [, setTick] = useState(0);
    useEffect(() => {
        const id = setInterval(() => setTick((t) => t + 1), 60_000);
        return () => clearInterval(id);
    }, []);

    return html`
        <${Screen}
            title="Activity"
            error=${error || (failed && "Couldn't load activity.")}
            onRefresh=${look}
        >
            ${!shown && !failed && html`<div class="loading">Loading…</div>`}
            ${shown?.events.length === 0 && html`<p class="feed-empty">Nothing new yet.</p>`}
            ${
                shown?.events.length > 0 &&
                html`<${FeedList}
                    events=${shown.events}
                    shows=${shows}
                    nowMs=${Date.now() + shown.serverSkewMs}
                />`
            }
        <//>
    `;
}
