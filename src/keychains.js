"use strict";
// N3D's sprite keychains: which designs have one, its picture and its colors.
// Only N3D's single-design endpoint carries them, so this asks about one design
// at a time, in the background, no faster than the key's rate limit allows.
// Every answer is saved as it comes in, so a restart carries on where it stopped.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const sharp = require("sharp");
const db = require("./db");
const n3d = require("./n3dClient");

// bump when the picture processing below changes, so cached copies are redone
const PROCESS = "k1";
const DAY = 24 * 3600 * 1000;
const RECHECK_MS = 30 * DAY;   // N3D redraws keychains without changing the design's updated_at
const SPARE_REQUESTS = 3;      // per minute, left for a sync started meanwhile
// A Hobbyist ("casual") key gets 100 requests per 30 days in total; use at most
// this many of them here so syncing keeps working.
const CASUAL_BUDGET = 60;

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const DIR = () => path.join(db.DATA_DIR, "keychains");
const safeName = (slug) => String(slug).replace(/[^a-z0-9_-]/gi, "_").slice(0, 120);
const fileFor = (slug) => path.join(DIR(), safeName(slug) + ".webp");
const safeUrl = (u) => /^https?:\/\//i.test(u || "") ? String(u) : null;

// ---------- what the rest of the app asks ----------
// d.n3d_keychain: undefined = not asked yet, null = N3D has none, else the keychain
const known = (d) => d.n3d_keychain !== undefined;
const pictureKey = (d) => crypto.createHash("sha1").update(d.n3d_keychain.thumbnail_url + "." + PROCESS).digest("hex").slice(0, 12);
// our cached copy, N3D's own link until it's cached, or null without a picture
function imageFor(d) {
  const url = d.n3d_keychain && d.n3d_keychain.thumbnail_url;
  if (!url) return null;
  if (d.keychain_cached_key && fs.existsSync(fileFor(d.slug))) {
    return "/keychains/" + encodeURIComponent(safeName(d.slug)) + ".webp?v=" + encodeURIComponent(d.keychain_cached_key);
  }
  return url;
}
function summary() {
  const all = db.allDesigns(), asked = all.filter(known);
  return { total: all.length, checked: asked.length, withKeychain: asked.filter(d => d.n3d_keychain).length, running: state.running, note: state.note };
}

// ---------- asking N3D ----------
// N3D lists its preferred file first; one keychain per design is all the catalog shows.
function pick(list) {
  const k = list.find(x => x && safeUrl(x.thumbnail_url)) || list[0];
  if (!k) return null;
  return {
    variant: String(k.variant || ""),
    thumbnail_url: safeUrl(k.thumbnail_url),
    print_time_minutes: Number(k.print_time_minutes) > 0 ? Number(k.print_time_minutes) : null,
    palette: (Array.isArray(k.palette) ? k.palette : []).map(c => ({ color: c.color, hex_color: c.hex_color }))
  };
}

const version = (d) => [d.updated_at || "", d.sprite_revision || ""].join("|");
// never asked first (designs with a sprite before the rest), then changed, then just old
function todo(casual) {
  const now = Date.now();
  return db.allDesigns().map(d => {
    let rank = 0;
    if (!d.keychain_checked_at) rank = d.sprite_url ? 1 : 2;
    else if (d.keychain_checked_version !== version(d)) rank = 3;
    else if (!casual && now - Date.parse(d.keychain_checked_at) > RECHECK_MS) rank = 4;
    return { slug: d.slug, rank };
  }).filter(x => x.rank).sort((a, b) => a.rank - b.rank).map(x => x.slug);
}

async function savePicture(d) {
  if (!d.n3d_keychain || !d.n3d_keychain.thumbnail_url) return;
  const key = pictureKey(d);
  if (key === d.keychain_cached_key && fs.existsSync(fileFor(d.slug))) return;
  const res = await fetch(d.n3d_keychain.thumbnail_url, { signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error("picture HTTP " + res.status);
  const out = await sharp(Buffer.from(await res.arrayBuffer()), { failOn: "none" })
    .resize({ width: 1000, height: 1000, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 90, alphaQuality: 100 }).toBuffer();
  fs.mkdirSync(DIR(), { recursive: true });
  fs.writeFileSync(fileFor(d.slug), out);
  db.upsertDesign(d.slug, { keychain_cached_key: key });
}

// a Hobbyist key's requests here in the current 30 days
function casualLeft() {
  const u = db.getSettings().keychainRequests || {};
  return Date.now() - (u.since || 0) > 30 * DAY ? CASUAL_BUDGET : CASUAL_BUDGET - (u.used || 0);
}
function countRequest() {
  const u = db.getSettings().keychainRequests || {}, fresh = Date.now() - (u.since || 0) > 30 * DAY;
  db.updateSettings({ keychainRequests: fresh ? { since: Date.now(), used: 1 } : { since: u.since, used: (u.used || 0) + 1 } });
}

const state = { running: false, done: 0, failed: 0, note: null, finishedAt: null };
let tier = null, again = false;

async function run() {
  if (!n3d.configured()) return state;
  if (state.running) { again = true; return state; } // a sync finished meanwhile: take another look afterwards
  Object.assign(state, { running: true, done: 0, failed: 0, note: null });
  try {
    do { again = false; await pass(); } while (again && !state.note);
  } catch (e) {
    state.note = e.message;
    console.error("[keychains]", e.message);
  } finally {
    state.running = false;
    state.finishedAt = new Date().toISOString();
    if (state.done || state.failed) console.log(`[keychains] ${state.done} designs checked, ${state.failed} failed`);
  }
  return state;
}

async function pass() {
  // pictures that didn't download last time; these don't count against the key
  for (const d of db.allDesigns()) await savePicture(d).catch(e => console.warn("[keychains] " + d.slug + ":", e.message));

  let limited = 0;
  const queue = todo(tier === "casual");
  while (queue.length) {
    if (tier === "casual" && casualLeft() <= 0) {
      state.note = "Paused: a Hobbyist N3D key only gets 100 requests every 30 days. It carries on after that, whenever you sync.";
      return;
    }
    const slug = queue.shift();
    let r;
    try { r = await n3d.getDesign(slug); countRequest(); limited = 0; }
    catch (e) {
      if (e.isRateLimit && limited++ < 5) { queue.unshift(slug); await sleep(Math.max(1000, e.resetAt - Date.now()) + 500); continue; }
      if (e.isRateLimit || e.isAuth || e.isMonthly) throw e; // no point in asking about the others
      state.failed++;
      if (e.status === 404) db.upsertDesign(slug, { keychain_checked_at: new Date().toISOString(), keychain_checked_version: version(db.getDesign(slug)) });
      else if (state.failed >= 10 && !state.done) throw e; // N3D is down; the next sync tries again
      console.warn("[keychains] " + slug + ":", e.message);
      continue;
    }
    tier = r.tier || tier;
    const list = r.design && r.design.keychains;
    const saved = db.upsertDesign(slug, {
      // left out of the answer while N3D hasn't released keychains: keep what we had
      n3d_keychain: Array.isArray(list) ? pick(list) : undefined,
      keychain_checked_at: new Date().toISOString(), keychain_checked_version: version(db.getDesign(slug))
    });
    await savePicture(saved).catch(e => console.warn("[keychains] " + slug + ":", e.message));
    state.done++;
    if (r.remaining != null && r.remaining <= SPARE_REQUESTS && r.resetAt) await sleep(Math.min(90000, Math.max(0, r.resetAt - Date.now()) + 250));
    else await sleep(250);
  }
}

module.exports = { run, state, summary, imageFor, known, fileFor };
