import { describe, it, expect, beforeEach, vi } from 'vitest';
import { env } from 'cloudflare:test';
import { HTTPException } from 'hono/http-exception';
import worker from '../../src/index.js';
import { accessEnv, signAccessToken, stubJwksEndpoint } from './access-token.js';

const mockAssetsFetch = vi.fn().mockResolvedValue(new Response('index.html'));

function makeEnv(overrides = {}) {
    // Force DEV_USER_EMAIL off by default so the no-identity / 403 tests assert
    // the real unauthenticated branch. `env` carries the developer's local
    // .dev.vars value, which would otherwise leak in and make those tests pass
    // (or fail) incidentally depending on local config. Tests that need the
    // dev-fallback behavior re-add it via envOverrides.
    return {
        ...env,
        ...accessEnv,
        DEV_USER_EMAIL: undefined,
        ASSETS: { fetch: mockAssetsFetch },
        DB: env.DB,
        ...overrides,
    };
}

// `email` signs a Cloudflare Access token for that address, the way Access would.
// Omit it to act as an unauthenticated request (an unknown user, or a request that
// never went through Access at all). test/worker/access.test.js covers what
// happens to a token that doesn't verify.
async function req(method, path, { body, email, envOverrides } = {}) {
    const init = { method, headers: {} };
    if (body !== undefined) {
        init.body = JSON.stringify(body);
        init.headers['Content-Type'] = 'application/json';
    }
    if (email) init.headers['Cf-Access-Jwt-Assertion'] = await signAccessToken({ email });
    return worker.fetch(new Request(`https://example.com${path}`, init), makeEnv(envOverrides));
}

// Schema comes from the real migrations/*.sql, applied in test/apply-migrations.js.
beforeEach(async () => {
    // Access tokens are verified against the team's published keys, so the test
    // signing key has to be served the way Cloudflare serves the real one.
    await stubJwksEndpoint();
    // Children before parents: watch_sessions, reveals, posts, and the other
    // per-episode tables all carry foreign keys into users and seasons, and
    // leftover rows from any of the discussion-adjacent tests below would
    // otherwise make the DELETE FROM users / seasons / shows further down fail.
    await env.DB.exec('DELETE FROM watch_sessions');
    await env.DB.exec('DELETE FROM reveals');
    await env.DB.exec('DELETE FROM reactions');
    await env.DB.exec('DELETE FROM watch_offsets');
    await env.DB.exec('DELETE FROM episode_statuses');
    await env.DB.exec('DELETE FROM posts');
    await env.DB.exec('DELETE FROM watched');
    await env.DB.exec('DELETE FROM currently_watching');
    await env.DB.exec('DELETE FROM user_emails');
    await env.DB.exec('DELETE FROM users');
    await env.DB.exec('DELETE FROM seasons');
    await env.DB.exec('DELETE FROM shows');
    // 'Alice' is one person; 'Bob & Carol' is a couple sharing a column with two emails.
    await env.DB.prepare(
        "INSERT INTO users (id, name, sort_order) VALUES ('user-alice', 'Alice', 1)",
    ).run();
    await env.DB.prepare(
        "INSERT INTO users (id, name, sort_order) VALUES ('user-bob', 'Bob & Carol', 2)",
    ).run();
    await env.DB.exec(
        'INSERT INTO user_emails (email, user_id) VALUES ' +
            "('alice@example.com', 'user-alice'), " +
            "('bob@example.com', 'user-bob'), " +
            "('carol@example.com', 'user-bob')",
    );
    await env.DB.exec(
        'INSERT INTO shows (id, name, url, created_at) VALUES ' +
            "(1, 'Show One', 'https://example.com/show-one', '2026-01-01T00:00:00.000Z'), " +
            "(2, 'Another Show', '', '2026-01-01T00:00:00.000Z')",
    );
    // Season ids 1 and 41 are kept from the fixture this suite grew up with, so
    // the many tests that address them by id need no change.
    await env.DB.exec(
        'INSERT INTO seasons (id, show_id, number, subtitle, url, episode_count, created_at) VALUES ' +
            "(1, 1, 1, 'Opening Act', 'https://example.com/show-one/1', 13, '2026-01-01T00:00:00.000Z'), " +
            "(41, 2, 41, '', '', 13, '2026-01-01T00:00:00.000Z')",
    );
});

// ---------------------------------------------------------------------------
// Static assets
// ---------------------------------------------------------------------------

describe('static assets', () => {
    it('serves / via ASSETS', async () => {
        const response = await req('GET', '/');
        expect(mockAssetsFetch).toHaveBeenCalled();
        expect(await response.text()).toBe('index.html');
    });

    it('returns 404 JSON for unknown /api/* paths', async () => {
        const response = await req('GET', '/api/nope');
        expect(response.status).toBe(404);
        expect((await response.json()).error).toBe('Unknown API endpoint');
    });
});

