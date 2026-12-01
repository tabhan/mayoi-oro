// Pure helpers of the Open File command (no Mayoi API here, so
// that node --test can load them).
//
// The plugin's JavaScript is interpreted and stopped when it runs long, and a folder has
// 100,000 files and more with its vendor directory. So the folder's machine does the work on the
// list (sort, excludes, deleted files) and prints it as the pick items themselves: the plugin
// only parses that JSON, and never loops over the files.

// A POSIX sh script that prints the folder's files as JSON:
//   {"version": "...", "project": [{"label": "src/A.php"}, ..., null], "vendor": [..., null]}
// $1 is the vendor directory, $2 the lists wanted ("project", "vendor" or "project vendor") and
// $3 an extended regular expression of the paths to leave out (excludeEre), or nothing.
// - project: what Git lists (tracked and untracked, not ignored) without the tracked files
//   missing on disk; a find of the folder where Git has none. Never the vendor directory's files.
// - vendor: every file of the vendor directory (following links, as path repositories are).
// - version: changes when Composer installs or updates (composer.lock, vendor/composer/installed.json).
// Both lists are sorted bytewise and end with null (no JSON list ends with a comma).
export const LIST_SCRIPT = [
  "v=$1",
  "parts=$2",
  "x=$3",
  "LC_ALL=C",
  "export LC_ALL",
  "ver() { stat -c '%Y.%s' \"$1\" 2>/dev/null || stat -f '%m.%z' \"$1\" 2>/dev/null || echo 0; }",
  "items() {",
  "  if [ -n \"$x\" ]; then grep -Ev -e \"$x\"; else cat; fi |",
  "    grep -v '[[:cntrl:]]' | sort -u |",
  "    sed -e 's/\\\\/\\\\\\\\/g' -e 's/\"/\\\\\"/g' -e 's/.*/{\"label\":\"&\"},/'",
  "}",
  "project() {",
  "  d=",
  "  if [ -d \"$v\" ]; then d=$v/; fi",
  "  if git rev-parse --is-inside-work-tree >/dev/null 2>&1; then",
  "    {",
  "      git -c core.quotepath=false ls-files -d 2>/dev/null | sed 's/^/D/'",
  "      git -c core.quotepath=false ls-files -co --exclude-standard 2>/dev/null | sed 's/^/F/'",
  "    } | awk -v d=\"$d\" '",
  "      /^D/ { gone[substr($0, 2)] = 1; next }",
  "      {",
  "        p = substr($0, 2)",
  "        if (p in gone || p ~ /\\/$/ || substr(p, 1, 1) == \"\\\"\") next",
  "        if (d != \"\" && index(p, d) == 1) next",
  "        print p",
  "      }'",
  "  else",
  "    find . \\( -name .git -o -name node_modules -o -path ./var -o -path ./public/media -o -path ./public/bundles -o -path \"./$v\" \\) -prune -o -type f -print | sed 's#^\\./##'",
  "  fi",
  "}",
  "vendor() {",
  "  if [ -d \"$v\" ]; then",
  "    find -L \"$v\" \\( -name .git -o -name node_modules \\) -prune -o -type f -print 2>/dev/null",
  "  fi",
  "}",
  "printf '{\"version\":\"%s %s\"' \"$(ver composer.lock)\" \"$(ver \"$v/composer/installed.json\")\"",
  "case \" $parts \" in *\" project \"*) printf ',\"project\":['; project | items; printf 'null]' ;; esac",
  "case \" $parts \" in *\" vendor \"*) printf ',\"vendor\":['; vendor | items; printf 'null]' ;; esac",
  "printf '}\\n'",
  "exit 0",
].join("\n");

