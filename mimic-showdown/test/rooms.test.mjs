import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { sample } from "./fixtures.mjs";
import worker from "../dist/server/index.js";
function database() {
  const db = new DatabaseSync(":memory:");
  db.exec(
    readFileSync(new URL("../drizzle/0000_rooms.sql", import.meta.url), "utf8"),
  );
  db.exec(readFileSync(new URL("../drizzle/0001_pack_feedback.sql", import.meta.url),"utf8"));
  return {
    db,
    DB: {
      prepare(sql) {
        const p = db.prepare(sql);
        return {
          bind(...args) {
            args = args.map((v) =>
              v instanceof ArrayBuffer ? new Uint8Array(v) : v,
            );
            return {
              async first() {
                return p.get(...args);
              },
              async all(){return {results:p.all(...args)};},
              async run() {
                return { meta: p.run(...args) };
              },
            };
          },
        };
      },
    },
  };
}
test("Five seats, one-shot concurrency, private replay, finals and cleanup", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1780000000000 });
  const env = database();
  async function call(path, s, body = {}, status = 200) {
    const res = await worker.fetch(
      new Request("https://game.invalid/room-api/" + path, {
        method: "POST",
        headers: {
          "X-Seat": s?.key || "",
          "X-Room": s?.code || "",
          "X-Round": "1",
          "X-Match": "1",
        },
        body: body instanceof ArrayBuffer ? body : JSON.stringify(body),
      }),
      env,
    );
    const data = res.headers.get("Content-Type").includes("octet-stream")
      ? new Int16Array(await res.arrayBuffer())
      : await res.json();
    assert.equal(res.status, status, path + " " + (data.error || ""));
    return data;
  }
  const h = await call("create", null, {
      name: "H",
      rounds: 1,
      filter: "extra-pack/telugu",
      first: "telugu-06-no-fear",
    }),
    code = h.code;
  const users = [
    h,
    ...(await Promise.all(
      [1, 2, 3, 4].map((x) => call("join", null, { name: "B" + x, code })),
    )),
  ];
  await call("join", null, { name: "six", code }, 400);
  await call("visibility",users[1],{public:true},400);
  await call("visibility",h,{public:true});
  assert.equal((await call("state",h)).public,true);
  await call("pack",h,{filter:"elevenlabs-pack/anime"});
  await call("pack",h,{filter:"extra-pack/telugu"});
  // Re-select exact opener for deterministic fixture below.
  const entry=env.db.prepare("SELECT body FROM rooms WHERE code=?").get(code);const body=JSON.parse(entry.body);body.game.deck=["telugu-06-no-fear"];env.db.prepare("UPDATE rooms SET body=? WHERE code=?").run(JSON.stringify(body),code);
  const listing=await worker.fetch(new Request("https://game.invalid/room-api/public"),env);
  assert.deepEqual(await listing.json(),[]); // Full room is not discoverable.
  await call("visibility",h,{public:false});
  await call("state", { ...h, key: "a".repeat(48) }, {}, 401);
  const ga="0123456789abcdef",gb="fedcba9876543210";
  await call("chat",h,{generation:ga});
  await call("chat",users[1],{generation:gb});
  const offer={to:users[1].id,generation:gb,type:"offer",sdp:"v=0\r\n"};
  await call("chat",h,{generation:ga,description:offer});
  const guestChat=await call("chat",users[1],{generation:gb});
  assert.equal(guestChat.peers.find(x=>x.id===h.id).description.sdp,offer.sdp);
  const other=await call("chat",users[2],{generation:ga});
  assert.equal(other.peers.find(x=>x.id===h.id).description,null);
  assert.equal((await call("state",users[1])).chat,undefined);
  await call("chat",users[1],{generation:gb,off:true});
  assert(!((await call("chat",h,{generation:ga})).peers.some(x=>x.id===users[1].id)));
  await Promise.all(users.map((s) => call("ready", s, { ready: true })));
  await call("start", users[1], {}, 400);
  await call("start", h);
  const pcm = sample("telugu-06-no-fear");
  const states = await Promise.all(users.map((s) => call("state", s)));
  for (const v of states) {
    assert.deepEqual(v.deck, ["telugu-06-no-fear"]);
    assert.equal(v.end, states[0].end);
  }
  await call("take", h, pcm.buffer, 400);
  t.mock.timers.tick(11000);
  const seal = await call("state", h);
  assert.equal(seal.phase, "seal");
  assert.equal(seal.end - seal.at, 7500);
  // Four seconds of upload latency exceed the first release's cutoff.
  t.mock.timers.tick(4000);
  await Promise.all(users.map((s) => call("take", s, pcm.buffer)));
  const v = await call("state", h);
  assert.equal(v.received.length, 5);
  assert(!v.players.some((p) => p.scores.length));
  assert(!v.results && !v.members && !v.takes);
  await call("take", h, pcm.buffer);
  await call("take", h, new Int16Array(pcm.length).buffer, 400);
  const listen = { id: h.id, match: 1, round: 1 };
  await call("listen", h, listen, 400);
  assert.equal(v.end - v.now, 350);
  t.mock.timers.tick(450);
  assert.deepEqual(await call("listen", users[2], listen), pcm);
  await call("listen", h, { ...listen, id: users[1].id }, 400);
  t.mock.timers.tick(45000);
  const final = await call("state", h);
  assert.equal(final.phase, "final");
  assert(final.players.every((p) => p.scores[0].points === 100));
  assert.equal(env.db.prepare("SELECT t0 FROM rooms").get().t0, null);
  await call("rate",h,{pack:"extra-pack",rating:"like"});
  await call("rate",h,{pack:"extra-pack",rating:"report"});
  assert.equal(env.db.prepare("SELECT rating FROM pack_feedback").get().rating,"report");
  await call("rate",h,{pack:"elevenlabs-pack",rating:"like"},400);
  await call("leave", h);
  const next = users.find((p) => p.id === v.players[1].id);
  assert.equal((await call("state", next)).host, next.id);
  await call("rematch", next);
  await Promise.all(users.slice(1).map((s) => call("leave", s)));
  assert.equal(env.db.prepare("SELECT count(*) AS n FROM rooms").get().n, 0);
  const idle = await call("create", null, { name: "Idle", rounds: 3 });
  t.mock.timers.tick(900001);
  await call("state", idle, {}, 401);
});
test("Each published MP3 matches the catalog and both source manifests", async () => {
  const { clips } = await import("../game/catalog.mjs");
  const { createHash } = await import("node:crypto");
  const unique = new Set();
  for (const c of clips) {
    const ref = JSON.parse(
      readFileSync("voices/" + c.folder + "/manifest.json"),
    ).clips.find((x) => x.id === c.id);
    const res = await worker.fetch(
      new Request("https://game.invalid/voices/" + c.folder + "/" + ref.file),
      {},
    );
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("Content-Type"), "audio/mpeg");
    const content = await res.arrayBuffer();
    assert.equal(content.byteLength, ref.bytes);
    const digest = createHash("sha256")
      .update(new Uint8Array(content))
      .digest("hex");
    assert.equal(digest, ref.sha256);
    unique.add(digest);
  }
  assert.equal(unique.size, 40);
});
test("GitHub Pages may use the existing live room service; other origins may not",async()=>{
 const env=database(),site="https://game.invalid/room-api/",origin="https://aghaali97.github.io";
 const pre=await worker.fetch(new Request(site+"create",{method:"OPTIONS",headers:{Origin:origin,"Access-Control-Request-Method":"POST","Access-Control-Request-Headers":"content-type,x-room,x-seat"}}),env);
 assert.equal(pre.status,204);assert.equal(pre.headers.get("Access-Control-Allow-Origin"),origin);assert.match(pre.headers.get("Access-Control-Allow-Headers"),/X-Seat/);
 const denied=await worker.fetch(new Request(site+"create",{method:"OPTIONS",headers:{Origin:"https://other.invalid"}}),env);assert.equal(denied.status,403);assert(!denied.headers.has("Access-Control-Allow-Origin"));
 const create=await worker.fetch(new Request(site+"create",{method:"POST",headers:{Origin:origin,"Sec-Fetch-Site":"cross-site","Content-Type":"application/json"},body:JSON.stringify({name:"Pages",rounds:1,filter:"all"})}),env);
 assert.equal(create.status,200);assert.equal(create.headers.get("Access-Control-Allow-Origin"),origin);const player=await create.json();
 const state=await worker.fetch(new Request(site+"state",{method:"POST",headers:{Origin:origin,"Sec-Fetch-Site":"cross-site","X-Room":player.code,"X-Seat":player.key},body:"{}"}),env);assert.equal(state.status,200);assert.equal((await state.json()).players[0].name,"Pages");
 const other=await worker.fetch(new Request(site+"state",{method:"POST",headers:{Origin:"https://other.invalid","Sec-Fetch-Site":"cross-site","X-Room":player.code,"X-Seat":player.key},body:"{}"}),env);assert.equal(other.status,403);assert(!other.headers.has("Access-Control-Allow-Origin"));
});