// ---------------------------------------------------------------------------
// Cache headers
// ---------------------------------------------------------------------------

// Every API response is per-caller and immediately stale — the spoiler gate
// alone means two people asking for the same URL get different bodies — so none
// of it may be held by a browser or an intermediary.
describe('cache headers', () => {
    it('marks a successful API response no-store', async () => {
        const r = await req('GET', '/api/board', { email: 'alice@example.com' });
        expect(r.headers.get('Cache-Control')).toBe('no-store');
    });

    it('marks the unknown-endpoint 404 no-store', async () => {
        const r = await req('GET', '/api/nope');
        expect(r.headers.get('Cache-Control')).toBe('no-store');
    });

    // The header is set before the handler runs precisely so this case is
    // covered: a throw rejects next(), so a response built by app.onError never
    // comes back through the middleware to be decorated on the way out.
    it('marks an error response no-store', async () => {
        const r = await req('GET', '/api/board', {
            envOverrides: {
                DB: {
                    prepare() {
                        throw new Error('boom');
                    },
                },
            },
        });
        expect(r.status).toBe(500);
        expect(r.headers.get('Cache-Control')).toBe('no-store');
    });

    it('leaves static assets alone', async () => {
        const r = await req('GET', '/');
        expect(r.headers.get('Cache-Control')).toBeNull();
    });
});

// ---------------------------------------------------------------------------
// Error handling
// ---------------------------------------------------------------------------

describe('error handling', () => {
    it('returns JSON 500 when an unexpected error is thrown', async () => {
        const r = await req('GET', '/api/board', {
            envOverrides: {
                DB: {
                    prepare() {
                        throw new Error('boom');
                    },
                },
            },
        });
        expect(r.status).toBe(500);
        expect((await r.json()).error).toBe('Internal error');
    });

    it('honors a custom Response attached to an HTTPException', async () => {
        const r = await req('GET', '/api/board', {
            envOverrides: {
                DB: {
                    prepare() {
                        throw new HTTPException(503, {
                            res: new Response(JSON.stringify({ error: 'Down for maintenance' }), {
                                status: 503,
                                headers: {
                                    'Content-Type': 'application/json',
                                    'Retry-After': '30',
                                },
                            }),
                        });
                    },
                },
            },
        });
        expect(r.status).toBe(503);
        expect(r.headers.get('Retry-After')).toBe('30');
        expect((await r.json()).error).toBe('Down for maintenance');
    });
});

// ---------------------------------------------------------------------------
// GET /api/board
// ---------------------------------------------------------------------------

