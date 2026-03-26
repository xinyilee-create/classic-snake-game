const http = require("http");
const fs = require("fs");
const path = require("path");
const { URL } = require("url");

const PORT = Number(process.env.PORT || 3001);
const MAX_LIVES = 3;
const ROOT = __dirname;

const MIME_TYPES = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
};

const dbConfig = {
  host: process.env.DB_HOST || process.env.PGHOST,
  port: Number(process.env.DB_PORT || process.env.PGPORT || 5432),
  database: process.env.DB_NAME || process.env.PGDATABASE,
  user: process.env.DB_USER || process.env.PGUSER,
  password: process.env.DB_PASSWORD || process.env.PGPASSWORD,
};

const hasDbConfig = Boolean(dbConfig.host && dbConfig.database && dbConfig.user);

let store;

initStore()
  .then((nextStore) => {
    store = nextStore;

    const server = http.createServer((req, res) => {
      handleRequest(req, res).catch((error) => {
        console.error(error);
        sendJson(res, 500, { error: "internal_server_error" });
      });
    });

    server.listen(PORT, "0.0.0.0", () => {
      const mode = store.mode === "postgres" ? "postgres" : "memory";
      console.log(`Classic Snake listening on ${PORT} (${mode} mode)`);
    });
  })
  .catch((error) => {
    console.error("Failed to initialize app", error);
    process.exit(1);
  });

async function initStore() {
  if (hasDbConfig) {
    try {
      const { Pool } = require("pg");
      const pool = new Pool({ ...dbConfig, ssl: false });
      await pool.query(`
        create table if not exists snake_players (
          id serial primary key,
          player_name text not null unique,
          total_score integer not null default 0,
          best_score integer not null default 0,
          lives_used integer not null default 0,
          registered_at timestamptz not null default now(),
          updated_at timestamptz not null default now()
        )
      `);
      await pool.query(`
        create table if not exists snake_runs (
          id serial primary key,
          player_name text not null,
          score integer not null default 0,
          life_number integer not null,
          created_at timestamptz not null default now()
        )
      `);

      return createPostgresStore(pool);
    } catch (error) {
      console.warn("PostgreSQL unavailable. Falling back to in-memory mode.");
      console.warn(error.message);
    }
  }

  return createMemoryStore();
}

async function handleRequest(req, res) {
  const requestUrl = new URL(req.url, `http://${req.headers.host || "localhost"}`);

  if (req.method === "GET" && requestUrl.pathname === "/health") {
    sendJson(res, 200, { ok: true, mode: store.mode });
    return;
  }

  if (req.method === "POST" && requestUrl.pathname === "/api/register") {
    const body = await readJsonBody(req);
    const name = normalizeName(body?.name);
    if (!name) {
      sendJson(res, 400, { error: "missing_name" });
      return;
    }

    const player = await store.registerPlayer(name);
    sendJson(res, 200, { player, maxLives: MAX_LIVES, mode: store.mode });
    return;
  }

  if (req.method === "GET" && requestUrl.pathname === "/api/player") {
    const name = normalizeName(requestUrl.searchParams.get("name"));
    if (!name) {
      sendJson(res, 400, { error: "missing_name" });
      return;
    }

    const player = await store.getPlayer(name);
    if (!player) {
      sendJson(res, 404, { error: "player_not_found" });
      return;
    }

    sendJson(res, 200, { player, maxLives: MAX_LIVES, mode: store.mode });
    return;
  }

  if (req.method === "POST" && requestUrl.pathname === "/api/finish-life") {
    const body = await readJsonBody(req);
    const name = normalizeName(body?.name);
    const score = Number(body?.score || 0);

    if (!name) {
      sendJson(res, 400, { error: "missing_name" });
      return;
    }

    if (!Number.isFinite(score) || score < 0) {
      sendJson(res, 400, { error: "invalid_score" });
      return;
    }

    const result = await store.finishLife(name, Math.floor(score));
    if (result.error) {
      sendJson(res, result.status || 400, { error: result.error, player: result.player || null });
      return;
    }

    const leaderboard = await store.getLeaderboard();
    sendJson(res, 200, {
      player: result.player,
      leaderboard,
      maxLives: MAX_LIVES,
      mode: store.mode,
    });
    return;
  }

  if (req.method === "GET" && requestUrl.pathname === "/api/leaderboard") {
    const leaderboard = await store.getLeaderboard();
    sendJson(res, 200, { leaderboard, maxLives: MAX_LIVES, mode: store.mode });
    return;
  }

  serveStatic(requestUrl.pathname, res);
}

function serveStatic(pathname, res) {
  const requestPath = pathname === "/" ? "/index.html" : pathname;
  const safePath = path.normalize(requestPath).replace(/^(\.\.[/\\])+/, "");
  const filePath = path.join(ROOT, safePath);

  if (!filePath.startsWith(ROOT)) {
    sendText(res, 403, "Forbidden");
    return;
  }

  fs.readFile(filePath, (error, file) => {
    if (error) {
      fs.readFile(path.join(ROOT, "index.html"), (fallbackError, fallbackFile) => {
        if (fallbackError) {
          sendText(res, 404, "Not found");
          return;
        }

        res.writeHead(200, { "Content-Type": MIME_TYPES[".html"] });
        res.end(fallbackFile);
      });
      return;
    }

    const ext = path.extname(filePath);
    res.writeHead(200, {
      "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
    });
    res.end(file);
  });
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";

    req.on("data", (chunk) => {
      body += chunk;
    });

    req.on("end", () => {
      if (!body) {
        resolve({});
        return;
      }

      try {
        resolve(JSON.parse(body));
      } catch (error) {
        reject(error);
      }
    });

    req.on("error", reject);
  });
}

