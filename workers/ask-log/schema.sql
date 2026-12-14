CREATE TABLE IF NOT EXISTS questions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts TEXT NOT NULL,            -- UTC, 'YYYY-MM-DD HH:MM:SS'
    question TEXT NOT NULL,
    answer_kind TEXT,            -- what the bot did: answer, list, say, fallback (= no answer found)
    answer_title TEXT,           -- title of the item it answered with, if any
    page TEXT,                   -- page the chat was opened on
    session TEXT,                -- random id per browser tab, groups one visitor's questions
    ip TEXT,
    country TEXT,
    region TEXT,
    city TEXT,
    timezone TEXT,
    asn INTEGER,
    as_org TEXT,                 -- network owner, e.g. the ISP or a university
    user_agent TEXT,
    referrer TEXT,
    lat REAL,                    -- Cloudflare's rough location (city centre), for the map
    lon REAL
);
CREATE INDEX IF NOT EXISTS questions_ip_ts ON questions (ip, ts);
CREATE INDEX IF NOT EXISTS questions_ts ON questions (ts);

CREATE TABLE IF NOT EXISTS visits (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    visit TEXT NOT NULL,         -- random id per page load
    ts TEXT NOT NULL,            -- opened, UTC
    last_ts TEXT,                -- last update (when they left or switched tabs)
    app TEXT NOT NULL,           -- e.g. tools/pdf-editor, games/ludo
    page TEXT,
    interacted INTEGER NOT NULL DEFAULT 0, -- 1 once they clicked, typed, dropped a file...
    seconds INTEGER NOT NULL DEFAULT 0,    -- time the tab was in view
    ip TEXT,
    country TEXT,
    region TEXT,
    city TEXT,
    timezone TEXT,
    asn INTEGER,
    as_org TEXT,
    user_agent TEXT,
    referrer TEXT,
    lat REAL,
    lon REAL
);
CREATE INDEX IF NOT EXISTS visits_visit ON visits (visit);
CREATE INDEX IF NOT EXISTS visits_ip_ts ON visits (ip, ts);
CREATE INDEX IF NOT EXISTS visits_app_ts ON visits (app, ts);

-- One row per app download (the .apk route), counted once per IP and file per 30 minutes.
-- After RETENTION_DAYS the row stays (for the all-time count) but its IP, network, city and user agent are cleared.
CREATE TABLE IF NOT EXISTS downloads (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts TEXT NOT NULL,            -- UTC
    file TEXT NOT NULL,          -- e.g. /games/chesssight/ChessSight.apk
    version TEXT,                -- from the link's ?v=, e.g. 1.11-test
    ip TEXT,
    country TEXT,
    region TEXT,
    city TEXT,
    timezone TEXT,
    asn INTEGER,
    as_org TEXT,
    user_agent TEXT,
    referrer TEXT,
    lat REAL,
    lon REAL
);
CREATE INDEX IF NOT EXISTS downloads_ip_ts ON downloads (ip, ts);
CREATE INDEX IF NOT EXISTS downloads_ts ON downloads (ts);

-- Game leaderboards (src/leaderboard.js). One player per browser, shared by every game.
CREATE TABLE IF NOT EXISTS players (
    id TEXT PRIMARY KEY,         -- random UUID, kept in the player's browser
    token_hash TEXT NOT NULL,    -- SHA-256 of the secret token the browser also keeps
    name TEXT NOT NULL,          -- shown on the leaderboards, as typed
    name_key TEXT NOT NULL,      -- lower-case name: the UNIQUE index makes names unique ignoring case, even under races
    ip TEXT,                     -- only for the sign-up rate limit; cleared after a day
    created TEXT NOT NULL,
    updated TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS players_name_key ON players (name_key);
CREATE INDEX IF NOT EXISTS players_ip_created ON players (ip, created);

-- Each player's best per game. Ranked by score (high first), then extra (low first), then the earlier ts.
CREATE TABLE IF NOT EXISTS scores (
    game TEXT NOT NULL,          -- stack, ar-survival, grave-mistake
    player_id TEXT NOT NULL REFERENCES players (id),
    score INTEGER NOT NULL,      -- points, blocks, or (Grave Mistake) levels cleared in one run
    extra INTEGER NOT NULL DEFAULT 0, -- Grave Mistake: deaths that run took; 0 elsewhere
    ts TEXT NOT NULL,            -- when this best was set
    PRIMARY KEY (game, player_id)
);
CREATE INDEX IF NOT EXISTS scores_rank ON scores (game, score DESC, extra, ts);

-- Recent submissions, for the per-player rate limit; rows older than 10 minutes are deleted as new ones arrive.
CREATE TABLE IF NOT EXISTS score_log (
    player_id TEXT NOT NULL,
    ts TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS score_log_player_ts ON score_log (player_id, ts);
