import { useState, useMemo } from 'preact/hooks';
import { createSubmitGuard } from './submit-guard.js';
import { useSubmitGuard } from './hooks.js';
import { orderPosts, quoteSnippet, bodyAfterPost, replyTargetGone, skipLabel } from './utils.js';

// A note being written: its text, the note it answers, and the guard that keeps
// it from being sent twice. Both setters take a value or an updater. This one
// lasts as long as the component holding it.
export function useLocalDraft() {
    const [body, setBody] = useState('');
    // Episode-scoped, so the chip and the note it points at cannot drift apart, and
    // so one board's half-written reply does not follow you to another.
    const [replyTo, setReplyTo] = useState(null);
    const [guard] = useState(createSubmitGuard);
    return { body, setBody, replyTo, setReplyTo, guard };
}

// Everything about one episode's discussion that is not how it is drawn.
// `inputRef` is the compose box, so that tapping Reply can focus it.
export function useEpisode({ ep, meId, actions, draft, inputRef }) {
    const placed = useMemo(() => orderPosts(ep.posts), [ep.posts]);

    // Episode-scoped for the same reason as the reply chip — one note editable per
    // board at a time, by construction.
    //
    // Passed to PostList as onStartEdit=${setEditingId} — a raw setter,
    // not a call guarded by EditForm's canCancel(). So clicking the ✎ on a
    // different note unmounts an in-flight EditForm instead of being blocked
    // while its save is still in flight. That's mild, and in fact correct: the
    // user already pressed Save, so letting that save land is the right
    // outcome, not a bug. canCancel() only guards backing out via Cancel or
    // Escape — i.e. not saving at all — it isn't meant to, and doesn't, cover
    // navigating away to edit something else instead.
    const [editingId, setEditingId] = useState(null);
    // Which post's ⋯ menu is open, or null for none — one at a time, same as
    // editingId, and episode-scoped for the same reason.
    const [menuFor, setMenuFor] = useState(null);

    const startReply = (post) => {
        draft.setReplyTo({
            id: post.id,
            author_name: post.mine ? 'You' : post.author_name,
            snippet: quoteSnippet(post.body),
        });
        // Raises the keyboard on a phone with the chip already in place.
        inputRef.current?.focus();
    };

    const submitPost = async (body, { onPosted } = {}) => {
        const replyToId = draft.replyTo?.id ?? null;
        // A chip whose note was deleted mid-compose can only keep failing, and
        // it takes the whole compose box down with it: the text stays (a failed
        // post must not discard it), so every later attempt sends the same dead
        // parent id and fails identically. Dropping the chip lets the next
        // attempt go out as an ordinary note; the banner says what happened.
        //
        // Both paths clear through a functional update keyed on the id, for the
        // reason saveEdit's does: the user may have raised a chip on a
        // different note while this was in flight, and neither a late success
        // nor a dead parent should close over it.
        const clearChip = () => draft.setReplyTo((cur) => (cur?.id === replyToId ? null : cur));
        const posted = await actions.addPost(ep.episode, body, replyToId, {
            onFailure: (err) => {
                if (replyTargetGone(replyToId, err)) clearChip();
            },
            onPosted,
        });
        if (posted) clearChip();
        return posted;
    };

    const saveEdit = async (postId, body) => {
        const saved = await actions.editPost(postId, body);
        // Stay in the editor on failure: the banner explains why, and the rewritten
        // text is still in the box rather than discarded.
        // The functional update matters: the user may have cancelled this note's
        // editor and opened a different one while this save was in flight, so a
        // stale success must not close an editor it does not own.
        if (saved) setEditingId((cur) => (cur === postId ? null : cur));
    };

    // Choosing an emoji closes the menu, whether it added or removed one.
    const react = (postId, emoji, on) => {
        setMenuFor(null);
        return actions.setReaction(postId, emoji, on);
    };

    const others = ep.authors.filter((a) => !a.mine).map((a) => a.name);
    const skips = skipLabel(ep.statuses, meId);
    const mySkip = ep.statuses?.find((s) => s.user_id === meId) ?? null;
    // The caller's own notes are serialized even on a locked board, so this
    // count is exact whether or not the board is readable.
    const myCount = ep.posts.filter((p) => p.mine).length;
    // Someone else's notes, on a board still locked: how many Show would add.
    const hiddenCount = ep.readable ? 0 : ep.count - ep.posts.length;

    return {
        placed,
        startReply,
        cancelReply: () => draft.setReplyTo(null),
        submitPost,
        editingId,
        setEditingId,
        saveEdit,
        menuFor,
        toggleMenu: (id) => setMenuFor((cur) => (cur === id ? null : id)),
        react,
        others,
        myCount,
        skips,
        mySkip,
        hiddenCount,
    };
}

// The compose box's way of sending. `onPost` resolves whether the note was posted.
export function usePostForm({ draft, onPost }) {
    const { body, setBody } = draft;
    const { busy, run } = useSubmitGuard(draft.guard);

    const submit = async (e) => {
        e.preventDefault();
        const posted = await run(body, (trimmed) => onPost(trimmed));
        // The box stays editable during the flight, so it may no longer hold
        // what was submitted: bodyAfterPost clears only the text that actually
        // posted, and leaves anything typed on top of it alone. It compares
        // against the raw `body` captured by this render, not the trimmed text
        // that was sent — see utils.js for why the difference bit.
        if (posted) setBody((current) => bodyAfterPost(current, body));
    };

    // Enter posts, as it would in an <input>. Shift+Enter
    // is the escape hatch for a line break, which renders because .post-body is
    // white-space: pre-wrap. `enterkeyhint="send"` on the box below is what says
    // so on a phone: a textarea's return key is otherwise labelled with a plain
    // ⏎, which promises a newline this form does not give it.
    const keyDown = (e) => {
        if (e.key !== 'Enter' || e.shiftKey) return;
        e.preventDefault();
        submit(e);
    };

    return { busy, submit, keyDown };
}
