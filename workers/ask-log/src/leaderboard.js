// Global leaderboards for Stack Tower, AR Survival and Grave Mistake.
//
//   POST /api/leaderboard/register  {}                                → { id, token, name }
//   POST /api/leaderboard/name      { id, token, name }               → { name } | 409 { error: 'taken' } | 400 { error: 'invalid' }
//   POST /api/leaderboard/score     { id, token, game, score, extra } → { improved, rank, best: { score, extra } }
//   GET  /api/leaderboard?game=stack[&id=...][&limit=50]              → { game, total, top: [...], me }
//
// A player is a random id plus a secret token kept in the browser (only the token's SHA-256 is stored), so nobody
// can rename someone else or post scores as them. Usernames are unique ignoring case: `name_key` has a UNIQUE index,
// so when two people register or rename to the same name at the same moment, SQLite accepts exactly one write and
// the other gets a constraint error, which becomes "taken" (or, for a generated name, a retry with a new one).
// Nothing checks first and writes second, so there is no window in which a duplicate can slip in.
//
// Each player keeps one row per game: their best. Ranking is score high → low, then extra low → high, then whoever
// got there first. Grave Mistake's score is levels cleared in one run and extra is the deaths it took.

const GAMES = {
    'stack': { maxScore: 100000, maxExtra: 0 },
    'ar-survival': { maxScore: 100000000, maxExtra: 0 },
    'grave-mistake': { maxScore: 24, maxExtra: 10000000 }, // maxScore = number of levels in rules.js
};
const REGISTRATIONS_PER_IP_PER_HOUR = 30;
const SCORES_PER_PLAYER_PER_MINUTE = 30;
const NAME_RE = /^[A-Za-z0-9_]{3,16}$/;
const RESERVED = /^(admin|administrator|mod|moderator|system|support|staff|official|null|undefined|anonymous|bibek|bibekkoirala|koirala)\d*$/i;

const ADJECTIVES = ['Swift', 'Brave', 'Clever', 'Mighty', 'Silent', 'Lucky', 'Cosmic', 'Fuzzy', 'Golden', 'Hidden', 'Jolly',
    'Nimble', 'Rapid', 'Sneaky', 'Sunny', 'Witty', 'Bold', 'Calm', 'Daring', 'Eager', 'Fearless', 'Gentle', 'Happy', 'Icy',
    'Keen', 'Lively', 'Merry', 'Noble', 'Proud', 'Quick', 'Royal', 'Shiny', 'Steady', 'Tiny', 'Vivid', 'Wild', 'Zesty',
    'Amber', 'Crimson', 'Emerald', 'Frosty', 'Mystic', 'Neon', 'Polar', 'Rusty', 'Solar', 'Stormy', 'Turbo', 'Velvet'];
const NOUNS = ['Falcon', 'Tiger', 'Panda', 'Otter', 'Fox', 'Wolf', 'Eagle', 'Koala', 'Lynx', 'Raven', 'Shark', 'Yak',
    'Badger', 'Comet', 'Dragon', 'Gecko', 'Hawk', 'Jaguar', 'Lemur', 'Moose', 'Owl', 'Panther', 'Penguin', 'Rhino',
    'Rocket', 'Sparrow', 'Squid', 'Turtle', 'Viper', 'Walrus', 'Phoenix', 'Pixel', 'Ninja', 'Wizard', 'Knight', 'Pilot',
    'Ranger', 'Meteor', 'Nomad', 'Golem', 'Yeti', 'Bison', 'Cobra', 'Heron', 'Ibex', 'Mantis', 'Orca', 'Puma'];

const json = (data, status = 200) => Response.json(data, {
    status, headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' },
});

export async function leaderboard(request, url, env, { fromSite, readJson }) {
    const action = url.pathname.replace(/^\/api\/leaderboard\/?/, '');
    if (request.method === 'GET' && action === '') return board(url, env);
    if (request.method !== 'POST') return json({ error: 'method' }, 405);
    if (!fromSite(request)) return json({ error: 'forbidden' }, 403);
    const body = (await readJson(request)) || {};
    if (action === 'register') return register(request, env);
    if (action === 'name') return rename(body, env);
    if (action === 'score') return submit(body, env);
    return json({ error: 'not found' }, 404);
}

/** Old players' IPs are only needed for the sign-up rate limit; the daily cron clears them. */
export function leaderboardCleanup(env) {
    return env.DB.prepare("UPDATE players SET ip = NULL WHERE ip IS NOT NULL AND created < datetime('now', '-1 day')");
}

const isUnique = (e) => /UNIQUE constraint failed/i.test(String(e && e.message));

function randomName(attempt) {
    const pick = (list) => list[crypto.getRandomValues(new Uint32Array(1))[0] % list.length];
    // more digits on later attempts, so a crowded name space still resolves quickly
    const digits = String(crypto.getRandomValues(new Uint32Array(1))[0] % 10 ** (2 + Math.min(attempt, 4))).padStart(2, '0');
    return (pick(ADJECTIVES) + pick(NOUNS) + digits).slice(0, 16);
}

