import { execFileSync } from "node:child_process";
import { byId } from "../game/rules.mjs";
const cache = new Map();
export function sample(id) {
  if (!cache.has(id)) {
    const c = byId.get(id);
    const b = execFileSync("ffmpeg", [
      "-loglevel",
      "error",
      "-xerror",
      "-i",
      "voices/" + c.folder + "/" + c.id + ".mp3",
      "-ac",
      "1",
      "-ar",
      "16000",
      "-f",
      "s16le",
      "-",
    ]);
    const pcm = new Int16Array(c.ms * 16);
    new Uint8Array(pcm.buffer).set(b);
    cache.set(id, pcm);
  }
  return cache.get(id);
}