describe('GET /api/board', () => {
    it('returns users ordered by sort_order and seasons ordered by id', async () => {
        const r = await req('GET', '/api/board');
        expect(r.status).toBe(200);
        const { users, seasons } = await r.json();
        expect(users.map((u) => u.name)).toEqual(['Alice', 'Bob & Carol']);
        expect(seasons.map((s) => s.id)).toEqual([1, 41]);
    });

    it('does not leak user emails to the client', async () => {
        const { users } = await (await req('GET', '/api/board')).json();
        expect(users[0]).not.toHaveProperty('email');
    });

    it('resolves "me" from the Access token', async () => {
        const { me } = await (await req('GET', '/api/board', { email: 'bob@example.com' })).json();
        expect(me).toEqual({ id: 'user-bob', name: 'Bob & Carol' });
    });

    it('resolves either email of a shared column to the same user', async () => {
        const bob = await (await req('GET', '/api/board', { email: 'bob@example.com' })).json();
        const carol = await (await req('GET', '/api/board', { email: 'carol@example.com' })).json();
        expect(bob.me.id).toBe('user-bob');
        expect(carol.me.id).toBe('user-bob');
    });

    it('matches the token email case-insensitively', async () => {
        const { me } = await (await req('GET', '/api/board', { email: 'BOB@EXAMPLE.COM' })).json();
        expect(me.id).toBe('user-bob');
    });

    it('matches a mixed-case email stored in the roster (COLLATE NOCASE)', async () => {
        await env.DB.prepare(
            "INSERT INTO user_emails (email, user_id) VALUES ('Alice.Second@Example.COM', 'user-alice')",
        ).run();
        const { me } = await (
            await req('GET', '/api/board', { email: 'alice.second@example.com' })
        ).json();
        expect(me.id).toBe('user-alice');
    });

    it('returns me: null when there is no identity', async () => {
        const { me } = await (await req('GET', '/api/board')).json();
        expect(me).toBeNull();
    });

    it('returns me: null when the email is not a known user', async () => {
        const { me } = await (
            await req('GET', '/api/board', { email: 'stranger@example.com' })
        ).json();
        expect(me).toBeNull();
    });

    it('falls back to DEV_USER_EMAIL when no Access token is present', async () => {
        const { me } = await (
            await req('GET', '/api/board', {
                envOverrides: { DEV_USER_EMAIL: 'alice@example.com' },
            })
        ).json();
        expect(me.id).toBe('user-alice');
    });

    it('lists shows by name and gives each season its show, number, and url', async () => {
        const body = await (await req('GET', '/api/board')).json();
        expect(body.shows).toEqual([
            { id: 2, name: 'Another Show', url: '' },
            { id: 1, name: 'Show One', url: 'https://example.com/show-one' },
        ]);
        const s1 = body.seasons.find((s) => s.id === 1);
        expect(s1).toMatchObject({
            show_id: 1,
            number: 1,
            subtitle: 'Opening Act',
            url: 'https://example.com/show-one/1',
            episode_count: 13,
        });
        expect(s1).not.toHaveProperty('wikipedia_url');
    });

    it('gives each user an empty currently_watching map by default', async () => {
        const body = await (await req('GET', '/api/board')).json();
        for (const u of body.users) expect(u.currently_watching).toEqual({});
    });

    it('reports currently_watching per show', async () => {
        await req('PUT', '/api/currently-watching', {
            body: { show_id: 1, season_id: 1 },
            email: 'alice@example.com',
        });
        await req('PUT', '/api/currently-watching', {
            body: { show_id: 2, season_id: 41 },
            email: 'alice@example.com',
        });
        const body = await (await req('GET', '/api/board')).json();
        const alice = body.users.find((u) => u.id === 'user-alice');
        expect(alice.currently_watching).toEqual({ 1: 1, 2: 41 });
    });

    it('reports watched_by per season', async () => {
        await req('POST', '/api/watched', { body: { season_id: 1 }, email: 'alice@example.com' });
        await req('POST', '/api/watched', { body: { season_id: 1 }, email: 'bob@example.com' });
        const { seasons } = await (await req('GET', '/api/board')).json();
        const s1 = seasons.find((s) => s.id === 1);
        expect(s1.watched_by.sort()).toEqual(['user-alice', 'user-bob']);
        const s41 = seasons.find((s) => s.id === 41);
        expect(s41.watched_by).toEqual([]);
    });

    it('reports post_count across every episode of a season', async () => {
        await req('POST', '/api/seasons/1/episodes/1/posts', {
            body: { body: 'first' },
            email: 'alice@example.com',
        });
        await req('POST', '/api/seasons/1/episodes/5/posts', {
            body: { body: 'second' },
            email: 'bob@example.com',
        });
        const { seasons } = await (await req('GET', '/api/board')).json();
        expect(seasons.find((s) => s.id === 1).post_count).toBe(2);
        expect(seasons.find((s) => s.id === 41).post_count).toBe(0);
    });
});

// ---------------------------------------------------------------------------
// PUT /api/currently-watching
// ---------------------------------------------------------------------------

