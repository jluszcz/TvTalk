import { h } from 'preact';
import { useState, useEffect, useRef, useLayoutEffect } from 'preact/hooks';
import htm from 'htm';
import { clockPhase, formatOffset, seasonLabel, seasonParts, selectableSeasons } from '../utils.js';
import { seasonPath } from '../routes.js';
import { useClock } from '../use-watch-timer.js';
import { Screen } from './shell.js';
import { Sheet } from './sheet.js';
import { watchContents } from './model.js';

const html = htm.bind(h);

const subtitled = ({ number, subtitle }) => (subtitle ? `${number}: ${subtitle}` : number);

// The screen the phone app opens on: straight back to the episode being watched,
// or one tap from any episode of a current season.
export function WatchScreen({
    me,
    shows,
    seasons,
    live,
    error,
    onSetCurrentlyWatching,
    onRefresh,
}) {
    // Exists only to force a re-render, so a timer left paused goes from here once
    // it is too old to resume.
    const [, setTick] = useState(0);
    useEffect(() => {
        const id = setInterval(() => setTick((t) => t + 1), 60_000);
        return () => clearInterval(id);
    }, []);

    // `{ show }` picks a season of one show; `{ show: null }` picks the show first.
    const [picking, setPicking] = useState(null);

    const contents = watchContents({
        me,
        shows,
        seasons,
        liveSession: live.session,
        nowMs: Date.now() + live.serverSkewMs,
    });
    const choose = (showId, seasonId) => {
        setPicking(null);
        onSetCurrentlyWatching(showId, seasonId);
    };

    return html`
        <${Screen} title="Watch" error=${error} onRefresh=${onRefresh}>
            ${contents.live && html`<${LiveCard} ...${contents.live} live=${live} />`}
            ${contents.current.map(
                ({ show, season, startAt }) =>
                    html`<${SeasonCard}
                        key=${season.id}
                        show=${show}
                        season=${season}
                        startAt=${startAt}
                        onChange=${() => setPicking({ show })}
                    />`,
            )}
            ${
                contents.current.length === 0 &&
                html`<p class="watch-empty">What are you watching?</p>`
            }
            ${
                contents.addable.length > 0
                    ? html`<button
                          type="button"
                          class="watch-add"
                          onClick=${() => setPicking({ show: null })}
                      >
                          Watch another show
                      </button>`
                    : contents.current.length === 0 &&
                      html`<p class="watch-empty-hint">
                          Add a show or a season from <a href="/shows">Shows</a>.
                      </p>`
            }
        <//>
        ${
            picking &&
            (picking.show
                ? html`<${SeasonSheet}
                      key="season"
                      show=${picking.show}
                      seasons=${selectableSeasons(seasons, me.id, picking.show.id)}
                      currentId=${me.currently_watching?.[picking.show.id] ?? null}
                      onChoose=${choose}
                      onClose=${() => setPicking(null)}
                  />`
                : html`<${Sheet}
                      key="show"
                      label="Watch another show"
                      onClose=${() => setPicking(null)}
                  >
                      ${contents.addable.map(
                          (show) => html`
                              <button
                                  key=${show.id}
                                  type="button"
                                  class="sheet-item"
                                  onClick=${() => setPicking({ show })}
                              >
                                  ${show.name}
                              </button>
                          `,
                      )}
                  <//>`)
        }
    `;
}

function LiveCard({ show, season, episode, live }) {
    const { session, serverSkewMs } = live;
    const offset = useClock(session, session.adjust_secs, serverSkewMs);
    const paused = clockPhase(session, offset) === 'paused';
    return html`
        <a class="live-card" href=${seasonPath(show, season.number, episode)}>
            <span class="live-where">${seasonLabel(season, show)} · Episode ${episode}</span>
            <span class="live-clock">${formatOffset(offset ?? 0).slice(1)}</span>
            ${paused && html`<span class="live-state">Paused</span>`}
            <span class="live-go">Back to episode</span>
        </a>
    `;
}

function SeasonCard({ show, season, startAt, onChange }) {
    const rowRef = useRef(null);
    useLayoutEffect(() => {
        const row = rowRef.current;
        const start = row.children[startAt - 1];
        if (start) row.scrollLeft = start.offsetLeft - row.children[0].offsetLeft;
    }, [startAt]);

    return html`
        <section class="season-card" aria-label=${seasonLabel(season, show)}>
            <div class="season-card-head">
                <div class="season-card-titles">
                    <h2 class="season-card-show">${show.name}</h2>
                    <p class="season-card-season">${subtitled(seasonParts(season, show))}</p>
                </div>
                <a class="card-action" href=${seasonPath(show, season.number)}>All</a>
                <button type="button" class="card-action" onClick=${onChange}>Change</button>
            </div>
            <div class="episode-row" ref=${rowRef}>
                ${Array.from({ length: season.episode_count }, (_, i) => i + 1).map(
                    (number) => html`
                        <a
                            key=${number}
                            class=${'episode-pill' + (number === startAt ? ' here' : '')}
                            href=${seasonPath(show, season.number, number)}
                            aria-label=${`Episode ${number}`}
                        >
                            ${number}
                        </a>
                    `,
                )}
            </div>
        </section>
    `;
}

// The newest season first, since that is the one most often picked.
function SeasonSheet({ show, seasons, currentId, onChoose, onClose }) {
    return html`
        <${Sheet} label=${show.name} onClose=${onClose}>
            ${
                currentId != null &&
                html`<button
                    type="button"
                    class="sheet-item"
                    onClick=${() => onChoose(show.id, null)}
                >
                    Not watching
                </button>`
            }
            ${[...seasons]
                .sort((a, b) => b.number - a.number)
                .map(
                    (season) => html`
                        <button
                            key=${season.id}
                            type="button"
                            class="sheet-item"
                            aria-pressed=${season.id === currentId}
                            onClick=${() => onChoose(show.id, season.id)}
                        >
                            ${subtitled(seasonParts(season, show))}
                        </button>
                    `,
                )}
        <//>
    `;
}
