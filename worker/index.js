// Western Strength lifter board API. Everything else on the site is served as static files.
const DOTS = {
  men: [-0.000001093, 0.0007391293, -0.1918759221, 24.0900756, -307.75076],
  women: [-0.0000010706, 0.0005158568, -0.1126655495, 13.6175032, -57.96288],
};
const CLASSES = {
  men: [53, 59, 66, 74, 83, 93, 105, 120],
  women: [43, 47, 52, 57, 63, 69, 76, 84],
};
const LIMITS = { bodyweight: [30, 250], squat: [20, 600], bench: [10, 500], deadlift: [20, 600] };
const MAX_PENDING = 200;
// Roomy enough for a whole team on the gym wifi, which all shares one address
const SUBMITS_PER_HOUR = 20;
const LOGIN_FAILS_PER_HOUR = 10;
// Auto-approval: a PR goes straight on the board unless something about it looks off.
// Lifts above these multiples of bodyweight are national-level, so a person checks them first
const MAX_RATIO = {
  men: { squat: 3, bench: 2, deadlift: 3.3 },
  women: { squat: 2.5, bench: 1.5, deadlift: 2.8 },
};
const MAX_AUTO_DOTS = 400;
const MAX_AUTO_JUMP = 0.15;
const MAX_AUTO_PER_HOUR = 5;

const PUBLIC_COLUMNS = "id, name, sex, weight_class, squat, bench, deadlift, total, dots, source, reviewed_at";

export function dotsScore(sex, bodyweight, total) {
  const [a, b, c, d, e] = DOTS[sex];
  const w = Math.min(Math.max(bodyweight, 40), sex === "men" ? 210 : 150);
  return Math.round((total * 500 / (a * w ** 4 + b * w ** 3 + c * w ** 2 + d * w + e)) * 100) / 100;
}

export function weightClass(sex, bodyweight) {
  const list = CLASSES[sex];
  const top = list.find(limit => bodyweight <= limit);
  return top ? String(top) : list[list.length - 1] + "+";
}

export function validate(body) {
  const name = String(body.name ?? "").replace(/\s+/g, " ").trim();
  if (name.length < 2 || name.length > 60 || /[\u0000-\u001f<>]/.test(name)) return { error: "Enter your name (2 to 60 characters)." };
  if (!CLASSES[body.sex]) return { error: "Choose a category." };
  if (body.source !== "meet" && body.source !== "gym") return { error: "Choose where you hit these lifts." };
  if (body.consent !== true) return { error: "Tick the box so we can show your lifts on the board." };
  const nums = {};
  for (const [key, [min, max]] of Object.entries(LIMITS)) {
    const value = Number(body[key]);
    if (!Number.isFinite(value) || value < min || value > max) return { error: `Check your ${key}: it should be between ${min} and ${max} kg.` };
    nums[key] = Math.round(value * 10) / 10;
  }
  let video = String(body.video ?? "").trim();
  if (video) {
    let url;
    try { url = new URL(video); } catch { return { error: "That video link doesn't look right." }; }
    if (url.protocol !== "https:" || video.length > 300) return { error: "That video link doesn't look right." };
    video = url.href;
  }
  const total = Math.round((nums.squat + nums.bench + nums.deadlift) * 10) / 10;
  return {
    entry: {
      name, sex: body.sex, source: body.source, video, ...nums, total,
      dots: dotsScore(body.sex, nums.bodyweight, total),
      weight_class: weightClass(body.sex, nums.bodyweight),
    },
  };
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

async function sha256(text) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, "0")).join("");
}

// Counts events per visitor per hour. Addresses are stored only as a salted hash.
async function overLimit(request, env, bucket, limit) {
  const ip = request.headers.get("cf-connecting-ip") ?? "local";
  const hour = Math.floor(Date.now() / 3600000);
  const key = `${bucket}:${hour}:${await sha256(env.EXEC_PASSWORD + ip)}`;
  const row = await env.DB.prepare("SELECT count FROM rate_limits WHERE key = ?").bind(key).first();
  return { key, hour, count: row?.count ?? 0, blocked: (row?.count ?? 0) >= limit };
}

