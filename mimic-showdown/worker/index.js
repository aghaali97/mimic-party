// The build prepends the shared game rules and the five browser assets.
const TTL = 15 * 60 * 1000;
const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const bytes = (n) => crypto.getRandomValues(new Uint8Array(n));
const hex = (a) =>
  Array.from(a, (n) => n.toString(16).padStart(2, "0")).join("");
const roomCode = () => Array.from(bytes(6), (n) => alphabet[n % 32]).join("");
const digest = async (data) =>
  hex(
    new Uint8Array(
      await crypto.subtle.digest(
        "SHA-256",
        typeof data === "string" ? new TextEncoder().encode(data) : data,
      ),
    ),
  );
const headers = {
  "Cache-Control": "no-store",
  "Permissions-Policy": "microphone=(self), camera=()",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
};
const json = (value, status = 200) => Response.json(value, { status, headers });
class Problem extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}
function check(ok, message, status) {
  if (!ok) throw new Problem(message, status);
}
const apiRules = (fn) => {
  try {
    return fn();
  } catch (e) {
    throw new Problem(e.message);
  }
};
function nameOf(v) {
  check(
    typeof v === "string" &&
      v.trim() &&
      v.length <= 16 &&
      !/[\x00-\x1f]/.test(v),
    "Choose a name of 1–16 characters.",
  );
  return v.trim();
}
const encode = (r, members, results, chat = {}) => {
  const { takes, ...game } = r;
  return JSON.stringify({ game, members, results, chat });
};
async function command(req, db, action) {
  const h = req.headers;
  const binary = action === "take";
  const limit = binary ? 2 * maxSamples : action === "chat" ? 24576 : 2048;
  check(
    Number(h.get("content-length") || 0) <= limit,
    "Request too large",
    413,
  );
  const raw = await req.arrayBuffer();
  check(
    binary
      ? raw.byteLength <= maxSamples * 2 && raw.byteLength % 2 === 0
      : raw.byteLength <= limit,
    "Invalid length",
  );
  let data = {};
  if (!binary) {
    try {
      data = JSON.parse(new TextDecoder().decode(raw));
    } catch {
      throw new Problem("Invalid message");
    }
    check(data && typeof data === "object", "Invalid message");
  }
  const entering = action === "join" || action === "create";
  const key = entering ? hex(bytes(24)) : h.get("X-Seat") || "";
  check(/^[0-9a-f]{48}$/.test(key), "Session expired", 401);
  const secret = await digest(key);
  const passenger = entering ? player(hex(bytes(8)), nameOf(data.name)) : null;
  if (action === "create") {
    await db
      .prepare(
        "DELETE FROM rooms WHERE code IN (SELECT code FROM rooms WHERE expires<=? LIMIT 40)",
      )
      .bind(Date.now())
      .run();
    const r = apiRules(() =>
      makeRoom(passenger, data.rounds, false, data.filter, data.first),
    );
    r.uploadSlackMs = 4000;
    const body = encode(r, { [secret]: passenger.id }, {});
    for (let j = 0; j < 4; j++) {
      const code = roomCode();
      const out = await db
        .prepare(
          "INSERT OR IGNORE INTO rooms(code,rev,expires,body) VALUES(?,1,?,?)",
        )
        .bind(code, Date.now() + TTL, body)
        .run();
      if (out.meta.changes === 1) return json({ code, key, id: passenger.id });
    }
    throw new Problem("Please try creating a new room", 503);
  }
  const code =
    (action === "join" ? String(data.code).toUpperCase() : h.get("X-Room")) ||
    "";
  check(
    /^[A-Z2-9]{6}$/.test(code),
    "Check your room code",
    entering ? 400 : 401,
  );
  const hash = binary ? await digest(raw) : null;
  // Atomic revisions serialize concurrent joins, uploads, and phase changes across workers.
  for (let retry = 0; retry < 12; retry++) {
    const row = await db
      .prepare("SELECT rev,expires,body FROM rooms WHERE code=?")
      .bind(code)
      .first();
    const now = Date.now();
    if (row && row.expires <= now)
      await db
        .prepare("DELETE FROM rooms WHERE code=? AND expires<=?")
        .bind(code, now)
        .run();
    check(
      row && row.expires > now,
      "Room missing or expired",
      entering ? 404 : 401,
    );
    const { game: r, members, results, chat = {} } = JSON.parse(row.body);
    check(r.deck, "This room has expired. Create a new room.", 401);
    const id = entering ? passenger.id : members[secret];
    check(id, "Session expired", 401);
    const before = r.version;
    r.takes = new Map(Object.keys(results).map((pid) => [pid, null]));
    // Only the active playback is read from BLOB storage. Unpublished grades stay server-side.
    tick(r, now, (pid, num) =>
      results[pid]?.round === num
        ? results[pid].grade
        : { value: 0, kind: "missing" },
    );
    const clearing = Object.keys(results).length && !r.takes.size;
    if (clearing) for (const pid in results) delete results[pid];
    let payload = { ok: true },
      upload = -1, chatChanged = false;
    switch (action) {
      case "join":
        apiRules(() => join(r, passenger));
        members[secret] = id;
        payload = { code, key, id };
        break;
      case "chat": {
        // Only authenticated room members can exchange ephemeral WebRTC descriptions, never audio.
        check(typeof data.generation === "string" && /^[a-f0-9]{16}$/.test(data.generation), "Invalid chat session");
        const present = Object.values(members);
        for (const pid of Object.keys(chat)) {
          if (!present.includes(pid) || chat[pid].seen < now-30000) { delete chat[pid]; chatChanged=true; }
        }
        if (data.off) {
          if (chat[id]?.generation === data.generation) { delete chat[id]; chatChanged=true; }
          break;
        }
        let entry = chat[id];
        if (!entry || entry.generation !== data.generation) {
          entry = chat[id] = {generation:data.generation,seen:now,descriptions:{}};
          chatChanged=true;
        }
        if (entry.seen < now-8000) { entry.seen=now; chatChanged=true; }
        if (data.description) {
          const { to, generation, type, sdp } = data.description;
          check(to !== id && present.includes(to) && chat[to]?.generation === generation && ["offer","answer"].includes(type) && typeof sdp === "string" && sdp.length <= 20000, "Invalid chat peer");
          entry.descriptions[to]={generation,type,sdp};
          entry.seen=now;chatChanged=true;
        }
        payload={peers:Object.entries(chat).filter(([pid])=>pid!==id).map(([pid,p])=>({
          id:pid,generation:p.generation,description:p.descriptions[id]?.generation===data.generation?p.descriptions[id]:null
        }))};
        break;
      }
      case "target":
        check(typeof data.target === "string", "Choose a player");
        apiRules(()=>chooseTarget(r,id,data.target,now));
        break;
      case "visibility":
        check(r.phase==="lobby"&&r.host===id&&typeof data.public==="boolean","Host can set visibility in lobby");
        r.public=data.public;r.version++;break;
      case "pack":
        check(r.phase==="lobby"&&r.host===id&&!r.players.some(p=>p.ready),"Choose packs before players ready up");
        check(typeof data.filter==="string","Choose a pack");
        r.deck=apiRules(()=>deal(data.filter,"",r.rounds));r.filter=data.filter;r.first="";r.version++;break;
      case "rate":
        check(r.phase==="final"&&["like","report"].includes(data.rating)&&r.deck.some(cid=>byId.get(cid).folder===data.pack),"Invalid pack rating");
        await db.prepare("INSERT INTO pack_feedback(room_code,match_id,voter,pack,rating,created) VALUES(?,?,?,?,?,?) ON CONFLICT(room_code,match_id,voter,pack) DO UPDATE SET rating=excluded.rating,created=excluded.created").bind(code,r.match,secret,data.pack,data.rating,now).run();
        break;
      case "state":
        payload = snapshot(r, id, now);
        break;
      case "ready":
        check(
          r.phase === "lobby" && typeof data.ready === "boolean",
          "Ready in lobby only",
        );
        r.players.find((p) => p.id === id).ready = data.ready;
        r.version++;
        break;
      case "start":
        apiRules(() => start(r, id, now));
        break;
      case "rematch":
        apiRules(() => rematch(r, id));
        r.players = r.players.filter((q) =>
          Object.values(members).includes(q.id),
        );
        break;
      case "leave":
        delete members[secret];
        delete chat[id]; chatChanged=true;
        if (!Object.keys(members).length) {
          const out = await db
            .prepare("DELETE FROM rooms WHERE code=? AND rev=?")
            .bind(code, row.rev)
            .run();
          if (!out.meta.changes) continue;
          return json(payload);
        }
        if (r.phase === "lobby")
          r.players = r.players.filter((q) => q.id !== id);
        if (r.host === id) r.host = Object.values(members)[0];
        r.version++;
        break;
      case "take": {
        const pcm = new Int16Array(raw);
        if (r.takes.has(id)) {
          check(results[id].hash === hash, "Attempt already locked");
          r.takes.set(id, pcm);
        }
        if (
          apiRules(() =>
            submit(
              r,
              id,
              Number(h.get("X-Match")),
              Number(h.get("X-Round")),
              pcm,
              now,
            ),
          )
        ) {
          upload = r.players.findIndex((p) => p.id === id);
          check(upload >= 0 && upload <= 4, "Unknown player");
          results[id] = {
            hash,
            round: r.round,
            grade: grade(current(r), pcm),
          };
        }
        break;
      }
      case "listen": {
        check(
          data.round === r.round &&
            data.match === r.match &&
            ["focus", "play"].includes(r.phase) &&
            data.id === r.order[r.i] &&
            r.takes.has(data.id),
          "Take unavailable",
        );
        const idx = r.players.findIndex((q) => q.id === data.id);
        check(idx >= 0 && idx <= 4, "Unknown player");
        const media = await db
          .prepare(
            "SELECT t" + idx + " AS clip FROM rooms WHERE code=? AND rev=?",
          )
          .bind(code, row.rev)
          .first();
        if (!media) continue;
        check(media.clip, "Take unavailable");
        const bytes = new Uint8Array(media.clip);
        payload = new Uint8Array(playbackCopy(new Int16Array(bytes.buffer),replayEffect(r,data.id)).buffer);
        break;
      }
      default:
        throw new Problem("Unknown command", 404);
    }
    if (chatChanged || r.version !== before || row.expires - now < TTL - 30000) {
      let extra = clearing ? ",t0=NULL,t1=NULL,t2=NULL,t3=NULL,t4=NULL" : "";
      if (upload >= 0) extra += ",t" + upload + "=?";
      const vals = [now + TTL, encode(r, members, results, chat)];
      if (upload >= 0) vals.push(raw);
      const out = await db
        .prepare(
          "UPDATE rooms SET rev=rev+1, expires=?, body=?" +
            extra +
            " WHERE code=? AND rev=?",
        )
        .bind(...vals, code, row.rev)
        .run();
      if (!out.meta.changes) continue;
    }
    if (payload instanceof Uint8Array)
      return new Response(payload, {
        headers: { ...headers, "Content-Type": "application/octet-stream" },
      });
    return json(payload);
  }
  throw new Problem("Room busy. Try again.", 503);
}
const pagesOrigin = "https://aghaali97.github.io";
const corsHeaders = {
  "Access-Control-Allow-Origin": pagesOrigin,
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, X-Room, X-Seat, X-Match, X-Round",
  "Access-Control-Max-Age": "600",
  "Vary": "Origin",
};
async function handle(req, env) {
    try {
      const url = new URL(req.url),
        path = url.pathname;
      if (path.startsWith("/room-api/")) {
        const action = path.slice(10);
        if (action === "public" && req.method === "GET") {
          check(env.DB,"Rooms offline",503);
          const out=await env.DB.prepare("SELECT code,body FROM rooms WHERE expires>? AND json_extract(body,'$.game.public')=1 AND json_extract(body,'$.game.phase')='lobby' AND json_array_length(body,'$.game.players')<5 ORDER BY expires DESC LIMIT 15").bind(Date.now()).all();
          return json((out.results||[]).map(({code,body})=>{const g=JSON.parse(body).game;return {code,count:g.players.length,rounds:g.rounds};}));
        }
        if (action === "time" && req.method === "GET") {
          check(env.DB, "Rooms offline", 503);
          return json({ now: Date.now() });
        }
        check(req.method === "POST", "POST required", 405);
        check(
          req.headers.get("Origin") === pagesOrigin || !["cross-site", "same-site"].includes(
            req.headers.get("Sec-Fetch-Site"),
          ),
          "Use the game page.",
          403,
        );
        return await command(req, env.DB, action);
      }
      const file = path === "/" ? "/index.html" : path;
      if (Object.hasOwn(audioFiles, file)) {
        const audio = audioFiles[file];
        return new Response(
          req.method === "HEAD"
            ? null
            : Uint8Array.from(atob(audio), (c) => c.charCodeAt(0)),
          {
            headers: {
              ...headers,
              "Content-Type": "audio/mpeg",
              "Cache-Control": "public, max-age=604800, immutable",
            },
          },
        );
      }
      if (!Object.hasOwn(assets, file))
        return json({ error: "Page missing" }, 404);
      const type = file.endsWith("html")
        ? "text/html"
        : file.endsWith("css")
          ? "text/css"
          : file.endsWith(".svg") ? "image/svg+xml" : file.endsWith(".txt") ? "text/plain" : "text/javascript";
      return new Response(req.method === "HEAD" ? null : assets[file], {
        headers: { ...headers, "Content-Type": type + "; charset=utf-8" },
      });
    } catch (e) {
      if (e instanceof Problem) return json({ error: e.message }, e.status);
      console.error(
        "Room service error",
        e.name,
        String(e.message).slice(0, 160),
      );
      return json({ error: "Room service unavailable. Please retry." }, 503);
    }
}
export default {
  async fetch(req, env) {
    const isApi = new URL(req.url).pathname.startsWith("/room-api/");
    const pages = isApi && req.headers.get("Origin") === pagesOrigin;
    if (isApi && req.method === "OPTIONS") {
      return pages ? new Response(null,{status:204,headers:{...headers,...corsHeaders}}) : json({error:"Origin not allowed"},403);
    }
    const response = await handle(req,env);
    if (pages) {
      const h=new Headers(response.headers);
      for(const [k,v] of Object.entries(corsHeaders))h.set(k,v);
      return new Response(response.body,{status:response.status,headers:h});
    }
    return response;
  }
};
