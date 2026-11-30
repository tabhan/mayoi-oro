// Pure helpers of the class picker (no Mayoi API here, so that node --test can load them).

// Pick items from classes.json ({psr4: [[prefix, dir, [names]]], map: [[class, file]]}): the
// label is the whole class name, so the short name and the namespace both match, and the
// description is the file. Nothing else: the items go to the pick box as they are
// (pickLarge), and classes.items.json holds this very list, written by the language servers.
// 100,000 classes take a while in the plugin's interpreted JavaScript, so pause (a function
// answering a promise) is awaited every few thousand to let its event loop turn.
export async function classItems(data, pause) {
  const out = [];
  let next = 5000;
  for (const [prefix, dir, names] of (data && data.psr4) || []) {
    for (const n of names) out.push({ label: prefix + n.split("/").join("\\"), description: dir + "/" + n + ".php" });
    if (pause && out.length >= next) { next = out.length + 5000; await pause(); }
  }
  for (const [cls, file] of (data && data.map) || []) out.push({ label: cls, description: file });
  return out;
}

// The 1-based line that declares the class (interface, trait, enum) in a PHP file's text; 1 when
// not found. One search over the text, no loop over its lines.
export function declarationLine(text, cls) {
  const short = cls.split("\\").pop().split("_").pop();
  const re = /^[ \t]*(?:(?:abstract|final|readonly)[ \t]+)*(?:class|interface|trait|enum)[ \t]+(\w+)/gm;
  let first = -1, at = -1;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m[1] === short || m[1] === cls) { at = m.index; break; }
    if (first < 0) first = m.index;
  }
  if (at < 0) at = first;
  return at < 0 ? 1 : text.slice(0, at).split("\n").length;
}