async function sha256(text) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function randomToken() {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function auth(body, env) {
    const id = typeof body.id === 'string' ? body.id.slice(0, 64) : '';
    const token = typeof body.token === 'string' ? body.token.slice(0, 128) : '';
    if (!id || !token) return null;
    return env.DB.prepare('SELECT id, name FROM players WHERE id = ? AND token_hash = ?').bind(id, await sha256(token)).first();
}

async function register(request, env) {
    const ip = request.headers.get('CF-Connecting-IP') || '';
    const recent = await env.DB.prepare(
        "SELECT COUNT(*) AS n FROM players WHERE ip = ? AND created > datetime('now', '-1 hour')"
    ).bind(ip).first();
    if (recent && recent.n >= REGISTRATIONS_PER_IP_PER_HOUR) return json({ error: 'slow down' }, 429);

    const id = crypto.randomUUID(), token = randomToken(), hash = await sha256(token);
    for (let attempt = 0; attempt < 8; attempt++) {
        const name = randomName(attempt);
        try {
            await env.DB.prepare(
                `INSERT INTO players (id, token_hash, name, name_key, ip, created, updated)
                 VALUES (?, ?, ?, ?, ?, datetime('now'), datetime('now'))`
            ).bind(id, hash, name, name.toLowerCase(), ip).run();
            return json({ id, token, name });
        } catch (e) {
            if (!isUnique(e)) throw e; // someone holds (or just took) this name: try another
        }
    }
    return json({ error: 'busy' }, 503);
}

async function rename(body, env) {
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!NAME_RE.test(name)) {
        return json({ error: 'invalid', message: 'Use 3–16 letters, numbers or underscores.' }, 400);
    }
    if (RESERVED.test(name)) return json({ error: 'invalid', message: 'That name is reserved. Try another.' }, 400);
    const me = await auth(body, env);
    if (!me) return json({ error: 'unknown player' }, 401);
    if (me.name === name) return json({ name });
    try {
        // name_key is UNIQUE: of two simultaneous claims on one name, only one of these UPDATEs can succeed
        await env.DB.prepare("UPDATE players SET name = ?, name_key = ?, updated = datetime('now') WHERE id = ?")
            .bind(name, name.toLowerCase(), me.id).run();
    } catch (e) {
        if (isUnique(e)) return json({ error: 'taken', message: 'That name is taken. Try another.' }, 409);
        throw e;
    }
    return json({ name });
}

async function submit(body, env) {
    const game = GAMES[body.game] ? body.game : null;
    if (!game) return json({ error: 'unknown game' }, 400);
    const { maxScore, maxExtra } = GAMES[game];
    const score = Math.floor(Number(body.score)), extra = Math.floor(Number(body.extra) || 0);
    if (!Number.isFinite(score) || score < 1 || score > maxScore || extra < 0 || extra > maxExtra) {
        return json({ error: 'invalid score' }, 400);
    }
    const me = await auth(body, env);
    if (!me) return json({ error: 'unknown player' }, 401);

    const recent = await env.DB.prepare(
        "SELECT COUNT(*) AS n FROM score_log WHERE player_id = ? AND ts > datetime('now', '-1 minute')"
    ).bind(me.id).first();
    if (recent && recent.n >= SCORES_PER_PLAYER_PER_MINUTE) return json({ error: 'slow down' }, 429);

    // One statement keeps the better of the stored and the new score, so racing submissions can't lose a best.
    const [, write] = await env.DB.batch([
        env.DB.prepare("INSERT INTO score_log (player_id, ts) VALUES (?, datetime('now'))").bind(me.id),
        env.DB.prepare(
            `INSERT INTO scores (game, player_id, score, extra, ts) VALUES (?, ?, ?, ?, datetime('now'))
             ON CONFLICT (game, player_id) DO UPDATE SET score = excluded.score, extra = excluded.extra, ts = excluded.ts
             WHERE excluded.score > scores.score OR (excluded.score = scores.score AND excluded.extra < scores.extra)`
        ).bind(game, me.id, score, extra),
        env.DB.prepare("DELETE FROM score_log WHERE ts < datetime('now', '-10 minutes')"),
    ]);
    const mine = await myRank(env, game, me.id);
    return json({ improved: write.meta.changes > 0, rank: mine && mine.rank, best: mine && { score: mine.score, extra: mine.extra } });
}

async function myRank(env, game, id) {
    return env.DB.prepare(
        `SELECT s.score, s.extra, p.name,
                (SELECT COUNT(*) FROM scores o WHERE o.game = s.game AND (o.score > s.score
                    OR (o.score = s.score AND (o.extra < s.extra OR (o.extra = s.extra AND o.ts < s.ts))))) + 1 AS rank
         FROM scores s JOIN players p ON p.id = s.player_id WHERE s.game = ? AND s.player_id = ?`
    ).bind(game, id).first();
}

async function board(url, env) {
    const game = url.searchParams.get('game');
    if (!GAMES[game]) return json({ error: 'unknown game' }, 400);
    const limit = Math.max(1, Math.min(100, Number(url.searchParams.get('limit')) || 50));
    const id = (url.searchParams.get('id') || '').slice(0, 64);
    const [top, count, player] = await env.DB.batch([
        env.DB.prepare(
            `SELECT p.id, p.name, s.score, s.extra FROM scores s JOIN players p ON p.id = s.player_id
             WHERE s.game = ? ORDER BY s.score DESC, s.extra ASC, s.ts ASC LIMIT ?`
        ).bind(game, limit),
        env.DB.prepare('SELECT COUNT(*) AS n FROM scores WHERE game = ?').bind(game),
        env.DB.prepare('SELECT name FROM players WHERE id = ?').bind(id),
    ]);
    const me = id ? await myRank(env, game, id) : null;
    return json({
        game,
        total: count.results[0].n,
        // `me` marks the asking player's own row; other players' ids are never sent
        top: top.results.map((r, i) => ({ rank: i + 1, name: r.name, score: r.score, extra: r.extra, me: r.id === id })),
        me: me ? { rank: me.rank, name: me.name, score: me.score, extra: me.extra }
            : player.results[0] ? { rank: null, name: player.results[0].name } : null,
    });
}
