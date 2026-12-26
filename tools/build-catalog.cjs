// Builds private/catalog.json (imported into Firebase at /catalog) from movies + songs sources.
// Run from the project folder:  node tools/build-catalog.cjs
const fs = require("fs"), path = require("path"), vm = require("vm");
const dir = path.join(__dirname, "..", "private");
const read = f => fs.readFileSync(path.join(dir, f), "utf8");

const { MOVIES, WHYS } = vm.runInNewContext(`${read("movies.js")}\n${read("whys.js")}\n;({ MOVIES, WHYS })`);
const { SONGS, SONG_WHYS } = vm.runInNewContext(`${read("songs.js")}\n${read("song-whys.js")}\n;({ SONGS, SONG_WHYS })`);

const errors = [];

function checkWhys(items, whys, label, required) {
  const titles = new Set();
  const out = items.map(x => {
    const why = whys[x.title] || "";
    if (titles.has(x.title)) errors.push(`Duplicate ${label}: ${x.title}`);
    titles.add(x.title);
    for (const k of required) if (x[k] === undefined || x[k] === null || x[k] === "") errors.push(`${x.title}: missing ${k}`);
    if (!x.emojis?.length) errors.push(`${x.title}: missing emojis`);
    if (why.split("|").length !== x.emojis.length) {
      errors.push(`${x.title}: ${x.emojis.length} emojis but ${why ? why.split("|").length : 0} notes`);
    }
    return { ...x, why };
  });
  for (const t of Object.keys(whys)) if (!titles.has(t)) errors.push(`Notes for unknown ${label}: ${t}`);
  return out;
}

const movies = checkWhys(MOVIES, WHYS, "movie", ["title", "industry", "diff", "year", "cast", "story"]);
const songs = checkWhys(SONGS, SONG_WHYS, "song", ["title", "genre", "decade", "diff", "year", "artist", "hook"]).map(x => ({
  ...x,
  kind: "song",
}));

// Link clips cached by tools/clips.cjs (private/clips/manifest.json) unless a song sets its own `clip`.
const clipDir = path.join(dir, "clips");
const clipManifest = fs.existsSync(path.join(clipDir, "manifest.json"))
  ? JSON.parse(fs.readFileSync(path.join(clipDir, "manifest.json"), "utf8")) : {};
const slugOf = t => t.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
for (const song of songs) {
  const e = clipManifest[slugOf(song.title)];
  if (!song.clip && e && fs.existsSync(path.join(clipDir, e.file))) {
    song.clip = `clips/${e.file}`;
    song.clipFrom = e.from;
  }
}

for (const song of songs) {
  if (!song.deezerId && !song.clip) {
    console.warn(`Warning: ${song.title} has no deezerId or clip (text-only hints).`);
  }
}

if (errors.length) { console.error(errors.join("\n")); process.exit(1); }

fs.writeFileSync(path.join(dir, "catalog.json"), JSON.stringify({ movies, songs }, null, 1));
console.log(`Wrote private/catalog.json: ${movies.length} movies, ${songs.length} songs.`);
