// Pure helpers of the Open File command (no Mayoi API here, so
// that node --test can load them).

// A POSIX sh script that prints the folder's files, one relative path a line:
// what Git lists (tracked and untracked, not ignored), else a find of the
// folder, then every file of the vendor directory given as $1 (following
// links, as path repositories are). After a DELETED line come tracked files
// missing on disk.
export const DELETED = "--tabhan-deleted--";
export const LIST_SCRIPT = [
  "v=$1",
  "{",
  "  git -c core.quotepath=false ls-files -co --exclude-standard 2>/dev/null ||",
  "    find . \\( -name .git -o -name node_modules -o -path ./var -o -path ./public/media -o -path ./public/bundles \\) -prune -o -type f -print | sed 's#^\\./##'",
  "  if [ -d \"$v\" ]; then",
  "    find -L \"$v\" \\( -name .git -o -name node_modules \\) -prune -o -type f -print 2>/dev/null",
  "  fi",
  "} | awk '!seen[$0]++'",
  "echo " + DELETED,
  "git -c core.quotepath=false ls-files -d 2>/dev/null",
  "exit 0",
].join("\n");

// Vendor directory as composer.json says, relative to the folder.
export function vendorDir(composerJson) {
  try {
    const dir = (JSON.parse(composerJson).config || {})["vendor-dir"];
    // Only a folder inside the project: its paths must be relative to it.
    if (typeof dir === "string" && dir && !/^(\/|\.\.(\/|$)|~|\{)/.test(dir)) return dir.replace(/^\.\//, "").replace(/\/+$/, "");
  } catch (e) { /* none or broken */ }
  return "vendor";
}

// Paths of the listing, without those matching an exclude glob.
export function parseList(stdout) {
  const [files, deleted = ""] = stdout.split(DELETED + "\n");
  const gone = new Set(deleted.split("\n"));
  return files.split("\n").filter((l) => l && !l.endsWith("/") && !gone.has(l) && !/^"/.test(l));
}

// paths without those matching an exclude glob.
export function exclude(paths, excludes) {
  const res = (Array.isArray(excludes) ? excludes : []).filter((g) => typeof g === "string" && g).map(globRe);
  return res.length ? paths.filter((p) => !res.some((r) => r.test(p))) : paths;
}

// A glob relative to the folder (* within a name, ** across folders; a folder
// matches what is inside it) as a RegExp.
export function globRe(g) {
  const src = g.replace(/^\.?\//, "").replace(/\/+$/, "").replace(/[.+^$()|[\]{}\\]/g, "\\$&")
    .replace(/\*\*\//g, "\u0001").replace(/\*\*/g, "\u0000").replace(/\*/g, "[^/]*").replace(/\?/g, "[^/]")
    .replace(/\u0001/g, "(?:.*/)?").replace(/\u0000/g, ".*");
  return new RegExp("^" + src + "(/.*)?$");
}

// Pick items for files, the recent ones first (recent: relative paths, newest
// first). The label is the whole relative path: Mayoi's matcher scores it as
// Quick Open does, the file name first, so "Order.php" puts that file on top
// and "Entity/Order" matches folders too.
export function fileItems(paths, recent) {
  const all = new Set(paths);
  const first = (recent || []).filter((p) => all.has(p));
  const seen = new Set(first);
  return first.concat(paths.filter((p) => !seen.has(p))).map((p) => ({ label: p }));
}

// The recent list with path in front, at most max long.
export function remember(recent, path, max = 50) {
  return [path].concat((recent || []).filter((p) => p !== path)).slice(0, max);
}