// The same listing for a machine without sh (Windows): node -e LIST_NODE <the same three arguments>.
// It prints the same JSON; the paths are sorted bytewise as LC_ALL=C sort does.
export const LIST_NODE = [
  "const fs = require('fs'), cp = require('child_process');",
  "const [v, parts, x] = process.argv.slice(1);",
  "const re = x ? new RegExp(x) : null;",
  "const ver = (f) => { try { const s = fs.statSync(f); return Math.floor(s.mtimeMs / 1000) + '.' + s.size; } catch (e) { return '0'; } };",
  "const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch (e) { return false; } };",
  "const git = (a) => { try { return cp.execFileSync('git', ['-c', 'core.quotepath=false'].concat(a), { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 30 }); } catch (e) { return null; } };",
  "const lines = (s) => (s || '').split('\\n').filter(Boolean);",
  "// Files below dir (paths from rel); follow: links to folders are entered, a folder once per chain.",
  "function walk(dir, rel, skip, follow, out, chain) {",
  "  let real = null;",
  "  if (follow) { try { real = fs.realpathSync(dir); } catch (e) { return; } if (chain.has(real)) return; chain.add(real); }",
  "  let list = [];",
  "  try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { /* unreadable */ }",
  "  for (const e of list) {",
  "    const p = rel ? rel + '/' + e.name : e.name;",
  "    if (skip(e.name, p)) continue;",
  "    let st = e;",
  "    if (follow && e.isSymbolicLink()) { try { st = fs.statSync(dir + '/' + e.name); } catch (err) { continue; } }",
  "    if (st.isDirectory()) walk(dir + '/' + e.name, p, skip, follow, out, chain); else if (st.isFile()) out.push(p);",
  "  }",
  "  if (real) chain.delete(real);",
  "}",
  "function project() {",
  "  const d = isDir(v) ? v + '/' : '';",
  "  if (git(['rev-parse', '--is-inside-work-tree']) !== null) {",
  "    const gone = new Set(lines(git(['ls-files', '-d'])));",
  "    return lines(git(['ls-files', '-co', '--exclude-standard'])).filter((p) => !(gone.has(p) || p.endsWith('/') || p[0] === '\"' || (d && p.startsWith(d))));",
  "  }",
  "  const out = [];",
  "  const cut = new Set(['var', 'public/media', 'public/bundles', v]);",
  "  walk('.', '', (n, p) => n === '.git' || n === 'node_modules' || cut.has(p), false, out, new Set());",
  "  return out;",
  "}",
  "function vendor() {",
  "  const out = [];",
  "  if (isDir(v)) walk(v, v, (n) => n === '.git' || n === 'node_modules', true, out, new Set());",
  "  return out;",
  "}",
  "const bytes = (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b));",
  "function items(list) {",
  "  const kept = list.filter((p) => p && !(re && re.test(p)) && !/[\\x00-\\x1f\\x7f]/.test(p)).sort(bytes);",
  "  return kept.filter((p, i) => i === 0 || p !== kept[i - 1]).map((p) => '{\"label\":' + JSON.stringify(p) + '},').join('');",
  "}",
  "let out = '{\"version\":\"' + ver('composer.lock') + ' ' + ver(v + '/composer/installed.json') + '\"';",
  "const wanted = (parts || '').split(/\\s+/);",
  "if (wanted.includes('project')) out += ',\"project\":[' + items(project()) + 'null]';",
  "if (wanted.includes('vendor')) out += ',\"vendor\":[' + items(vendor()) + 'null]';",
  "process.stdout.write(out + '}\\n');",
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

// What the script printed: {version, project?, vendor?}, the lists as pick items ({label}),
// sorted. Nothing here loops over the files.
export function parseListing(stdout) {
  const out = JSON.parse(stdout);
  for (const k of ["project", "vendor"]) {
    if (!Array.isArray(out[k])) continue;
    if (out[k][out[k].length - 1] === null) out[k].pop();
  }
  return out;
}

// A glob relative to the folder (* within a name, ** across folders; a folder matches what is
// inside it) as an extended regular expression: grep -E and RegExp both read it.
export function globEre(g) {
  const src = g.replace(/^\.?\//, "").replace(/\/+$/, "").replace(/[.+^$()|[\]{}\\]/g, "\\$&")
    .replace(/\*\*\//g, "\u0001").replace(/\*\*/g, "\u0000").replace(/\*/g, "[^/]*").replace(/\?/g, "[^/]")
    .replace(/\u0001/g, "(.*/)?").replace(/\u0000/g, ".*");
  return "^" + src + "(/.*)?$";
}

// The exclude globs of the setting as one extended regular expression for the script; "" for none.
export function excludeEre(excludes) {
  const globs = (Array.isArray(excludes) ? excludes : []).filter((g) => typeof g === "string" && g.trim());
  return globs.map((g) => "(" + globEre(g.trim()) + ")").join("|");
}

// The index of the item labelled label in items sorted by label; -1 for none.
export function findLabel(items, label) {
  let lo = 0, hi = items.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1, l = items[mid].label;
    if (l === label) return mid;
    if (l < label) lo = mid + 1; else hi = mid - 1;
  }
  return -1;
}

// Pick items for the files, the recent ones first (recent: relative paths, newest first; at
// most 50). The label is the whole relative path: Mayoi's matcher scores it as Quick Open does,
// the file name first, so "Order.php" puts that file on top and "Entity/Order" matches folders
// too. The lists are joined and the recent files moved by the engine's own array functions:
// the only loop is over the recent files.
export function fileItems(project, vendor, recent) {
  const hits = [];
  for (const p of recent || []) {
    let i = findLabel(project, p);
    if (i < 0) { i = findLabel(vendor, p); if (i >= 0) i += project.length; }
    if (i >= 0) hits.push([i, p]);
  }
  const rest = project.concat(vendor);
  for (const [i] of hits.slice().sort((a, b) => b[0] - a[0])) rest.splice(i, 1);
  return hits.map(([, p]) => ({ label: p })).concat(rest);
}

// The recent list with path in front, at most max long.
export function remember(recent, path, max = 50) {
  return [path].concat((recent || []).filter((p) => p !== path)).slice(0, max);
}
