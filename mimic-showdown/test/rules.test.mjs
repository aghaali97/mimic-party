import { sample } from "./fixtures.mjs";
const short = "anime-04-shock";
const prompt = (i) =>
  sample([short, "mouse-02-surprise", "gaming-03-panic"][i]);
import test from "node:test";
import assert from "node:assert/strict";
import {
  current,
  clips,
  poolFor,
  deal,
  byId,
  player,
  makeRoom,
  start,
  join,
  tick,
  submit,
  rematch,
  clock,
  winners,
  grade,
  snapshot,
  total,
} from "../game/rules.mjs";
function setup(n = 2, length = 3) {
  const r = makeRoom(player("0", "Host"), length, n === 1, "all", short);
  for (let i = 1; i < n; i++) join(r, player(String(i), "Guest " + i));
  r.players.forEach((p) => (p.ready = true));
  start(r, "0", 1000);
  return r;
}
test("readiness, host and player limit", () => {
  const r = makeRoom(player("0", "First"), 3);
  assert.throws(() => start(r, "0", 1000));
  assert.throws(() => join(r, player("3", "FIRST")));
  for (let i = 1; i < 5; i++) join(r, player(String(i), "Player " + i));
  assert.throws(() => join(r, player("7", "Overflow")));
  assert.throws(() => start(r, "0", 0));
  r.players.forEach((p) => (p.ready = true));
  assert.throws(() => start(r, "1", 0));
  start(r, "0", 0);
  assert.throws(() => start(r, "0", 0));
  assert.throws(() => join(r, player("8", "Late")));
});
test("one shared recording window, then ordered playback. No early score", () => {
  const r = setup();
  tick(r, 5900);
  assert.equal(r.phase, "count");
  assert.equal(clock(r, 5900).seconds, 3);
  tick(r, 8900);
  assert.equal(r.phase, "take");
  tick(r, 11700);
  assert.equal(r.phase, "seal");
  for (const id of r.order) submit(r, id, 1, 1, prompt(0), 11710);
  tick(r, 16200);
  assert.equal(r.phase, "play");
  assert.equal(total(r.players[0]), 0);
  assert.ok(!("takes" in snapshot(r, "1", 16200)));
  tick(r, 19000);
  assert.equal(r.phase, "reveal");
  assert.equal(total(r.players[0]), 100);
  tick(r, 19000);
  assert.equal(total(r.players[0]), 100);
  assert.equal(total(r.players[1]), 0);
  while(r.phase !== "reveal" || r.i!==1) tick(r,r.end);
  assert.equal(total(r.players[1]), 100);
  tick(r,r.end);
  assert.equal(r.takes.size, 0);
  assert.equal(r.phase, "recap");
  tick(r,r.end);
  assert.equal(r.phase, "wheel");
  assert.equal(Object.keys(r.spins).length, 2);
  tick(r,r.end);
  assert.deepEqual(r.order, ["1", "0"]);
});
test("validation and idempotent retry", () => {
  const r = setup();
  tick(r, 8900);
  assert.throws(() => submit(r, "0", 1, 1, prompt(0), 9000));
  tick(r, 11700);
  for (const args of [
    ["2", 1, 1, prompt(0), 12000],
    ["0", 3, 1, prompt(0), 12000],
    ["0", 1, 2, prompt(0), 12000],
    ["0", 1, 1, new Int16Array(20), 12000],
    ["0", 1, 1, prompt(0), 15200],
  ]) {
    assert.throws(() => submit(r, ...args));
  }
  assert.equal(submit(r, "0", 1, 1, prompt(0), 12000), true);
  assert.equal(submit(r, "0", 1, 1, prompt(0), 12001), false);
  assert.throws(() => submit(r, "0", 1, 1, prompt(2), 12001));
});
test("all references self-match, quiet and missing differ", () => {
  assert.equal(clips.length, 53);
  for (const c of clips) {
    assert.equal(grade(c, sample(c.id)).value, 100, c.id);
    assert.equal(grade(c, new Int16Array(c.ms * 16)).kind, "quiet");
    assert.equal(grade(c, undefined).kind, "missing");
    assert.equal(deal(c.folder + "/" + c.category, c.id, 7)[0], c.id);
  }
  assert.ok(grade(byId.get(short), prompt(2)).value < 90);
});
test("A category exhausts its clips before repeating and validates the opener", () => {
  const deck = deal("extra-pack/cute-mouse", "mouse-02-surprise", 7);
  assert.equal(new Set(deck.slice(0, 3)).size, 3);
  assert(deck.every((x, i) => x !== deck[i - 1] && x.startsWith("mouse-")));
  assert.throws(() => deal("extra-pack/anime", short, 1));
});
test("all-zero and tied finishes, late wakes and fresh rematch", () => {
  const r = setup(5, 7);
  tick(r, 9999999);
  assert.equal(r.phase, "final");
  assert.deepEqual(winners(r.players), []);
  assert.ok(r.players.every((p) => p.scores.length === 7));
  assert.throws(() => rematch(r, "1"));
  rematch(r, "0");
  assert.equal(r.match, 2);
  assert.ok(r.players.every((p) => p.scores.length === 0 && !p.ready));
  const t = setup(2, 1);
  tick(t, 11700);
  t.order.forEach((id) => submit(t, id, 1, 1, prompt(0), 11702));
  tick(t, 99999);
  assert.deepEqual(winners(t.players), ["0", "1"]);
});
test("solo reveal and cleanup", () => {
  const r = setup(1, 1);
  tick(r, 11700);
  submit(r, "0", 1, 1, prompt(0), 13000);
  while(r.phase!=="final")tick(r,r.end);
  assert.equal(r.phase, "final");
  assert.equal(r.takes.size, 0);
  assert.deepEqual(winners(r.players), ["0"]);
});

