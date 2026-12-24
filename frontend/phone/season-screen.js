import { h } from 'preact';
import { useState } from 'preact/hooks';
import htm from 'htm';
import { linkLabel, seasonParts, skipLabel } from '../utils.js';
import { EditSeasonForm } from '../manage.js';
import { Icon } from '../icons.js';
import { Screen } from './shell.js';
import { Sheet } from './sheet.js';

const html = htm.bind(h);

// Who has seen a season, and its episodes. `season` is its useSeason;
// `boardSeason` is the board's copy, which holds who has seen it and names the
// screen before the discussion has loaded.
export function SeasonScreen({
    season,
    boardSeason,
    show,
    seasonHref,
    users,
    meId,
    error,
    onToggleWatched,
    onRefreshBoard,
    onBack,
}) {
    const { data, loading, refresh, refreshAfterEdit } = season;
    const [editing, setEditing] = useState(false);
    const { show: showName, number, subtitle } = seasonParts(boardSeason, show);
    const url = boardSeason.url || show.url;

    // Seeing a season opens every episode in it and taking that back locks them
    // again, which only the server's next answer can show.
    const toggle = async (checked) => {
        await onToggleWatched(boardSeason, checked);
        await refresh();
    };

    const canEdit = Boolean(meId && data);
    const menu = (close) => html`
        ${
            canEdit &&
            html`<button
                type="button"
                class="sheet-item"
                onClick=${() => {
                    close();
                    setEditing(true);
                }}
            >
                <${Icon} name="pencil" />Edit season
            </button>`
        }
        ${
            url &&
            html`<a
                class="sheet-item"
                href=${url}
                target="_blank"
                rel="noopener noreferrer"
                onClick=${close}
            >
                ${linkLabel(url)}
            </a>`
        }
    `;

    const columns = [...users].sort((a, b) => (b.id === meId) - (a.id === meId));

    return html`
        <${Screen}
            title=${number}
            subtitle=${[showName, subtitle].filter(Boolean).join(' · ')}
            onBack=${onBack}
            menu=${(canEdit || url) && menu}
            error=${season.error ?? error}
            onRefresh=${() => Promise.all([refresh(), onRefreshBoard()])}
        >
            ${
                !meId &&
                html`<div class="notice">
                    You're signed in with an email that isn't on this board, so you can look but not
                    change anything.
                </div>`
            }
            <h2 class="lines-title">Seen it</h2>
            <div class="lines">
                ${columns.map((user) => {
                    const isMe = user.id === meId;
                    return html`
                        <label key=${user.id} class="line">
                            <span class="line-main">
                                <span class="line-title">${isMe ? 'You' : user.name}</span>
                                ${
                                    user.currently_watching?.[boardSeason.show_id] ===
                                        boardSeason.id &&
                                    html`<span class="line-watching">▶ Watching now</span>`
                                }
                            </span>
                            <input
                                type="checkbox"
                                role="switch"
                                class="switch"
                                checked=${boardSeason.watched_by.includes(user.id)}
                                disabled=${!isMe}
                                onChange=${isMe ? (e) => toggle(e.target.checked) : undefined}
                            />
                        </label>
                    `;
                })}
            </div>
            <h2 class="lines-title">Episodes</h2>
            ${loading && !data && html`<div class="loading">Loading…</div>`}
            ${
                data &&
                html`<div class="lines">
                    ${data.episodes.map(
                        (ep) =>
                            html`<${EpisodeLine}
                                key=${ep.episode}
                                ep=${ep}
                                meId=${meId}
                                href=${`${seasonHref}/${ep.episode}`}
                            />`,
                    )}
                </div>`
            }
        <//>
        ${
            editing &&
            data &&
            html`<${Sheet} label="Edit season" onClose=${() => setEditing(false)}>
                <${EditSeasonForm}
                    season=${data.season}
                    onSaved=${async () => {
                        await refreshAfterEdit();
                        setEditing(false);
                    }}
                    onChanged=${refreshAfterEdit}
                    onCancel=${() => setEditing(false)}
                />
            <//>`
        }
    `;
}

function EpisodeLine({ ep, meId, href }) {
    const others = ep.authors.filter((author) => !author.mine).map((author) => author.name);
    const skips = skipLabel(ep.statuses, meId);
    return html`
        <a class="line" href=${href}>
            <span class="line-main">
                <span class="line-title">Episode ${ep.episode}</span>
                ${others.length > 0 && html`<span class="line-sub">${others.join(', ')}</span>`}
                ${skips && html`<span class="line-sub">${skips}</span>`}
            </span>
            <span class="line-side">
                <span class="line-notes">
                    ${
                        ep.count > 0 &&
                        html`<span aria-label=${`${ep.count} ${ep.count === 1 ? 'note' : 'notes'}`}>
                            ${ep.count}
                        </span>`
                    }
                    ${!ep.readable && html`<span role="img" aria-label="Locked">🔒</span>`}
                </span>
            </span>
        </a>
    `;
}