describe('PUT /api/currently-watching', () => {
    it('sets the currently-watching season for the caller', async () => {
        const r = await req('PUT', '/api/currently-watching', {
            body: { show_id: 1, season_id: 1 },
            email: 'alice@example.com',
        });
        expect(r.status).toBe(200);
        const body = await r.json();
        expect(body).toMatchObject({
            success: true,
            user_id: 'user-alice',
            show_id: 1,
            season_id: 1,
        });
    });

    it('clears the currently-watching season when season_id is null', async () => {
        await req('PUT', '/api/currently-watching', {
            body: { show_id: 1, season_id: 1 },
            email: 'alice@example.com',
        });
        await req('PUT', '/api/currently-watching', {
            body: { show_id: 1, season_id: null },
            email: 'alice@example.com',
        });
        const { users } = await (await req('GET', '/api/board')).json();
        const alice = users.find((u) => u.id === 'user-alice');
        expect(alice.currently_watching).toEqual({});
    });

    it('updates the board response immediately', async () => {
        await req('PUT', '/api/currently-watching', {
            body: { show_id: 2, season_id: 41 },
            email: 'bob@example.com',
        });
        const { users } = await (await req('GET', '/api/board')).json();
        const bob = users.find((u) => u.id === 'user-bob');
        expect(bob.currently_watching).toEqual({ 2: 41 });
    });

    it('only updates the caller — other users are unaffected', async () => {
        await req('PUT', '/api/currently-watching', {
            body: { show_id: 1, season_id: 1 },
            email: 'alice@example.com',
        });
        const { users } = await (await req('GET', '/api/board')).json();
        const bob = users.find((u) => u.id === 'user-bob');
        expect(bob.currently_watching).toEqual({});
    });

    it('either partner of a shared column can set it', async () => {
        await req('PUT', '/api/currently-watching', {
            body: { show_id: 1, season_id: 1 },
            email: 'carol@example.com',
        });
        const { users } = await (await req('GET', '/api/board')).json();
        const bob = users.find((u) => u.id === 'user-bob');
        expect(bob.currently_watching).toEqual({ 1: 1 });
    });

    it('is idempotent — setting the same season twice returns 200', async () => {
        // Works because SQLite counts same-value updates in meta.changes; this
        // pins that subtlety so the upsert's not-watched guard (INSERT …
        // ON CONFLICT DO UPDATE) can't regress it into a spurious 409.
        await req('PUT', '/api/currently-watching', {
            body: { show_id: 1, season_id: 1 },
            email: 'alice@example.com',
        });
        const r = await req('PUT', '/api/currently-watching', {
            body: { show_id: 1, season_id: 1 },
            email: 'alice@example.com',
        });
        expect(r.status).toBe(200);
        const { users } = await (await req('GET', '/api/board')).json();
        const alice = users.find((u) => u.id === 'user-alice');
        expect(alice.currently_watching).toEqual({ 1: 1 });
    });

    it('returns 403 when there is no identity', async () => {
        const r = await req('PUT', '/api/currently-watching', {
            body: { show_id: 1, season_id: 1 },
        });
        expect(r.status).toBe(403);
    });

    it('returns 403 when the email is not a known user', async () => {
        const r = await req('PUT', '/api/currently-watching', {
            body: { show_id: 1, season_id: 1 },
            email: 'stranger@example.com',
        });
        expect(r.status).toBe(403);
    });

    it('returns 404 for an unknown season', async () => {
        const r = await req('PUT', '/api/currently-watching', {
            body: { show_id: 1, season_id: 999 },
            email: 'alice@example.com',
        });
        expect(r.status).toBe(404);
    });

    it('returns 409 for a season the caller has already watched', async () => {
        await req('POST', '/api/watched', { body: { season_id: 1 }, email: 'alice@example.com' });
        const r = await req('PUT', '/api/currently-watching', {
            body: { show_id: 1, season_id: 1 },
            email: 'alice@example.com',
        });
        expect(r.status).toBe(409);
        expect((await r.json()).error).toBe('You have already watched Show One Season 1');
        const { users } = await (await req('GET', '/api/board')).json();
        const alice = users.find((u) => u.id === 'user-alice');
        expect(alice.currently_watching).toEqual({});
    });

    it('allows a season someone else (but not the caller) has watched', async () => {
        await req('POST', '/api/watched', { body: { season_id: 1 }, email: 'bob@example.com' });
        const r = await req('PUT', '/api/currently-watching', {
            body: { show_id: 1, season_id: 1 },
            email: 'alice@example.com',
        });
        expect(r.status).toBe(200);
    });

    it('returns 400 when show_id is missing', async () => {
        const r = await req('PUT', '/api/currently-watching', {
            body: { season_id: 1 },
            email: 'alice@example.com',
        });
        expect(r.status).toBe(400);
    });

    it('returns 400 when season_id is not a positive integer', async () => {
        const r = await req('PUT', '/api/currently-watching', {
            body: { show_id: 1, season_id: -1 },
            email: 'alice@example.com',
        });
        expect(r.status).toBe(400);
    });

    it('keeps one pick per show — setting one show leaves the other alone', async () => {
        await req('PUT', '/api/currently-watching', {
            body: { show_id: 2, season_id: 41 },
            email: 'alice@example.com',
        });
        await req('PUT', '/api/currently-watching', {
            body: { show_id: 1, season_id: 1 },
            email: 'alice@example.com',
        });
        const body = await (await req('GET', '/api/board')).json();
        expect(body.users.find((u) => u.id === 'user-alice').currently_watching).toEqual({
            1: 1,
            2: 41,
        });
    });

    it('returns 400 when the season belongs to a different show', async () => {
        const res = await req('PUT', '/api/currently-watching', {
            body: { show_id: 1, season_id: 41 },
            email: 'alice@example.com',
        });
        expect(res.status).toBe(400);
        expect((await res.json()).error).toMatch(/not part of/);
    });

    it('returns 404 for an unknown show', async () => {
        const res = await req('PUT', '/api/currently-watching', {
            body: { show_id: 999, season_id: null },
            email: 'alice@example.com',
        });
        expect(res.status).toBe(404);
    });
});

