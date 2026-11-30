// Pure helpers of the class picker (no Mayoi API here, so that node --test can load them).

// Pick items from classes.json ({psr4: [[prefix, dir, [names]]], map: [[class, file]]}): the
// label is the whole class name, so the short name and the namespace both match.
export function classItems(data) {
  const out = [];
  for (const [prefix, dir, names] of (data && data.psr4) || []) {
    for (const n of names) out.push({ label: prefix + n.split("/").join("\\"), description: dir + "/" + n + ".php", file: dir + "/" + n + ".php" });
  }
  for (const [cls, file] of (data && data.map) || []) out.push({ label: cls, description: file, file });
  return out;
}

// The 1-based line that declares the class (interface, trait, enum) in a PHP file's text; 1 when not found.
export function declarationLine(text, cls) {
  const short = cls.split("\\").pop().split("_").pop();
  const re = new RegExp("^\\s*(?:(?:abstract|final|readonly)\\s+)*(?:class|interface|trait|enum)\\s+(\\w+)");
  const lines = text.split("\n");
  let first = 0;
  for (let i = 0; i < lines.length; i++) {
    const m = re.exec(lines[i]);
    if (!m) continue;
    if (m[1] === short || m[1] === cls) return i + 1;
    first = first || i + 1;
  }
  return first || 1;
}
