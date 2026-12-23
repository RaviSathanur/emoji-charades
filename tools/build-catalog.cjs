// Builds private/catalog.json (imported into Firebase at /catalog) from private/movies.js + private/whys.js.
// Run from the project folder:  node tools/build-catalog.cjs
const fs = require("fs"), path = require("path"), vm = require("vm");
const dir = path.join(__dirname, "..", "private");
const read = f => fs.readFileSync(path.join(dir, f), "utf8");
const { MOVIES, WHYS } = vm.runInNewContext(`${read("movies.js")}\n${read("whys.js")}\n;({ MOVIES, WHYS })`);

const errors = [], titles = new Set();
// The note is stored inside each movie: titles can contain characters Firebase forbids in keys (. $ # [ ] /).
const movies = MOVIES.map(x => {
  const why = WHYS[x.title] || "";
  if (titles.has(x.title)) errors.push(`Duplicate title: ${x.title}`);
  titles.add(x.title);
  for (const k of ["title", "industry", "diff", "year", "cast", "story"]) if (!x[k]) errors.push(`${x.title}: missing ${k}`);
  if (why.split("|").length !== x.emojis.length) errors.push(`${x.title}: ${x.emojis.length} emojis but ${why ? why.split("|").length : 0} notes`);
  return { ...x, why };
});
for (const t of Object.keys(WHYS)) if (!titles.has(t)) errors.push(`Notes for unknown movie: ${t}`);
if (errors.length) { console.error(errors.join("\n")); process.exit(1); }

fs.writeFileSync(path.join(dir, "catalog.json"), JSON.stringify({ movies }, null, 1));
console.log(`Wrote private/catalog.json: ${movies.length} movies.`);
