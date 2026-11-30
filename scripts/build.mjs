// Embeds src/resolve.js into plugin.json as the resolver's `node -e` script.
// Run: node scripts/build.mjs   (tests fail when plugin.json is out of date)
import { readFileSync, writeFileSync } from "node:fs";

const root = new URL("..", import.meta.url);
export function build() {
  const manifest = JSON.parse(readFileSync(new URL("plugin.json", root), "utf8"));
  const script = readFileSync(new URL("src/resolve.js", root), "utf8");
  if (script.includes("${")) throw new Error("src/resolve.js must not contain a dollar-brace sequence");
  manifest.contributes.languageServers[0].resolve = { command: "node", args: ["-e", script] };
  return JSON.stringify(manifest, null, 2) + "\n";
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop())) {
  writeFileSync(new URL("plugin.json", root), build());
}