async function countHit(env, { key, hour }) {
  await env.DB.batch([
    env.DB.prepare("INSERT INTO rate_limits (key, hour, count) VALUES (?, ?, 1) ON CONFLICT(key) DO UPDATE SET count = count + 1").bind(key, hour),
    env.DB.prepare("DELETE FROM rate_limits WHERE hour < ?").bind(hour - 1),
  ]);
}

async function isExec(request, env) {
  const given = (request.headers.get("authorization") ?? "").replace(/^Bearer /, "");
  // Comparing hashes keeps the check from leaking the password through timing
  return Boolean(env.EXEC_PASSWORD) && (await sha256(given)) === (await sha256(env.EXEC_PASSWORD));
}

async function readJson(request) {
  try { return await request.json(); } catch { return {}; }
}

async function board(env) {
  const { results } = await env.DB.prepare(`SELECT ${PUBLIC_COLUMNS} FROM entries WHERE status = 'approved' ORDER BY dots DESC`).all();
  return json({ entries: results });
}

// Why a PR needs a person to look at it, or "" if it can go straight on the board
export function holdReason(entry, previous, recent = 0) {
  if (/https?:|www\.|@|\d{3}/i.test(entry.name) || !/\p{L}{2}/u.test(entry.name)) return "the name looks odd";
  for (const lift of ["squat", "bench", "deadlift"]) {
    const ratio = entry[lift] / entry.bodyweight;
    if (ratio > MAX_RATIO[entry.sex][lift]) return `the ${lift} is ${ratio.toFixed(1)}x bodyweight`;
  }
  if (entry.dots > MAX_AUTO_DOTS) return `DOTS ${entry.dots.toFixed(1)} is elite level`;
  if (entry.bench > entry.squat || entry.bench > entry.deadlift) return "the bench is more than the squat or deadlift";
  if (entry.squat > entry.deadlift * 1.3) return "the squat is far more than the deadlift";
  if (previous && entry.total < previous.total) return `the total is lower than their ${previous.total} kg on the board`;
  if (previous && entry.total > previous.total * (1 + MAX_AUTO_JUMP)) return `the total jumps ${Math.round(entry.total - previous.total)} kg from their ${previous.total} kg`;
  if (recent >= MAX_AUTO_PER_HOUR) return "lots of entries from one place this hour";
  return "";
}

// Ping the execs' phones through ntfy.sh. Name and lifts only: bodyweight never leaves the database
async function notify(env, origin, entry, reason) {
  if (!env.NTFY_TOPIC) return;
  const kg = n => `${Math.round(n * 10) / 10}`;
  try {
    await fetch(`https://ntfy.sh/${env.NTFY_TOPIC}`, {
      method: "POST",
      headers: reason
        ? { Title: "PR needs a look", Click: `${origin}/exec`, Tags: "warning" }
        : { Title: "PR added to the board", Click: `${origin}/exec`, Tags: "muscle" },
      body: `${entry.name}: ${kg(entry.squat)} / ${kg(entry.bench)} / ${kg(entry.deadlift)}, total ${kg(entry.total)} kg (DOTS ${entry.dots.toFixed(1)}). `
        + (reason ? `Held because ${reason}. Tap to approve or reject.` : "Tap to remove it if it's wrong."),
    });
  } catch (err) {
    console.error("ntfy failed", err);
  }
}

