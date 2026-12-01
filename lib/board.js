// Western Strength lifter board, shared by the /api functions. Entries live in Upstash Redis.
// There is no exec password: the phone alert for each PR carries buttons that approve, reject
// or remove it, each signed with that entry's own random token.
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
// Auto-approval: a PR goes straight on the board unless something about it looks off.
// Lifts above these multiples of bodyweight are national-level, so a person checks them first
const MAX_RATIO = {
  men: { squat: 3, bench: 2, deadlift: 3.3 },
  women: { squat: 2.5, bench: 1.5, deadlift: 2.8 },
};
const MAX_AUTO_DOTS = 400;
const MAX_AUTO_JUMP = 0.15;
const MAX_AUTO_PER_HOUR = 5;

const PUBLIC_FIELDS = ["id", "name", "sex", "weight_class", "squat", "bench", "deadlift", "total", "dots", "source", "reviewed_at"];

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

export function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

// Upstash Redis over its REST API. Vercel's Upstash integration sets one of these pairs
// (with whatever prefix was picked when connecting it)
const env = suffix => Object.entries(process.env).find(([name, value]) => value && (name.endsWith(`KV_REST_API_${suffix}`) || name.endsWith(`REDIS_REST_${suffix}`)))?.[1];
class NotConnected extends Error {}
function store() {
  const url = env("URL");
  const token = env("TOKEN");
  if (!url || !token) throw new NotConnected("The board's database isn't connected yet.");
  return { url: url.replace(/\/$/, ""), token };
}

async function send(path, body) {
  const { url, token } = store();
  const res = await fetch(url + path, { method: "POST", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok || data.error) throw new Error(data.error || `Redis ${res.status}`);
  return data;
}

export const redis = async (...command) => (await send("", command)).result;
// Several commands that all happen or none do
export const atomically = commands => send("/multi-exec", commands);

const key = id => `ws:e:${id}`;

export async function allEntries() {
  const ids = await redis("SMEMBERS", "ws:ids");
  if (!ids.length) return [];
  const rows = await redis("MGET", ...ids.map(key));
  return rows.filter(Boolean).map(row => JSON.parse(row));
}

// One-time copy of the lifters already on the old Cloudflare site, the first time the board loads.
// Their exact bodyweights stay behind: the board never needs them again
const OLD_BOARD = "https://western-strength.arrenwes.workers.dev/api/board";
export async function importOldBoard() {
  if ((await redis("SET", "ws:imported", "1", "NX")) !== "OK") return;
  try {
    const res = await fetch(OLD_BOARD, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) throw new Error(`Old board ${res.status}`);
    const { entries } = await res.json();
    const commands = [];
    for (const e of entries) {
      const id = await redis("INCR", "ws:next");
      const saved = { ...publicEntry(e), id, bodyweight: null, video: "", token: crypto.randomUUID().replace(/-/g, ""),
        status: "approved", submitted_at: e.reviewed_at, reviewed_at: e.reviewed_at };
      commands.push(["SET", key(id), JSON.stringify(saved)], ["SADD", "ws:ids", String(id)]);
    }
    if (commands.length) await atomically(commands);
  } catch (err) {
    // Try again on the next visit
    await redis("DEL", "ws:imported");
    console.error("import failed", err);
  }
}

export const publicEntry = e => Object.fromEntries(PUBLIC_FIELDS.map(f => [f, e[f]]));

export async function sha256(text) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, "0")).join("");
}