// ---------------------------------------------------------------------------
// POST /api/watched
// ---------------------------------------------------------------------------

describe('POST /api/watched', () => {
    it('marks the calling user as having watched a season', async () => {
        const r = await req('POST', '/api/watched', {
            body: { season_id: 1 },
            email: 'alice@example.com',
        });
        expect(r.status).toBe(201);
        const body = await r.json();
        expect(body).toMatchObject({ success: true, user_id: 'user-alice', season_id: 1 });
    });

    it('clears the season as currently-watching when marked seen', async () => {
        await req('PUT', '/api/currently-watching', {
            body: { show_id: 1, season_id: 1 },
            email: 'alice@example.com',
        });
        await req('POST', '/api/watched', { body: { season_id: 1 }, email: 'alice@example.com' });
        const { users } = await (await req('GET', '/api/board')).json();
        const alice = users.find((u) => u.id === 'user-alice');
        expect(alice.currently_watching).toEqual({});
    });

    it('leaves currently-watching alone when a different season is marked seen', async () => {
        await req('PUT', '/api/currently-watching', {
            body: { show_id: 2, season_id: 41 },
            email: 'alice@example.com',
        });
        await req('POST', '/api/watched', { body: { season_id: 1 }, email: 'alice@example.com' });
        const { users } = await (await req('GET', '/api/board')).json();
        const alice = users.find((u) => u.id === 'user-alice');
        expect(alice.currently_watching).toEqual({ 2: 41 });
    });

    it("clears only the finished season's show pick", async () => {
        await req('PUT', '/api/currently-watching', {
            body: { show_id: 1, season_id: 1 },
            email: 'alice@example.com',
        });
        await req('PUT', '/api/currently-watching', {
            body: { show_id: 2, season_id: 41 },
            email: 'alice@example.com',
        });
        await req('POST', '/api/watched', { body: { season_id: 1 }, email: 'alice@example.com' });
        const body = await (await req('GET', '/api/board')).json();
        expect(body.users.find((u) => u.id === 'user-alice').currently_watching).toEqual({
            2: 41,
        });
    });

    it('is idempotent — marking twice does not error or duplicate', async () => {
        await req('POST', '/api/watched', { body: { season_id: 1 }, email: 'alice@example.com' });
        const r = await req('POST', '/api/watched', {
            body: { season_id: 1 },
            email: 'alice@example.com',
        });
        expect(r.status).toBe(201);
        const row = await env.DB.prepare(
            'SELECT COUNT(*) AS count FROM watched WHERE user_id = ? AND season_id = ?',
        )
            .bind('user-alice', 1)
            .first();
        expect(row.count).toBe(1);
    });

    it('attributes to the caller, not a client-supplied id', async () => {
        // The body has no user_id field; identity is server-derived from the email.
        await req('POST', '/api/watched', {
            body: { season_id: 1, user_id: 'user-bob' },
            email: 'alice@example.com',
        });
        const { user_id } = await (
            await req('POST', '/api/watched', {
                body: { season_id: 41 },
                email: 'alice@example.com',
            })
        ).json();
        expect(user_id).toBe('user-alice');
        const bobRows = await env.DB.prepare(
            'SELECT COUNT(*) AS count FROM watched WHERE user_id = ?',
        )
            .bind('user-bob')
            .first();
        expect(bobRows.count).toBe(0);
    });

    it('attributes both partners of a shared column to the same user', async () => {
        // Carol marks it; the board credits the shared "user-bob" column, and Bob
        // can later remove it — they act as one column.
        await req('POST', '/api/watched', { body: { season_id: 41 }, email: 'carol@example.com' });
        let { seasons } = await (await req('GET', '/api/board')).json();
        expect(seasons.find((s) => s.id === 41).watched_by).toEqual(['user-bob']);

        const del = await req('DELETE', '/api/watched/41', { email: 'bob@example.com' });
        expect(del.status).toBe(200);
        ({ seasons } = await (await req('GET', '/api/board')).json());
        expect(seasons.find((s) => s.id === 41).watched_by).toEqual([]);
    });

    it('returns 403 when the caller is not a known user', async () => {
        const r = await req('POST', '/api/watched', {
            body: { season_id: 1 },
            email: 'stranger@example.com',
        });
        expect(r.status).toBe(403);
    });

    it('returns 403 when there is no identity', async () => {
        const r = await req('POST', '/api/watched', { body: { season_id: 1 } });
        expect(r.status).toBe(403);
    });

    it('returns 404 for an unknown season', async () => {
        const r = await req('POST', '/api/watched', {
            body: { season_id: 999 },
            email: 'alice@example.com',
        });
        expect(r.status).toBe(404);
    });

    it('returns 400 when season_id is missing', async () => {
        const r = await req('POST', '/api/watched', { body: {}, email: 'alice@example.com' });
        expect(r.status).toBe(400);
    });

    it('returns 400 when season_id is not a positive integer', async () => {
        const r = await req('POST', '/api/watched', {
            body: { season_id: -3 },
            email: 'alice@example.com',
        });
        expect(r.status).toBe(400);
    });

    it('returns 400 for malformed JSON body', async () => {
        const r = await worker.fetch(
            new Request('https://example.com/api/watched', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Cf-Access-Jwt-Assertion': await signAccessToken({
                        email: 'alice@example.com',
                    }),
                },
                body: 'not-json',
            }),
            makeEnv(),
        );
        expect(r.status).toBe(400);
        expect((await r.json()).error).toBe('Invalid JSON body');
    });
});

