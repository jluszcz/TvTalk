import { useState, useEffect } from 'preact/hooks';

// Who gets the phone layout: anything worked with a finger, whatever its size or
// orientation, so turning a device never switches layouts, and any window too
// narrow for the desktop one. styles.css repeats this query; keep them the same.
export const PHONE_QUERY = '(pointer: coarse), (max-width: 640px)';

export function useIsPhone() {
    const [isPhone, setIsPhone] = useState(() => window.matchMedia(PHONE_QUERY).matches);
    useEffect(() => {
        const mq = window.matchMedia(PHONE_QUERY);
        const handler = () => setIsPhone(mq.matches);
        mq.addEventListener('change', handler);
        return () => mq.removeEventListener('change', handler);
    }, []);
    return isPhone;
}
