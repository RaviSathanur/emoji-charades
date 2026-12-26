// Local clip store for music-mode audio hints. Files live in private/clips (gitignored) and are
// served at /clips/* by vite (see vite.config.ts). build-catalog.cjs links them to songs.
//
//   node tools/clips.cjs fetch [--force]        cache 30s public previews (Deezer, then iTunes fallback)
//   node tools/clips.cjs import "<title>" <file> add a file you own; trims to the first 30s (needs ffmpeg)
//   node tools/clips.cjs import-dir <folder>     bulk import; files named after song titles
//   node tools/clips.cjs status                  show which songs have clips
//
// Public previews usually start MID-song (origin "preview"). Only imported files start at 0:00 ("start").
const fs = require("fs"), path = require("path"), vm = require("vm");
const { execFileSync } = require("child_process");

const root = path.join(__dirname, "..");
const priv = path.join(root, "private");
const dir = path.join(priv, "clips");
const manifestPath = path.join(dir, "manifest.json");
const CLIP_SECS = 30;

const slug = t => t.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
const loadSongs = () =>
  vm.runInNewContext(`${fs.readFileSync(path.join(priv, "songs.js"), "utf8")}\n;SONGS`);
const loadManifest = () => (fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, "utf8")) : {});
const saveManifest = m => fs.writeFileSync(manifestPath, JSON.stringify(m, null, 1));
const norm = s => s.toLowerCase().replace(/\(.*?\)|\[.*?\]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const hasFile = (m, s) => m[slug(s.title)] && fs.existsSync(path.join(dir, m[slug(s.title)].file));

async function download(url, dest) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  fs.writeFileSync(dest, Buffer.from(await r.arrayBuffer()));
}

async function deezerPreview(song) {
  if (!song.deezerId) return null;
  const r = await fetch(`https://api.deezer.com/track/${song.deezerId}`);
  if (!r.ok) return null;
  const j = await r.json();
  return j.preview ? { url: j.preview, ext: ".mp3", origin: "deezer-preview" } : null;
}

async function itunesPreview(song) {
  const q = encodeURIComponent(`${song.artist} ${song.title}`);
  const r = await fetch(`https://itunes.apple.com/search?term=${q}&entity=song&limit=10`);
  if (!r.ok) return null;
  const { results = [] } = await r.json();
  const hit = results.find(x => x.previewUrl && norm(x.trackName).startsWith(norm(song.title)) &&
    norm(x.artistName).includes(norm(song.artist).split(" ")[0]));
  return hit ? { url: hit.previewUrl, ext: path.extname(new URL(hit.previewUrl).pathname) || ".m4a", origin: "itunes-preview" } : null;
}

async function cmdFetch(force) {
  fs.mkdirSync(dir, { recursive: true });
  const manifest = loadManifest();
  let ok = 0, skipped = 0;
  const missing = [];
  for (const song of loadSongs()) {
    const key = slug(song.title);
    if (!force && hasFile(manifest, song)) { skipped++; continue; }
    try {
      const src = (await deezerPreview(song)) || (await itunesPreview(song));
      if (!src) { missing.push(song.title); continue; }
      const file = key + src.ext;
      await download(src.url, path.join(dir, file));
      manifest[key] = { title: song.title, file, origin: src.origin, from: "preview" };
      saveManifest(manifest); // save as we go so an interrupted run keeps progress
      ok++;
      console.log(`  ✓ ${song.title} (${src.origin})`);
    } catch (e) {
      missing.push(`${song.title} (${e.message})`);
    }
    await new Promise(r => setTimeout(r, 250)); // be polite to the APIs
  }
  console.log(`Fetched ${ok}, already had ${skipped}, no clip for ${missing.length}.`);
  if (missing.length) console.log("  Missing: " + missing.join("; "));
  console.log("Run `npm run catalog` to link clips into the catalog.");
}

function cmdImport(title, file) {
  if (!title || !file) { console.error('Usage: node tools/clips.cjs import "<song title>" <audio file>'); process.exit(1); }
  const song = loadSongs().find(s => s.title.toLowerCase() === title.toLowerCase());
  if (!song) { console.error(`No song titled "${title}" in private/songs.js`); process.exit(1); }
  if (!fs.existsSync(file)) { console.error(`File not found: ${file}`); process.exit(1); }
  fs.mkdirSync(dir, { recursive: true });
  const key = slug(song.title);
  let outName = key + ".mp3", trimmed = true;
  try {
    execFileSync("ffmpeg", ["-y", "-v", "error", "-i", file, "-t", String(CLIP_SECS), "-vn", "-c:a", "libmp3lame", "-q:a", "4", path.join(dir, outName)]);
  } catch {
    trimmed = false;
    outName = key + path.extname(file);
    fs.copyFileSync(file, path.join(dir, outName));
    console.warn(`ffmpeg not found/failed: copied untrimmed. The in-app player still stops at ${CLIP_SECS}s, but trim it yourself to be safe.`);
  }
  const manifest = loadManifest();
  manifest[key] = { title: song.title, file: outName, origin: "local-import", from: "start" };
  saveManifest(manifest);
  console.log(`Imported ${song.title} -> private/clips/${outName}${trimmed ? ` (first ${CLIP_SECS}s)` : ""}`);
}

function cmdImportDir(folder) {
  if (!folder || !fs.existsSync(folder)) { console.error("Usage: node tools/clips.cjs import-dir <folder>  (files named after song titles)"); process.exit(1); }
  const songs = loadSongs();
  const files = fs.readdirSync(folder).filter(f => /\.(mp3|m4a|wav|ogg|flac)$/i.test(f));
  const matched = new Set();
  for (const f of files) {
    const base = norm(path.basename(f, path.extname(f)));
    const song = songs.find(s => norm(s.title) === base) || songs.find(s => base.includes(norm(s.title)) && norm(s.title).length > 3);
    if (!song) { console.log("  ? no song matches " + f); continue; }
    matched.add(song.title);
    cmdImport(song.title, path.join(folder, f));
  }
  const left = songs.filter(s => !matched.has(s.title)).map(s => s.title);
  console.log(`Imported ${matched.size}/${songs.length}. No file for: ${left.join("; ") || "none"}`);
  console.log("Run `npm run catalog` to link them.");
}

function cmdStatus() {
  const manifest = loadManifest();
  const songs = loadSongs();
  const have = songs.filter(s => hasFile(manifest, s));
  for (const s of songs) {
    const e = manifest[slug(s.title)];
    console.log(`${hasFile(manifest, s) ? "✓" : "·"} ${s.title}${e ? `  [${e.origin}, ${e.from}]` : ""}`);
  }
  console.log(`${have.length}/${songs.length} songs have a local clip.`);
}

const [cmd, ...rest] = process.argv.slice(2);
if (cmd === "fetch") cmdFetch(rest.includes("--force")).catch(e => { console.error(e); process.exit(1); });
else if (cmd === "import") cmdImport(rest[0], rest[1]);
else if (cmd === "import-dir") cmdImportDir(rest[0]);
else if (cmd === "status") cmdStatus();
else console.log("Usage: node tools/clips.cjs fetch [--force] | import \"<title>\" <file> | import-dir <folder> | status");
