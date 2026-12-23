import { useState, useLayoutEffect } from 'preact/hooks';
import { isKeyboardOpen } from './model.js';

// Fits an element to the part of the screen the keyboard leaves, and returns
// whether the keyboard is open. iOS neither shrinks the page for its keyboard
// nor keeps the page still while it is up, so a box pinned to the bottom ends up
// behind it. The visual viewport is the only thing that says where the visible
// part is; its position and height go on the element as --vv-top and --vv-height.
export function useKeyboard(ref) {
    const [open, setOpen] = useState(false);
    useLayoutEffect(() => {
        const viewport = window.visualViewport;
        if (!viewport) return undefined;
        const fit = () => {
            // Zoomed in, the visible part is a magnified piece of the screen, and
            // fitting to it would shrink what the reader zoomed in to see.
            if (viewport.scale > 1) return;
            ref.current?.style.setProperty('--vv-top', `${viewport.offsetTop}px`);
            ref.current?.style.setProperty('--vv-height', `${viewport.height}px`);
            setOpen(
                isKeyboardOpen({
                    layoutHeight: document.documentElement.clientHeight,
                    viewportHeight: viewport.height,
                    scale: viewport.scale,
                }),
            );
        };
        fit();
        viewport.addEventListener('resize', fit);
        viewport.addEventListener('scroll', fit);
        return () => {
            viewport.removeEventListener('resize', fit);
            viewport.removeEventListener('scroll', fit);
        };
    }, [ref]);
    return open;
}
