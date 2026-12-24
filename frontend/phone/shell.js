import { h } from 'preact';
import { useState, useRef, useLayoutEffect } from 'preact/hooks';
import htm from 'htm';
import { Icon } from '../icons.js';
import { Sheet } from './sheet.js';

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

// Where each screen was scrolled to, by history entry. Screens scroll inside
// themselves, so the browser does not put them back on Back.
const scrolls = new Map();
const scrollKey = () => `${window.history.state?.depth ?? 0}:${window.location.pathname}`;

// A screen under the tab bar. `menu` draws the ⋯ sheet's contents, given a
// function that closes it. An error is a banner above the content, never instead
// of it.
export function Screen({ title, subtitle, onBack, menu, error, children }) {
    const [menuOpen, setMenuOpen] = useState(false);
    const bodyRef = useRef(null);

    useLayoutEffect(() => {
        const key = scrollKey();
        const body = bodyRef.current;
        body.scrollTop = scrolls.get(key) ?? 0;
        const onScroll = () => scrolls.set(key, body.scrollTop);
        body.addEventListener('scroll', onScroll, { passive: true });
        return () => body.removeEventListener('scroll', onScroll);
    }, []);

    return html`
        <div class="phone screen">
            <${ScreenHead}
                title=${title}
                subtitle=${subtitle}
                onBack=${onBack}
                onMenu=${menu && (() => setMenuOpen(true))}
                menuOpen=${menuOpen}
            />
            ${error && html`<div class="error">${error}</div>`}
            <div class="screen-body" ref=${bodyRef}>${children}</div>
            ${
                menuOpen &&
                html`<${Sheet} label="More" onClose=${() => setMenuOpen(false)}>
                    ${menu(() => setMenuOpen(false))}
                <//>`
            }
        </div>
    `;
}

const TABS = [
    ['watch', '/', 'Watch', 'tv'],
    ['shows', '/shows', 'Shows', 'list'],
    ['activity', '/activity', 'Activity', 'bell'],
];

export function TabBar({ active, unread }) {
    return html`
        <nav class="tab-bar" aria-label="Sections">
            ${TABS.map(
                ([tab, href, label, icon]) => html`
                    <a
                        key=${tab}
                        class=${'tab' + (tab === active ? ' active' : '')}
                        href=${href}
                        aria-current=${tab === active ? 'page' : undefined}
                        aria-label=${tab === 'activity' && unread > 0 ? `Activity, ${unread} unread` : undefined}
                    >
                        <span class="tab-icon">
                            <${Icon} name=${icon} />
                            ${
                                tab === 'activity' &&
                                unread > 0 &&
                                html`<span class="feed-badge">${unread}</span>`
                            }
                        </span>
                        ${label}
                    </a>
                `,
            )}
        </nav>
    `;
}