function sendJson(res, status, payload) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(payload));
}

function sendText(res, status, text) {
  res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8" });
  res.end(text);
}

function normalizeName(value) {
  return typeof value === "string" ? value.trim() : "";
}

function createMemoryStore() {
  let nextId = 1;
  const players = new Map();
  const runs = [];

  return {
    mode: "memory",
    async registerPlayer(name) {
      if (!players.has(name)) {
        const now = new Date().toISOString();
        players.set(name, {
          id: nextId++,
          name,
          totalScore: 0,
          bestScore: 0,
          livesUsed: 0,
          livesLeft: MAX_LIVES,
          registeredAt: now,
          updatedAt: now,
        });
      }

      return clonePlayer(players.get(name));
    },
    async getPlayer(name) {
      return players.has(name) ? clonePlayer(players.get(name)) : null;
    },
    async finishLife(name, score) {
      const player = players.get(name);
      if (!player) {
        return { error: "player_not_found", status: 404 };
      }

      if (player.livesUsed >= MAX_LIVES) {
        return { error: "no_lives_left", status: 409, player: clonePlayer(player) };
      }

      player.livesUsed += 1;
      player.livesLeft = Math.max(0, MAX_LIVES - player.livesUsed);
      player.totalScore += score;
      player.bestScore = Math.max(player.bestScore, score);
      player.updatedAt = new Date().toISOString();
      runs.push({
        playerName: name,
        score,
        lifeNumber: player.livesUsed,
        createdAt: player.updatedAt,
      });

      return { player: clonePlayer(player) };
    },
    async getLeaderboard() {
      return Array.from(players.values())
        .sort((a, b) => {
          return (
            b.totalScore - a.totalScore ||
            b.bestScore - a.bestScore ||
            String(a.registeredAt).localeCompare(String(b.registeredAt)) ||
            String(a.updatedAt).localeCompare(String(b.updatedAt)) ||
            a.name.localeCompare(b.name)
          );
        })
        .map((player, index) => ({
          rank: index + 1,
          ...clonePlayer(player),
        }));
    },
  };
}

function createPostgresStore(pool) {
  return {
    mode: "postgres",
    async registerPlayer(name) {
      await pool.query(
        `
          insert into snake_players (player_name)
          values ($1)
          on conflict (player_name) do nothing
        `,
        [name]
      );

      return this.getPlayer(name);
    },
    async getPlayer(name) {
      const result = await pool.query(
        `
          select *
          from snake_players
          where player_name = $1
        `,
        [name]
      );

      return result.rows.length ? mapPlayer(result.rows[0]) : null;
    },
    async finishLife(name, score) {
      const client = await pool.connect();

      try {
        await client.query("begin");

        const playerResult = await client.query(
          `
            select *
            from snake_players
            where player_name = $1
            for update
          `,
          [name]
        );

        if (!playerResult.rows.length) {
          await client.query("rollback");
          return { error: "player_not_found", status: 404 };
        }

        const player = playerResult.rows[0];
        if (player.lives_used >= MAX_LIVES) {
          await client.query("rollback");
          return { error: "no_lives_left", status: 409, player: mapPlayer(player) };
        }

        const nextLivesUsed = player.lives_used + 1;
        const nextTotalScore = player.total_score + score;
        const nextBestScore = Math.max(player.best_score, score);

        await client.query(
          `
            update snake_players
            set
              total_score = $2,
              best_score = $3,
              lives_used = $4,
              updated_at = now()
            where player_name = $1
          `,
          [name, nextTotalScore, nextBestScore, nextLivesUsed]
        );

        await client.query(
          `
            insert into snake_runs (player_name, score, life_number)
            values ($1, $2, $3)
          `,
          [name, score, nextLivesUsed]
        );

        await client.query("commit");

        return { player: await this.getPlayer(name) };
      } catch (error) {
        await client.query("rollback");
        throw error;
      } finally {
        client.release();
      }
    },
    async getLeaderboard() {
      const result = await pool.query(`
        select
          player_name as name,
          total_score,
          best_score,
          lives_used,
          registered_at,
          updated_at
        from snake_players
        order by
          total_score desc,
          best_score desc,
          registered_at asc,
          updated_at asc,
          player_name asc
      `);

      return result.rows.map((row, index) => ({
        rank: index + 1,
        ...mapPlayer(row),
      }));
    },
  };
}

function mapPlayer(row) {
  return {
    id: row.id,
    name: row.player_name || row.name,
    totalScore: row.total_score,
    bestScore: row.best_score,
    livesUsed: row.lives_used,
    livesLeft: Math.max(0, MAX_LIVES - row.lives_used),
    registeredAt: row.registered_at,
    updatedAt: row.updated_at,
  };
}

function clonePlayer(player) {
  return {
    id: player.id,
    name: player.name,
    totalScore: player.totalScore,
    bestScore: player.bestScore,
    livesUsed: player.livesUsed,
    livesLeft: player.livesLeft,
    registeredAt: player.registeredAt,
    updatedAt: player.updatedAt,
  };
}
