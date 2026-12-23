import { h } from 'preact';
import { useRef, useLayoutEffect } from 'preact/hooks';
import htm from 'htm';
import { Board, NowWatching, prefersReducedMotion } from '../board.js';
import { useFeed } from '../use-feed.js';
import { parentPath, targetPath } from '../routes.js';
import { Icon } from '../icons.js';
import { PhoneSeason } from './episode-screen.js';
import { Screen, TabBar } from './shell.js';
import { activeTab, phoneScreen, slideFor } from './model.js';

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
export function PhoneApp({
    board,
    actions,
    target,
    missing,
    route,
    navigate,
    goBack,
    theme,
    onToggleTheme,
}) {
    const { users, shows, seasons, meId, loading, error } = board;
    const onRoster = meId != null;
    const feed = useFeed({ enabled: onRoster });
    const screen = target && phoneScreen(target, onRoster);
    const slideRef = useRef(null);
    useSlide(slideRef, route, screen);

    const back = () => goBack(parentPath(target, shows, seasons));
    const themeItem = (close) => html`
        <button
            type="button"
            class="sheet-item"
            onClick=${() => {
                close();
                onToggleTheme();
            }}
        >
            <${Icon} name=${theme === 'dark' ? 'sun' : 'moon'} />
            ${theme === 'dark' ? 'Light mode' : 'Dark mode'}
        </button>
    `;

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
                route=${route}
                episode=${target.episode}
                onBack=${back}
                navigate=${navigate}
                onEdited=${actions.refreshBoard}
            />`;
        }
        if (screen === 'activity') {
            return html`<${Screen} key="activity" title="Activity" error=${error} />`;
        }
        if (screen === 'watch') {
            return html`<${Screen} key="watch" title="Watch" error=${error}>
                <${NowWatching}
                    users=${users}
                    shows=${shows}
                    seasons=${seasons}
                    meId=${meId}
                    onSetCurrentlyWatching=${actions.setCurrentlyWatching}
                    onJump=${(id) => {
                        const { show_id: showId } = seasons.find((s) => s.id === id);
                        navigate(
                            targetPath({ showId, seasonId: id, episode: null }, shows, seasons),
                        );
                    }}
                />
            <//>`;
        }
        const show = shows.find((s) => s.id === target.showId);
        return html`<${Screen}
            key=${show ? `show-${show.id}` : 'shows'}
            title=${show?.name ?? 'Shows'}
            onBack=${show && back}
            menu=${themeItem}
            error=${error}
        >
            ${
                !onRoster &&
                users.length > 0 &&
                html`<div class="notice">
                    You're not on the watch list — the board is read-only.
                </div>`
            }
            ${
                users.length === 0 && !error
                    ? html`<div class="empty-state">
                          No users yet. Add people to the board (see README).
                      </div>`
                    : html`<${Board}
                          users=${users}
                          shows=${shows}
                          seasons=${seasons}
                          meId=${meId}
                          showId=${target.showId}
                          onChooseShow=${actions.chooseShow}
                          onToggle=${actions.toggle}
                          onSetCurrentlyWatching=${actions.setCurrentlyWatching}
                          onRefresh=${actions.refreshBoard}
                      />`
            }
        <//>`;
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
