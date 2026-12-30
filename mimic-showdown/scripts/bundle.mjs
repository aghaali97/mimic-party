import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { clips } from "../game/catalog.mjs";
const url = (path) => new URL("../" + path, import.meta.url);
const read = (path) => readFileSync(url(path), "utf8");
const files = Object.fromEntries(
  [
    "index.html",
    "app.mjs",
    "rules.mjs",
    "catalog.mjs",
    "capture.mjs", "capture-timing.mjs", "chat.mjs", "pitch.mjs", "effects.mjs",
    "style.css",
    "lounge.mjs", "wheel.mjs", "lounge3d.mjs", "performance.mjs", "lounge-bg.svg", "lounge-mobile.svg",
    "vendor/three.module.min.js", "vendor/three.core.min.js", "vendor/RoundedBoxGeometry.js", "vendor/THREE-LICENSE.txt",
  ].map((name) => ["/" + name, read("game/" + name)]),
);
const media = Object.fromEntries(
  clips.map((c) => {
    const file = "voices/" + c.folder + "/" + c.id + ".mp3",
      bytes = readFileSync(url(file));
    if (createHash("sha256").update(bytes).digest("hex") !== c.sha)
      throw Error(file);
    return ["/" + file, bytes.toString("base64")];
  }),
);
const rules = files["/rules.mjs"]
  .replace('import {pitchCurve,pitchSimilarity} from "./pitch.mjs";',files["/pitch.mjs"])
  .replace('import { clips } from "./catalog.mjs";', files["/catalog.mjs"])
  .replace("export { clips };", "");
writeFileSync(
  url("dist/server/index.js"),
  rules +
    "\nconst assets=" +
    JSON.stringify(files) +
    ";\nconst audioFiles=" +
    JSON.stringify(media) +
    ";\n" +
    read("worker/index.js"),
);
