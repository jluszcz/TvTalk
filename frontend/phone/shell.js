import { h } from 'preact';
import htm from 'htm';
import { Icon } from '../icons.js';

const html = htm.bind(h);

// The bar across the top of every phone screen. `onBack` and `onMenu` each add
// their button when given.
export function ScreenHead({ title, subtitle, onBack, onMenu, menuOpen }) {
    return html`
        <header class="screen-head">
            ${
                onBack &&
                html`<button type="button" class="icon-btn" aria-label="Back" onClick=${onBack}>
                    <${Icon} name="chevronLeft" />
                </button>`
            }
            <div class="screen-titles">
                <h1 class="screen-title">${title}</h1>
                ${subtitle && html`<p class="screen-subtitle">${subtitle}</p>`}
            </div>
            ${
                onMenu &&
                html`<button
                    type="button"
                    class="icon-btn"
                    aria-label="More"
                    aria-haspopup="true"
                    aria-expanded=${menuOpen}
                    onClick=${onMenu}
                >
                    <${Icon} name="dots" />
                </button>`
            }
        </header>
    `;
}
