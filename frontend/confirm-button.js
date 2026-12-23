import { h } from 'preact';
import { useState, useRef, useEffect } from 'preact/hooks';
import htm from 'htm';
import { confirmsPress } from './utils.js';
import { Icon } from './icons.js';

const html = htm.bind(h);

// A button for something that cannot be undone: the first press only asks, by
// turning the label into a question, and the second one acts. Both labels
// always occupy the button (.confirm-labels), so asking never changes its size
// or moves what sits beside it.
//
// `hint` says what the second press will do. It is a live region because a
// screen reader does not reliably announce a focused button being renamed.
export function ConfirmButton({ class: className, label, question, hint, icon, onConfirm }) {
    // When the first press landed, or null while nothing has been asked.
    const [askedAt, setAskedAt] = useState(null);
    const ref = useRef(null);
    const asking = askedAt !== null;

    // Pressing anything else is a no. A pointer listener as well as onBlur below,
    // because Safari does not focus a button that is tapped or clicked.
    useEffect(() => {
        if (!asking) return undefined;
        const onPointerDown = (e) => {
            if (!ref.current?.contains(e.target)) setAskedAt(null);
        };
        window.addEventListener('pointerdown', onPointerDown);
        return () => window.removeEventListener('pointerdown', onPointerDown);
    }, [asking]);

    const press = () => {
        const now = Date.now();
        if (!asking) {
            setAskedAt(now);
        } else if (confirmsPress(askedAt, now)) {
            setAskedAt(null);
            onConfirm();
        }
    };

    // Escape takes back the question and nothing else: stopped here so that it
    // does not also close the note menu this may be sitting in. A held-down Enter
    // is one press, though the browser clicks again for every repeat.
    const keyDown = (e) => {
        if (e.key === 'Enter' && e.repeat) e.preventDefault();
        if (e.key !== 'Escape' || !asking) return;
        e.stopPropagation();
        setAskedAt(null);
    };

    return html`
        <button
            ref=${ref}
            type="button"
            class=${className + (asking ? ' asking' : '')}
            onClick=${press}
            onKeyDown=${keyDown}
            onBlur=${() => setAskedAt(null)}
        >
            ${icon && html`<${Icon} name=${icon} />`}
            <span class="confirm-labels">
                <span class=${asking ? 'off' : ''}>${label}</span>
                <span class=${asking ? '' : 'off'}>${question}</span>
            </span>
        </button>
        <span class="visually-hidden" role="status">${asking ? hint : ''}</span>
    `;
}