async function submit(request, env, ctx) {
  const body = await readJson(request);
  // The hidden "website" field is only ever filled in by bots
  if (body.website) return json({ ok: true });
  const limit = await overLimit(request, env, "submit", SUBMITS_PER_HOUR);
  if (limit.blocked) return json({ error: "Too many submissions. Try again in an hour." }, 429);
  const { error, entry } = validate(body);
  if (error) return json({ error }, 400);
  const pending = await env.DB.prepare("SELECT COUNT(*) AS n FROM entries WHERE status = 'pending'").first();
  if (pending.n >= MAX_PENDING) return json({ error: "The exec team has a backlog right now. Try again in a few days." }, 503);
  const previous = await env.DB.prepare("SELECT total FROM entries WHERE status = 'approved' AND lower(name) = lower(?) AND sex = ?").bind(entry.name, entry.sex).first();
  const reason = holdReason(entry, previous, limit.count);
  const now = new Date().toISOString();
  const insert = env.DB.prepare(
    `INSERT INTO entries (name, sex, bodyweight, squat, bench, deadlift, total, dots, weight_class, source, video, status, submitted_at, reviewed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(entry.name, entry.sex, entry.bodyweight, entry.squat, entry.bench, entry.deadlift, entry.total, entry.dots, entry.weight_class, entry.source, entry.video,
    reason ? "pending" : "approved", now, reason ? null : now);
  // Approved straight away, it takes over the lifter's old spot just as an exec approval would
  if (reason) await insert.run();
  else await env.DB.batch([
    env.DB.prepare("DELETE FROM entries WHERE status = 'approved' AND lower(name) = lower(?) AND sex = ?").bind(entry.name, entry.sex),
    insert,
  ]);
  await countHit(env, limit);
  ctx.waitUntil(notify(env, new URL(request.url).origin, entry, reason));
  return json({ ok: true, approved: !reason }, 201);
}

async function queue(env) {
  const { results } = await env.DB.prepare(
    `SELECT e.*, EXISTS (SELECT 1 FROM entries o WHERE o.status = 'approved' AND lower(o.name) = lower(e.name) AND o.sex = e.sex) AS replaces
     FROM entries e WHERE e.status = 'pending' ORDER BY e.submitted_at`
  ).all();
  return json({ entries: results });
}

async function review(request, env) {
  const { id, action } = await readJson(request);
  const entry = await env.DB.prepare("SELECT id, name, sex, status FROM entries WHERE id = ?").bind(Number(id)).first();
  if (!entry) return json({ error: "That entry is gone. Refresh the page." }, 404);
  if (action === "approve" && entry.status === "pending") {
    // A lifter holds one spot on the board, so a new PR replaces their old one
    await env.DB.batch([
      env.DB.prepare("DELETE FROM entries WHERE status = 'approved' AND lower(name) = lower(?) AND sex = ?").bind(entry.name, entry.sex),
      env.DB.prepare("UPDATE entries SET status = 'approved', reviewed_at = ? WHERE id = ?").bind(new Date().toISOString(), entry.id),
    ]);
    return json({ ok: true });
  }
  // Rejected and removed entries are deleted outright, so no bodyweight is kept
  if (action === "reject" || action === "remove") {
    await env.DB.prepare("DELETE FROM entries WHERE id = ?").bind(entry.id).run();
    return json({ ok: true });
  }
  return json({ error: "Unknown action." }, 400);
}

async function execRoute(request, env, handler) {
  const limit = await overLimit(request, env, "login", LOGIN_FAILS_PER_HOUR);
  if (limit.blocked) return json({ error: "Too many wrong passwords. Try again in an hour." }, 429);
  if (!(await isExec(request, env))) {
    await countHit(env, limit);
    return json({ error: "Wrong password." }, 401);
  }
  return handler();
}

async function api(request, env, ctx, path) {
  const method = request.method;
  if (path === "/api/board" && method === "GET") return board(env);
  if (path === "/api/submit" && method === "POST") return submit(request, env, ctx);
  if (path === "/api/exec/queue" && method === "GET") return execRoute(request, env, () => queue(env));
  if (path === "/api/exec/review" && method === "POST") return execRoute(request, env, () => review(request, env));
  return json({ error: "Not found." }, 404);
}

export default {
  async fetch(request, env, ctx) {
    const path = new URL(request.url).pathname;
    if (!path.startsWith("/api/")) return env.ASSETS.fetch(request);
    try {
      return await api(request, env, ctx, path);
    } catch (err) {
      console.error(err);
      return json({ error: "Something went wrong. Try again in a minute." }, 500);
    }
  },
};