import { partsFor } from "../game/rules.mjs";
test("displayed parts always sum to the single rounded award", () => {
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++) {
      const result = grade(
        byId.get([short, "mouse-02-surprise", "gaming-03-panic"][i]),
        prompt(j),
      );
      assert.equal(
        partsFor(result).reduce((a, b) => a + b),
        result.value,
      );
    }
});

import { playbackCopy, award } from "../game/rules.mjs";
test("wheel assignments stay fixed, apply once, and skip the final round", () => {
  const r = setup(5, 3);
  while (r.phase !== "wheel") tick(r, r.end);
  const fx = JSON.stringify(r.spins);
  tick(r, r.end - 1);
  assert.equal(JSON.stringify(r.spins), fx);
  tick(r, r.end);
  assert.equal(r.round, 2);
  assert.equal(JSON.stringify(r.spins), fx);
  r.fx["0"] = 0;
  while (r.phase !== "seal") tick(r, r.end);
  submit(r, "0", 1, 2, sample(current(r).id), r.at);
  while (r.phase !== "recap") tick(r, r.end);
  assert.equal(total(r.players[0]), 101);
  tick(r, 999999);
  assert.equal(r.phase, "final");
  rematch(r, "0");
  assert.deepEqual(r.fx, {});
});
test("local pitch comparison, different wheel outcomes, no quiet bonus and clean scoring", () => {
  const src = prompt(2),
    copy = src.slice(),
    s = grade(byId.get("gaming-03-panic"), src);
  assert.equal(s.pitch, 1);
  assert.equal(award(s, 1).points, 150);
  assert.equal(
    award(grade(byId.get("gaming-03-panic"), undefined), 0).points,
    0,
  );
  for (const effect of [2, 3]) {
    assert.notDeepEqual(playbackCopy(src, effect), src);
    assert.equal(award(s, effect).points, 100);
  }
  assert.deepEqual(copy, src);
});

