import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
const html = await readFile(new URL("../game/index.html", import.meta.url),"utf8");
const client = await readFile(new URL("../game/app.mjs", import.meta.url),"utf8");
test("room controls require a microphone; no pad or settings dialog",()=>{
  assert.doesNotMatch(html,/id="(?:pad|usepad|settings|settings-dialog)"/);
  assert.doesNotMatch(client,/connectPad|padVolume|usePad|choose Use pad/);
  assert.match(client,/navigator\.mediaDevices\.getUserMedia\(/);
  assert.match(client,/await mic\(\)/);
  assert.match(client,/\$\("leave"\)\.onclick/);
});
test("exit is a labelled icon and phase guidance is a live announcement",()=>{
  assert.match(html,/<button id="leave"[^>]+aria-label="Quit game"[^>]*><svg[^>]*>/);
  assert.match(html,/<p id="hint"[^>]+aria-live="polite"/);
  assert.match(client,/setHint\(hint\)/);
  assert.match(client,/Imitate the sound now!/);
  assert.match(client,/setHint\("Enable your mic to imitate the sound\."\)/);
  assert.doesNotMatch(client,/Enable your mic to imitate the sounds/);
});
