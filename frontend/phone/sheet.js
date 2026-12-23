import { h } from 'preact';
import { useEffect, useRef, useCallback } from 'preact/hooks';
import htm from 'htm';
import { Icon } from '../icons.js';
import { useKeyboard } from './use-keyboard.js';

const html = htm.bind(h);

// A panel over the bottom of the screen. Mounted only while open. The close
// button is top right, the point furthest from the bottom edge, where Safari's
// collapsed toolbar takes the first tap.
//
// `onClose` runs for every way out. Dismissing without choosing also hands focus
// back to whatever opened the sheet; an item chosen decides that for itself.
export function Sheet({ label, onClose, children }) {
    const ref = useRef(null);
    // Keeps a form in a sheet above the keyboard.
    useKeyboard(ref);
    const openerRef = useRef(null);
    if (openerRef.current === null) openerRef.current = document.activeElement;

    const dismiss = useCallback(() => {
        openerRef.current?.focus?.();
        onClose();
    }, [onClose]);

    // The first item rather than the close button before it. A form has no items
    // and takes the panel itself, so opening one does not raise the keyboard.
    useEffect(() => {
        (ref.current?.querySelector('.sheet-item') ?? ref.current)?.focus();
    }, []);

    useEffect(() => {
        const onKeyDown = (e) => {
            if (e.key === 'Escape') dismiss();
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [dismiss]);

    return html`
        <div class="sheet-scrim" onClick=${dismiss}></div>
        <div class="sheet" ref=${ref} role="group" aria-label=${label} tabindex="-1">
            <div class="sheet-head">
                <span class="sheet-title">${label}</span>
                <button type="button" class="icon-btn" aria-label="Close" onClick=${dismiss}>
                    <${Icon} name="x" />
                </button>
            </div>
            <div class="sheet-body">${children}</div>
        </div>
    `;
}