import { chatOpen, chooseTarget, replayEffect, duration, roundWinners } from "../game/rules.mjs";
test("voice chat gates around exact playback deadlines and recording",()=>{
  const r=setup(2,1);
  assert.equal(chatOpen(r,r.at),true);
  for(const expected of ["listen","count","take","seal","focus","play"]){
    tick(r,r.end);assert.equal(r.phase,expected);assert.equal(chatOpen(r,r.at),false);
  }
  assert.equal(chatOpen(r,r.end-1),false);
  assert.equal(chatOpen(r,r.end),true);
  tick(r,r.end);assert.equal(r.phase,"reveal");
  assert.equal(r.end-r.at,duration.reveal);assert.equal(chatOpen(r,r.at),true);
  assert.equal(chatOpen(r,r.end),false);
  tick(r,r.end);assert.equal(chatOpen(r,r.at),false);
});
test("secret sabotage applies to chosen peer, never changes score, revealed only at replay",()=>{
  const r=setup(3,3);
  while(r.phase!=="wheel")tick(r,r.end);
  r.spins={"0":2,"1":1,"2":3};
  assert.throws(()=>chooseTarget(r,"0","1",r.at+2000));
  chooseTarget(r,"0","1",r.at+3000);
  assert.throws(()=>chooseTarget(r,"0","2",r.at+3100));
  assert.throws(()=>chooseTarget(r,"2","1",r.at+3100));
  chooseTarget(r,"2","0",r.at+3200);
  const own=snapshot(r,"0",r.at),peer=snapshot(r,"1",r.at);
  assert.equal(own.target,"1");assert.equal(peer.target,undefined);
  assert.deepEqual(Object.keys(peer.spins),["1"]);
  tick(r,r.end);
  assert.deepEqual(r.fx,{"1":1});
  assert.equal(replayEffect(r,"1"),2);
  assert.deepEqual(snapshot(r,"1",r.at).sabotage,{});
  while(r.phase!=="seal")tick(r,r.end);
  for(const id of r.order)submit(r,id,1,2,sample(current(r).id),r.at);
  tick(r,r.end);assert.deepEqual(snapshot(r,"1",r.at).sabotage,{});
  tick(r,r.end);assert.deepEqual(snapshot(r,"1",r.at).sabotage,{"1":{by:"0",effect:2}});
  tick(r,r.end);assert.equal(r.players[1].scores[1].value,100);assert.equal(r.players[1].scores[1].points,150);
  while(r.phase!=="recap")tick(r,r.end);
  assert.deepEqual(roundWinners(r),["1"]);
});

import { pitchCurve,pitchSimilarity } from "../game/pitch.mjs";
import { scoreTier } from "../game/effects.mjs";
test("pitch curve penalizes wrong pitch despite matching volume and rhythm",()=>{
 const wave=f=>Int16Array.from({length:32000},(_,i)=>Math.round(13000*Math.sin(2*Math.PI*f*i/16000)));
 const a=wave(200),b=wave(340),ref={ms:2000,rms:[],pitch:pitchCurve(a)};
 ref.rms=Array.from({length:100},(_,i)=>Math.sqrt(a.slice(i*320,i*320+320).reduce((s,v)=>s+(v/32768)**2,0)/320));
 assert.equal(grade(ref,a).value,100);assert(grade(ref,b).value<93);assert(pitchSimilarity(pitchCurve(a),pitchCurve(b))<.6);
});
test("score-tier boundaries and all wheel rewards",()=>{
 assert.deepEqual([0,37,38,83,84,101,150].map(x=>scoreTier(x)),["low","low","mid","mid","high","high","high"]);
 const s={kind:"valid",value:100};assert.deepEqual([0,1,2,3,4,5,6].map(f=>award(s,f).points),[101,150,100,100,105,110,120]);
 const r=setup(2,7);while(r.phase!=="recap")tick(r,r.end);tick(r,r.end);assert.equal(r.phase,"cue");assert.equal(r.round,2);
});

test("All new packs are selectable and exhaust their own clips",()=>{for(const [folder,count] of [["telugu-mass",5],["anime-domains",5],["meme-voices",3]]){const pool=poolFor(folder);assert.equal(pool.length,count);const deck=deal(folder,pool[0].id,7);assert.equal(deck[0],pool[0].id);assert.equal(new Set(deck.slice(0,count)).size,count);assert(deck.every(id=>pool.some(c=>c.id===id)));}});