// ---------------------------------------------------------------------------
// DELETE /api/watched/:season_id
// ---------------------------------------------------------------------------

describe('DELETE /api/watched/:season_id', () => {
    beforeEach(async () => {
        await req('POST', '/api/watched', { body: { season_id: 1 }, email: 'alice@example.com' });
        await req('POST', '/api/watched', { body: { season_id: 1 }, email: 'bob@example.com' });
    });

    it('removes only the calling user’s mark', async () => {
        const r = await req('DELETE', '/api/watched/1', { email: 'alice@example.com' });
        expect(r.status).toBe(200);
        const { seasons } = await (await req('GET', '/api/board')).json();
        expect(seasons.find((s) => s.id === 1).watched_by).toEqual(['user-bob']);
    });

    it('is a no-op (still 200) when the mark does not exist', async () => {
        const r = await req('DELETE', '/api/watched/41', { email: 'alice@example.com' });
        expect(r.status).toBe(200);
        expect((await r.json()).success).toBe(true);
    });

    it('returns 403 when there is no identity', async () => {
        const r = await req('DELETE', '/api/watched/1');
        expect(r.status).toBe(403);
    });

    it('returns 400 for a non-numeric season_id', async () => {
        const r = await req('DELETE', '/api/watched/abc', { email: 'alice@example.com' });
        expect(r.status).toBe(400);
    });
});

// ---------------------------------------------------------------------------
// Shows and seasons
// ---------------------------------------------------------------------------

describe('POST /api/shows', () => {
    it('creates a show, trimming the name', async () => {
        const res = await req('POST', '/api/shows', {
            body: { name: '  Taskmaster ', url: 'https://example.com/taskmaster' },
            email: 'alice@example.com',
        });
        expect(res.status).toBe(201);
        const { show } = await res.json();
        expect(show).toMatchObject({ name: 'Taskmaster', url: 'https://example.com/taskmaster' });
        const board = await (await req('GET', '/api/board')).json();
        expect(board.shows.map((s) => s.name)).toContain('Taskmaster');
    });

    it('defaults url to empty', async () => {
        const res = await req('POST', '/api/shows', {
            body: { name: 'Taskmaster' },
            email: 'alice@example.com',
        });
        expect((await res.json()).show.url).toBe('');
    });

    it('returns 409 for a name that differs only in case', async () => {
        const res = await req('POST', '/api/shows', {
            body: { name: 'show one' },
            email: 'alice@example.com',
        });
        expect(res.status).toBe(409);
        expect((await res.json()).error).toMatch(/already exists/);
    });

    it.each([
        [{ name: '' }, /name/],
        [{ name: '   ' }, /name/],
        [{ name: 'x'.repeat(101) }, /name/],
        [{ name: 'Ok', url: 'javascript:alert(1)' }, /url/],
        [{ name: 'Ok', url: 'ftp://example.com' }, /url/],
        [{ name: 'Ok', url: `https://example.com/${'x'.repeat(500)}` }, /url/],
    ])('returns 400 for %j', async (body, message) => {
        const res = await req('POST', '/api/shows', { body, email: 'alice@example.com' });
        expect(res.status).toBe(400);
        expect((await res.json()).error).toMatch(message);
    });

    it('returns 403 for a caller off the roster', async () => {
        const res = await req('POST', '/api/shows', { body: { name: 'Taskmaster' } });
        expect(res.status).toBe(403);
    });
});

