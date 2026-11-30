// Pure helpers of the route, bundle and template pickers (no Mayoi API here, so that node --test can load them).

// Pick items from bundles.json ([[name, class file]]): the bundle's name, with its folder as detail.
export function bundleItems(data) {
  return (Array.isArray(data) ? data : []).map(([name, file]) => ({
    label: name, description: "bundle", detail: file.includes("/") ? file.slice(0, file.lastIndexOf("/")) : ".", file, line: 0,
  }));
}

// Pick items from templates.json ([[template name, file]]): the name Twig loads the file by.
export function templateItems(data) {
  return (Array.isArray(data) ? data : []).map(([name, file]) => ({ label: name, description: "template", detail: file, file, line: 0 }));
}

// Pick items from routes.json ([{name, path, methods, controller, file, line}]).
export function routeItems(data) {
  return (Array.isArray(data) ? data : []).map((r) => ({
    label: r.name, description: (r.methods.length ? r.methods.join("|") + " " : "") + r.path, detail: r.controller, file: r.file, line: r.line,
  }));
}
