// Embeds src/launch.sh and src/resolve.js into plugin.json as the resolver:
// sh -c <launch.sh> tabhan-php <resolve.js>, which finds node and runs node -e.
// Run: node scripts/build.mjs   (tests fail when plugin.json is out of date)
import { readFileSync, writeFileSync } from "node:fs";

const root = new URL("..", import.meta.url);
export function build() {
  const manifest = JSON.parse(readFileSync(new URL("plugin.json", root), "utf8"));
  const script = readFileSync(new URL("src/resolve.js", root), "utf8");
  const launcher = readFileSync(new URL("src/launch.sh", root), "utf8");
  for (const [name, text] of [["resolve.js", script], ["launch.sh", launcher]]) {
    if (text.includes("${")) throw new Error("src/" + name + " must not contain a dollar-brace sequence");
  }
  manifest.contributes.languageServers[0].resolve = { command: "sh", args: ["-c", launcher, "tabhan-php", script] };
  return JSON.stringify(manifest, null, 2) + "\n";
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop())) {
  writeFileSync(new URL("plugin.json", root), build());
}
