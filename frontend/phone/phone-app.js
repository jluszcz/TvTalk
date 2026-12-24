import { h } from 'preact';
import { useState, useRef, useLayoutEffect } from 'preact/hooks';
import htm from 'htm';
import { prefersReducedMotion } from '../board.js';
import { useFeed } from '../use-feed.js';
import { parentPath, targetPath } from '../routes.js';
import { ActivityScreen } from './activity-screen.js';
import { PhoneSeason } from './episode-screen.js';
import { Screen, TabBar } from './shell.js';
import { ShowsScreen } from './shows-screen.js';
import { WatchScreen } from './watch-screen.js';
import { activeTab, phoneScreen, settledAwayMessage, slideFor } from './model.js';

const html = htm.bind(h);

const SLIDE_FROM = { in: '30%', back: '-30%' };

// Slides a newly opened screen into place. On the wrapper rather than the screen,
// which can swap its loading state for its content halfway through. No fill: a
// transform left behind would become what position: fixed sheets are fixed to.
function useSlide(ref, route, screen) {
    const shownRef = useRef(null);
    useLayoutEffect(() => {
        const first = shownRef.current === null;
        const slide = shownRef.current !== route && slideFor(route.via, screen);
        shownRef.current = route;
        if (first || !slide || prefersReducedMotion()) return;
        ref.current.animate(
            [
                { transform: `translateX(${SLIDE_FROM[slide]})`, opacity: 0 },
                { transform: 'none', opacity: 1 },
            ],
            { duration: 220, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' },
        );
    }, [ref, route, screen]);
}

// The phone layout: one screen at a time over a tab bar. `App` holds the board
// and everything that changes it, and passes the lot.
export function PhoneApp({ board, actions, target, missing, route, goBack, theme, onToggleTheme }) {
    const { users, shows, seasons, meId, loading, error } = board;
    const onRoster = meId != null;
    const feed = useFeed({ enabled: onRoster });
    const screen = target && phoneScreen(target, onRoster);
    // Here rather than on the screens, so the choice holds between them.
    const [sortMode, setSortMode] = useState('season');
    const slideRef = useRef(null);
    useSlide(slideRef, route, screen);

    // A change that finished after its season had closed. A failure goes on the
    // board's banner; a save may have landed too late for whatever has been
    // fetched since, so the board and the season, if open again, are refetched.
    const [settledAway, setSettledAway] = useState(0);
    const onSettledAway = (failure) => {
        if (failure) {
            actions.showError(settledAwayMessage(failure));
            return;
        }
        actions.refreshBoard();
        setSettledAway((n) => n + 1);
    };

    const back = () => goBack(parentPath(target, shows, seasons));
    const draw = () => {
        if (loading || (!target && !missing)) {
            return html`<${Screen} key="loading" title="TV Talk">
                <div class="loading">Loading…</div>
            <//>`;
        }
        if (!target) {
            return html`<${Screen} key="missing" title="TV Talk" error=${error}>
                ${
                    !error &&
                    html`<div class="notice">
                        There's no show or season at this address. <a href="/">Go to the start</a>
                    </div>`
                }
            <//>`;
        }
        if (target.seasonId != null) {
            return html`<${PhoneSeason}
                key=${`season-${target.seasonId}`}
                seasonId=${target.seasonId}
                seasonHref=${targetPath({ ...target, episode: null }, shows, seasons)}
                episode=${target.episode}
                boardSeason=${seasons.find((s) => s.id === target.seasonId)}
                show=${shows.find((s) => s.id === target.showId)}
                users=${users}
                meId=${meId}
                error=${error}
                onToggleWatched=${actions.toggle}
                onRefreshBoard=${actions.refreshBoard}
                onBack=${back}
                onEdited=${actions.refreshBoard}
                onSettledAway=${onSettledAway}
                settledAway=${settledAway}
            />`;
        }
        if (screen === 'activity') {
            return html`<${ActivityScreen}
                key="activity"
                feed=${feed}
                shows=${shows}
                error=${error}
            />`;
        }
        if (screen === 'watch') {
            return html`<${WatchScreen}
                key="watch"
                me=${users.find((u) => u.id === meId)}
                shows=${shows}
                seasons=${seasons}
                live=${board.live}
                error=${error}
                onSetCurrentlyWatching=${actions.setCurrentlyWatching}
                onRefresh=${actions.refreshBoard}
            />`;
        }
        return html`<${ShowsScreen}
            key=${target.showId == null ? 'shows' : `show-${target.showId}`}
            show=${shows.find((s) => s.id === target.showId) ?? null}
            shows=${shows}
            seasons=${seasons}
            users=${users}
            meId=${meId}
            sortMode=${sortMode}
            onSort=${setSortMode}
            theme=${theme}
            onToggleTheme=${onToggleTheme}
            error=${error}
            onBack=${back}
            onRefresh=${actions.refreshBoard}
            onOpenShow=${actions.chooseShow}
        />`;
    };

    return html`
        <div class="phone-app">
            <main class="phone-stage" ref=${slideRef}>${draw()}</main>
            ${
                onRoster &&
                screen !== 'episode' &&
                html`<${TabBar} active=${screen && activeTab(screen)} unread=${feed.unread} />`
            }
        </div>
    `;
}