// Counts submissions per visitor per hour. Addresses are stored only as a salted hash
async function rateKey(request) {
  const ip = request.headers.get("x-real-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "local";
  return `ws:rl:${Math.floor(Date.now() / 3600000)}:${await sha256(store().token + ip)}`;
}

// The commands that take a lifter's one spot on the board, replacing any older one
function approveCommands(entry, all) {
  const old = all.filter(o => o.id !== entry.id && o.status === "approved" && o.sex === entry.sex && o.name.toLowerCase() === entry.name.toLowerCase());
  return [
    ...old.flatMap(o => [["DEL", key(o.id)], ["SREM", "ws:ids", String(o.id)]]),
    ["SET", key(entry.id), JSON.stringify(entry)],
    ["SADD", "ws:ids", String(entry.id)],
  ];
}

const kg = n => `${Math.round(n * 10) / 10}`;
const liftLine = e => `${e.name}: ${kg(e.squat)} / ${kg(e.bench)} / ${kg(e.deadlift)}, total ${kg(e.total)} kg (DOTS ${e.dots.toFixed(1)}).`;

// Ping the execs' phones through ntfy.sh. Name and lifts only: bodyweight never leaves the database
async function notify({ title, body, tags, actions = [] }) {
  // Subscribe to this topic in the ntfy app to get the alerts
  const topic = process.env.NTFY_TOPIC || "ws-pr-p3w3il0bbm9e9h";
  if (!topic) return;
  const headers = { Title: title, Tags: tags };
  if (actions.length) headers.Actions = actions.map(([label, url]) => `http, ${label}, ${url}, method=POST, clear=true`).join("; ");
  try {
    await fetch(`https://ntfy.sh/${topic}`, { method: "POST", headers, body, signal: AbortSignal.timeout(4000) });
  } catch (err) {
    console.error("ntfy failed", err);
  }
}

const reviewUrl = (origin, e, action) => `${origin}/api/review?id=${e.id}&token=${e.token}&action=${action}`;

export async function submit(request) {
  let body;
  try { body = await request.json(); } catch { body = {}; }
  // The hidden "website" field is only ever filled in by bots
  if (body.website) return json({ ok: true });
  const rl = await rateKey(request);
  const recent = Number(await redis("GET", rl)) || 0;
  if (recent >= SUBMITS_PER_HOUR) return json({ error: "Too many submissions. Try again in an hour." }, 429);
  const { error, entry } = validate(body);
  if (error) return json({ error }, 400);
  const all = await allEntries();
  if (all.filter(e => e.status === "pending").length >= MAX_PENDING) return json({ error: "The exec team has a backlog right now. Try again in a few days." }, 503);
  const previous = all.find(o => o.status === "approved" && o.sex === entry.sex && o.name.toLowerCase() === entry.name.toLowerCase());
  const reason = holdReason(entry, previous, recent);
  const now = new Date().toISOString();
  const saved = {
    ...entry, id: await redis("INCR", "ws:next"), token: crypto.randomUUID().replace(/-/g, ""),
    status: reason ? "pending" : "approved", submitted_at: now, reviewed_at: reason ? null : now,
  };
  await atomically([
    ...(reason ? [["SET", key(saved.id), JSON.stringify(saved)], ["SADD", "ws:ids", String(saved.id)]] : approveCommands(saved, all)),
    ["INCR", rl],
    ["EXPIRE", rl, "7200"],
  ]);
  const origin = new URL(request.url).origin;
  await notify(reason
    ? { title: "PR needs a look", tags: "warning", body: `${liftLine(saved)} Held because ${reason}.`,
        actions: [["Approve", reviewUrl(origin, saved, "approve")], ["Reject", reviewUrl(origin, saved, "reject")]] }
    : { title: "PR added to the board", tags: "muscle", body: `${liftLine(saved)} Tap Remove if it's wrong.`,
        actions: [["Remove", reviewUrl(origin, saved, "remove")]] });
  return json({ ok: true, approved: !reason }, 201);
}

export async function review(request) {
  const params = new URL(request.url).searchParams;
  const all = await allEntries();
  const entry = all.find(e => String(e.id) === params.get("id"));
  if (!entry || !params.get("token") || (await sha256(params.get("token"))) !== (await sha256(entry.token))) {
    return json({ error: "That entry is already gone." }, 404);
  }
  const action = params.get("action");
  if (action === "approve" && entry.status === "approved") return json({ ok: true });
  if (action === "approve") {
    const approved = { ...entry, status: "approved", reviewed_at: new Date().toISOString() };
    await atomically(approveCommands(approved, all));
    await notify({ title: `Approved ${entry.name}`, tags: "white_check_mark", body: "They're on the board now.",
      actions: [["Remove", reviewUrl(new URL(request.url).origin, approved, "remove")]] });
    return json({ ok: true });
  }
  // Rejected and removed entries are deleted outright, so no bodyweight is kept
  if (action === "reject" || action === "remove") {
    await atomically([["DEL", key(entry.id)], ["SREM", "ws:ids", String(entry.id)]]);
    await notify({ title: `${action === "reject" ? "Rejected" : "Removed"} ${entry.name}`, tags: "wastebasket", body: "They're off the board." });
    return json({ ok: true });
  }
  return json({ error: "Unknown action." }, 400);
}

// Turns a thrown error into the friendly message the page shows
export function guard(handler) {
  return async request => {
    try {
      return await handler(request);
    } catch (err) {
      console.error(err);
      if (err instanceof NotConnected) return json({ error: err.message }, 503);
      return json({ error: "Something went wrong. Try again in a minute." }, 500);
    }
  };
}
