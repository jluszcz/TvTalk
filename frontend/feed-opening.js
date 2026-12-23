// What one look at the activity list shows, and when it counts as read.
//
// The list opens on whatever was last fetched, which can be hours old. Marking
// that read would clear notes nobody has been shown, so an opening waits for a
// newer response, marks it read once, and then holds on to it: a later refetch
// carries no unread marks and would clear them from under the reader.
export function createFeedOpening() {
    let before = null;
    let held = null;
    return {
        // `currentData` is the response already in hand, or null.
        open(currentData) {
            before = currentData;
            held = null;
        },
        receive(data) {
            if (held) return { shown: held, stamp: false };
            if (data == null || data === before) return { shown: data, stamp: false };
            held = data;
            return { shown: held, stamp: true };
        },
    };
}