describe('PATCH /api/shows/:show_id', () => {
    it('renames a show and changes its link', async () => {
        const res = await req('PATCH', '/api/shows/1', {
            body: { name: 'Show Uno', url: '' },
            email: 'bob@example.com',
        });
        expect(res.status).toBe(200);
        expect((await res.json()).show).toEqual({ id: 1, name: 'Show Uno', url: '' });
    });

    it('allows a change of case to its own name', async () => {
        const res = await req('PATCH', '/api/shows/1', {
            body: { name: 'SHOW ONE' },
            email: 'bob@example.com',
        });
        expect(res.status).toBe(200);
    });

    it("returns 409 when renaming onto another show's name, in any case", async () => {
        const res = await req('PATCH', '/api/shows/1', {
            body: { name: 'another show' },
            email: 'bob@example.com',
        });
        expect(res.status).toBe(409);
    });

    it('returns 400 for an empty body', async () => {
        const res = await req('PATCH', '/api/shows/1', { body: {}, email: 'bob@example.com' });
        expect(res.status).toBe(400);
    });

    it('returns 404 for an unknown show', async () => {
        const res = await req('PATCH', '/api/shows/999', {
            body: { name: 'X' },
            email: 'bob@example.com',
        });
        expect(res.status).toBe(404);
    });

    it('returns 403 for a caller off the roster', async () => {
        const res = await req('PATCH', '/api/shows/1', { body: { name: 'X' } });
        expect(res.status).toBe(403);
    });
});

describe('POST /api/shows/:show_id/seasons', () => {
    it('adds a season to a show', async () => {
        const res = await req('POST', '/api/shows/1/seasons', {
            body: { number: 2, episode_count: 6, subtitle: ' Second ', url: '' },
            email: 'alice@example.com',
        });
        expect(res.status).toBe(201);
        const { season } = await res.json();
        expect(season).toMatchObject({
            show_id: 1,
            number: 2,
            subtitle: 'Second',
            url: '',
            episode_count: 6,
        });
        const board = await (await req('GET', '/api/board')).json();
        expect(board.seasons.find((s) => s.id === season.id)).toMatchObject({
            post_count: 0,
            watched_by: [],
        });
    });

    it('allows the same number under a different show', async () => {
        const res = await req('POST', '/api/shows/2/seasons', {
            body: { number: 1, episode_count: 6 },
            email: 'alice@example.com',
        });
        expect(res.status).toBe(201);
    });

    it('returns 409 for a number the show already has', async () => {
        const res = await req('POST', '/api/shows/1/seasons', {
            body: { number: 1, episode_count: 6 },
            email: 'alice@example.com',
        });
        expect(res.status).toBe(409);
        expect((await res.json()).error).toMatch(/already has Season 1/);
    });

    it.each([
        [{ number: 0, episode_count: 6 }, /number/],
        [{ number: 1000, episode_count: 6 }, /number/],
        [{ number: 1.5, episode_count: 6 }, /number/],
        [{ number: 3, episode_count: 0 }, /episode_count/],
        [{ number: 3, episode_count: 51 }, /episode_count/],
        [{ number: 3 }, /episode_count/],
        [{ number: 3, episode_count: 6, subtitle: 'x'.repeat(101) }, /subtitle/],
        [{ number: 3, episode_count: 6, url: 'javascript:alert(1)' }, /url/],
    ])('returns 400 for %j', async (body, message) => {
        const res = await req('POST', '/api/shows/1/seasons', {
            body,
            email: 'alice@example.com',
        });
        expect(res.status).toBe(400);
        expect((await res.json()).error).toMatch(message);
    });

    it('returns 404 for an unknown show', async () => {
        const res = await req('POST', '/api/shows/999/seasons', {
            body: { number: 1, episode_count: 6 },
            email: 'alice@example.com',
        });
        expect(res.status).toBe(404);
    });

    it('returns 403 for a caller off the roster', async () => {
        const res = await req('POST', '/api/shows/1/seasons', {
            body: { number: 2, episode_count: 6 },
        });
        expect(res.status).toBe(403);
    });
});

