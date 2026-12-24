import { h } from 'preact';
import { useState } from 'preact/hooks';
import htm from 'htm';
import { filterByShow, seasonParts } from '../utils.js';
import { seasonPath, showPath } from '../routes.js';
import { AddSeasonForm } from '../manage.js';
import { Icon } from '../icons.js';
import { Screen } from './shell.js';
import { Sheet } from './sheet.js';
import { inOrder, seasonSummary, showsSections } from './model.js';

const html = htm.bind(h);

const SORTS = [
    ['season', 'Sort by season'],
    ['seen', 'Sort by seen count'],
];

// Every show, or with `show` given every season of that one. The two share a
// menu and a way to add a season.
export function ShowsScreen({
    show,
    shows,
    seasons,
    users,
    meId,
    sortMode,
    onSort,
    theme,
    onToggleTheme,
    error,
    onBack,
    onRefresh,
    onOpenShow,
}) {
    const [adding, setAdding] = useState(false);
    const line = (season) => html`
        <${SeasonLine}
            key=${season.id}
            season=${season}
            show=${shows.find((s) => s.id === season.show_id)}
            summary=${seasonSummary(season, users, meId)}
        />
    `;

    const menu = (close) => {
        const choose = (act) => () => {
            close();
            act();
        };
        return html`
            ${SORTS.map(
                ([mode, label]) => html`
                    <button
                        key=${mode}
                        type="button"
                        class="sheet-item"
                        aria-pressed=${mode === sortMode}
                        onClick=${choose(() => onSort(mode))}
                    >
                        ${label}
                    </button>
                `,
            )}
            ${
                meId &&
                html`<button
                    type="button"
                    class="sheet-item"
                    onClick=${choose(() => setAdding(true))}
                >
                    <${Icon} name="plus" />Add season
                </button>`
            }
            <button type="button" class="sheet-item" onClick=${choose(onToggleTheme)}>
                <${Icon} name=${theme === 'dark' ? 'sun' : 'moon'} />
                ${theme === 'dark' ? 'Light mode' : 'Dark mode'}
            </button>
        `;
    };

    const content = () => {
        if (users.length === 0) {
            return (
                !error &&
                html`<div class="empty-state">
                    No users yet. Add people to the board (see README).
                </div>`
            );
        }
        if (seasons.length === 0) return html`<div class="empty-state">No seasons yet.</div>`;
        if (!show) {
            return showsSections({ shows, seasons, users, sortMode }).map(
                (section) => html`
                    <section key=${section.show.id} class="show-section">
                        <h2 class="show-section-name">${section.show.name}</h2>
                        <div class="lines">
                            ${section.seasons.map(line)}
                            ${
                                section.total > 1 &&
                                html`<a class="line line-all" href=${showPath(section.show)}>
                                    All ${section.total} seasons
                                </a>`
                            }
                        </div>
                    </section>
                `,
            );
        }
        const all = filterByShow(seasons, show.id);
        if (all.length === 0) {
            return html`<div class="empty-state">No seasons for this show yet.</div>`;
        }
        return html`<div class="lines">
            ${inOrder(all, { sortMode, userCount: users.length, shows }).map(line)}
        </div>`;
    };

    return html`
        <${Screen}
            title=${show?.name ?? 'Shows'}
            onBack=${show && onBack}
            menu=${menu}
            error=${error}
            onRefresh=${onRefresh}
        >
            ${
                !meId &&
                users.length > 0 &&
                html`<div class="notice">
                    You're signed in with an email that isn't on this board, so you can look but not
                    change anything.
                </div>`
            }
            ${content()}
        <//>
        ${
            adding &&
            html`<${Sheet} label="Add a season" onClose=${() => setAdding(false)}>
                <${AddSeasonForm}
                    shows=${shows}
                    seasons=${seasons}
                    defaultShowId=${show?.id ?? null}
                    onChanged=${onRefresh}
                    onDone=${async (addedShowId) => {
                        setAdding(false);
                        // After the refetch: a show has no address until the board has it.
                        const from = window.location.pathname;
                        await onRefresh();
                        // Unless the user has gone somewhere else meanwhile.
                        if (addedShowId !== show?.id && window.location.pathname === from) {
                            onOpenShow(addedShowId);
                        }
                    }}
                    onCancel=${() => setAdding(false)}
                />
            <//>`
        }
    `;
}

function SeasonLine({ season, show, summary }) {
    const { number, subtitle } = seasonParts(season, show);
    const { watching, seen, of, complete } = summary;
    const notes = season.post_count;
    return html`
        <a class=${'line' + (complete ? ' complete' : '')} href=${seasonPath(show, season.number)}>
            <span class="line-main">
                <span class="line-title">${number}</span>
                ${subtitle && html`<span class="line-sub">${subtitle}</span>`}
                ${
                    watching.length > 0 &&
                    html`<span class="line-watching">
                        <span role="img" aria-label="Watching now:">▶</span> ${watching.join(', ')}
                    </span>`
                }
            </span>
            <span class="line-side">
                ${
                    notes > 0 &&
                    html`<span
                        class="line-notes"
                        aria-label=${`${notes} ${notes === 1 ? 'note' : 'notes'}`}
                    >
                        <${Icon} name="chat" />${notes}
                    </span>`
                }
                <span>${seen} of ${of} seen</span>
            </span>
        </a>
    `;
}
