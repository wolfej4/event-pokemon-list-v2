"use strict";
// Local copies of N3D's pixel-art sprites (character designs only). N3D asks
// integrations to cache them rather than hotlink, and it keeps the storefront
// fast on event wifi. A sprite is re-downloaded only when its revision changes.
const fs = require("fs");
const path = require("path");
const sharp = require("sharp");
const db = require("./db");

// bump when the processing below changes, so cached copies are redone
const PROCESS = "t4";
const DIR = () => path.join(db.DATA_DIR, "sprites");
const safeName = (slug) => String(slug).replace(/[^a-z0-9_-]/gi, "_").slice(0, 120);
const fileFor = (slug) => path.join(DIR(), safeName(slug) + ".webp");
// a bigger copy for the keychain page, where the sprite is the main picture
const largeFileFor = (slug) => path.join(DIR(), "large", safeName(slug) + ".webp");

const cacheKey = (d) => (d.sprite_revision || "1") + "." + PROCESS;

// Public URL of the cached copy, or null. The revision in the query string
// lets browsers cache the image forever and still pick up a redraw.
function urlFor(d) {
  if (!d.sprite_cached_rev || !fs.existsSync(fileFor(d.slug))) return null;
  return "/sprites/" + encodeURIComponent(safeName(d.slug)) + ".webp?v=" + encodeURIComponent(d.sprite_cached_rev);
}

function largeUrlFor(d) {
  if (!d.sprite_cached_rev || !fs.existsSync(largeFileFor(d.slug))) return urlFor(d);
  return "/sprites/large/" + encodeURIComponent(safeName(d.slug)) + ".webp?v=" + encodeURIComponent(d.sprite_cached_rev);
}

async function fetchOne(d) {
  const res = await fetch(d.sprite_url);
  if (!res.ok) throw new Error("HTTP " + res.status);
  const buf = Buffer.from(await res.arrayBuffer());
  // Fit into a transparent 192px square (most display sizes are under 100px).
  // No trimming: N3D draws every ball on the same square frame, so keeping the
  // frame keeps the balls the same size next to each other.
  const meta = await sharp(buf).metadata();
  const square = (size) => sharp(buf).resize(size, size, {
    fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 },
    // enlarging pixel art: keep hard pixel edges
    kernel: Math.max(meta.width || 0, meta.height || 0) < size ? "nearest" : "lanczos3"
  }).webp({ quality: 90, alphaQuality: 100 }).toBuffer();
  const [out, large] = [await square(192), await square(800)];
  fs.mkdirSync(path.dirname(largeFileFor(d.slug)), { recursive: true });
  fs.writeFileSync(fileFor(d.slug), out);
  fs.writeFileSync(largeFileFor(d.slug), large);
}

// Downloads every sprite that's new or has a new revision. Returns counts.
async function refresh() {
  const todo = db.allDesigns().filter(d => d.sprite_url &&
    (cacheKey(d) !== d.sprite_cached_rev || !fs.existsSync(fileFor(d.slug))));
  let done = 0, failed = 0;
  const queue = todo.slice();
  async function worker() {
    for (let d = queue.shift(); d; d = queue.shift()) {
      try { await fetchOne(d); db.upsertDesign(d.slug, { sprite_cached_rev: cacheKey(d) }); done++; }
      catch (e) { failed++; console.error("[sprites] " + d.slug + ":", e.message); }
    }
  }
  await Promise.all([worker(), worker(), worker(), worker()]);
  return { done, failed };
}

module.exports = { refresh, urlFor, largeUrlFor, fileFor, largeFileFor, safeName, DIR };
