// Reading files with one size cap: a larger file is a bundle or data, not a
// source or config file worth reading. The size is checked before the read.
"use strict";
const fs = require("fs");

const MAX_SIZE = 2 * 1024 * 1024;
// A longer line is minified or generated: the line scanners skip it.
const MAX_LINE = 2000;

// The text of a file, or null when it is missing, no file, or larger than max.
function readText(file, max) {
  try {
    const st = fs.statSync(file);
    if (!st.isFile() || st.size > (max || MAX_SIZE)) return null;
    return fs.readFileSync(file, "utf8");
  } catch (e) { return null; }
}

// {mtime, size, text} of a file; text is null for one larger than max. null when it is missing.
async function readStat(file, max) {
  try {
    const st = await fs.promises.stat(file);
    if (!st.isFile()) return null;
    const big = st.size > (max || MAX_SIZE);
    return { mtime: st.mtimeMs, size: st.size, text: big ? null : await fs.promises.readFile(file, "utf8") };
  } catch (e) { return null; }
}

// Lets other work run when the caller has held the thread for ms (default 12) since the
// last pause: const pause = pacer(); ... await pause();
function pacer(ms) {
  let t = Date.now();
  return () => {
    if (Date.now() - t < (ms || 12)) return undefined;
    return new Promise((r) => setImmediate(() => { t = Date.now(); r(); }));
  };
}

// Runs fn over items, n at a time.
async function each(items, n, fn) {
  let i = 0;
  const run = async () => { while (i < items.length) await fn(items[i++]); };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, run));
}

// A small cache of what fn makes of a text (the same text is read by several modules).
// The result is shared: callers must not change it.
function memo(fn, size) {
  const cache = new Map();
  return (text) => {
    if (cache.has(text)) return cache.get(text);
    const v = fn(text);
    if (cache.size >= (size || 4)) cache.delete(cache.keys().next().value);
    cache.set(text, v);
    return v;
  };
}

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };

// Whether another process holds a lock file (its process id is the content). A lock whose
// process is gone, or that is older than maxAge ms, is left over and does not count.
function locked(lock, maxAge) {
  try {
    const pid = Number(fs.readFileSync(lock, "utf8"));
    return pid !== process.pid && Date.now() - fs.statSync(lock).mtimeMs < (maxAge || 60000) && (!pid || alive(pid));
  } catch (e) { return false; }
}

module.exports = { alive, locked, MAX_SIZE, MAX_LINE, readText, readStat, pacer, each, memo };