describe('PATCH /api/seasons/:season_id', () => {
    const now = '2026-01-02T00:00:00.000Z';

    it('updates subtitle, url, and episode count', async () => {
        const res = await req('PATCH', '/api/seasons/1', {
            body: { subtitle: 'New', url: 'https://example.com/new', episode_count: 20 },
            email: 'alice@example.com',
        });
        expect(res.status).toBe(200);
        expect((await res.json()).season).toMatchObject({
            id: 1,
            subtitle: 'New',
            url: 'https://example.com/new',
            episode_count: 20,
        });
    });

    it('leaves unspecified fields alone', async () => {
        await req('PATCH', '/api/seasons/1', {
            body: { episode_count: 12 },
            email: 'alice@example.com',
        });
        const board = await (await req('GET', '/api/board')).json();
        expect(board.seasons.find((s) => s.id === 1)).toMatchObject({
            subtitle: 'Opening Act',
            episode_count: 12,
        });
    });

    // One row per table the shrink guard consults; each alone must block.
    it.each([
        [
            'a post',
            `INSERT INTO posts (season_id, episode, user_id, body, created_at)
             VALUES (1, 9, 'user-alice', 'hi', '${now}')`,
        ],
        [
            'an episode status',
            `INSERT INTO episode_statuses (user_id, season_id, episode, status, reason, created_at)
             VALUES ('user-alice', 1, 9, 'skipping', 'recap', '${now}')`,
        ],
        [
            'a reveal',
            `INSERT INTO reveals (user_id, season_id, episode, created_at)
             VALUES ('user-alice', 1, 9, '${now}')`,
        ],
        [
            'a watch session',
            `INSERT INTO watch_sessions (user_id, season_id, episode, last_activity_at)
             VALUES ('user-alice', 1, 9, '${now}')`,
        ],
        [
            'a watch offset',
            `INSERT INTO watch_offsets (user_id, season_id, episode, adjust_secs, updated_at)
             VALUES ('user-alice', 1, 9, 30, '${now}')`,
        ],
    ])('refuses to drop below an episode with %s', async (_label, sql) => {
        await env.DB.prepare(sql).run();
        const res = await req('PATCH', '/api/seasons/1', {
            body: { episode_count: 8 },
            email: 'alice@example.com',
        });
        expect(res.status).toBe(409);
        expect((await res.json()).error).toMatch(/Episode 9/);
        const ok = await req('PATCH', '/api/seasons/1', {
            body: { episode_count: 9 },
            email: 'alice@example.com',
        });
        expect(ok.status).toBe(200);
    });

    it('ignores activity on other seasons', async () => {
        await env.DB.prepare(
            `INSERT INTO reveals (user_id, season_id, episode, created_at)
             VALUES ('user-alice', 41, 12, '${now}')`,
        ).run();
        const res = await req('PATCH', '/api/seasons/1', {
            body: { episode_count: 3 },
            email: 'alice@example.com',
        });
        expect(res.status).toBe(200);
    });

    it('rejects changing number or show_id', async () => {
        const res = await req('PATCH', '/api/seasons/1', {
            body: { number: 5 },
            email: 'alice@example.com',
        });
        expect(res.status).toBe(400);
    });

    it('returns 404 for an unknown season', async () => {
        const res = await req('PATCH', '/api/seasons/999', {
            body: { subtitle: 'x' },
            email: 'alice@example.com',
        });
        expect(res.status).toBe(404);
    });

    it('returns 403 for a caller off the roster', async () => {
        const res = await req('PATCH', '/api/seasons/1', { body: { subtitle: 'x' } });
        expect(res.status).toBe(403);
    });
});

describe("GET /api/board — the caller's place", () => {
    const board = async (email) => (await req('GET', '/api/board', { email })).json();
    const session = (user, season, episode, minutesAgo) => {
        const at = new Date(Date.now() - minutesAgo * 60_000).toISOString();
        return env.DB.prepare('INSERT INTO watch_sessions VALUES (?, ?, ?, 0, ?, ?)')
            .bind(user, season, episode, at, at)
            .run();
    };

    it('returns the most recently active live session with its correction', async () => {
        await session('user-bob', 1, 3, 60);
        await session('user-bob', 41, 2, 5);
        await env.DB.prepare(
            "INSERT INTO watch_offsets VALUES ('user-bob', 41, 2, -15, '2026-01-01T00:00:00.000Z')",
        ).run();
        const { live_session, now } = await board('carol@example.com');
        expect(live_session).toMatchObject({ season_id: 41, episode: 2, adjust_secs: -15 });
        expect(Date.parse(now)).not.toBeNaN();
    });

    it('leaves out a session idle for over three hours', async () => {
        await session('user-alice', 1, 3, 181);
        expect((await board('alice@example.com')).live_session).toBeNull();
    });

    it("tells nobody about anyone else's place", async () => {
        await session('user-bob', 1, 3, 5);
        for (const email of ['alice@example.com', 'stranger@example.com', undefined]) {
            const { live_session, seasons } = await board(email);
            expect(live_session).toBeNull();
            expect(seasons.every((s) => s.my_last_episode === null)).toBe(true);
        }
    });

    it('takes the highest episode posted in or timed', async () => {
        await session('user-alice', 1, 3, 600);
        await req('POST', '/api/seasons/1/episodes/5/posts', {
            body: { body: 'called it' },
            email: 'alice@example.com',
        });
        const { seasons } = await board('alice@example.com');
        expect(seasons.map((s) => [s.id, s.my_last_episode])).toEqual([
            [1, 5],
            [41, null],
        ]);
    });
});
