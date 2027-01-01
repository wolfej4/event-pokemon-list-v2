"use strict";
const BASE = process.env.N3D_API_BASE || "https://www.n3dmelbourne.com/api/v1";
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const db = require("./db");
const { version } = require("./version");

// The key saved in admin wins; otherwise fall back to N3D_API_KEY.
function config() {
  const saved = db.getSettings().n3dApiKey;
  if (saved) return { key: saved, source: "app" };
  return { key: process.env.N3D_API_KEY || "", source: "env" };
}
function configured() { return !!config().key; }
function key() {
  const k = config().key;
  if (!k) throw new Error("The N3D API key isn't set. Add it in admin \u2192 Settings, or set N3D_API_KEY.");
  return k;
}

// When the per-minute limit opens up again, in ms. N3D sends the reset as unix
// milliseconds and, on a 429, Retry-After in seconds.
function resetTime(res) {
  const after = Number(res.headers.get("Retry-After")), reset = Number(res.headers.get("X-RateLimit-Reset"));
  if (after > 0) return Date.now() + after * 1000;
  return reset > 0 ? (reset > 1e12 ? reset : reset * 1000) : null;
}

async function request(path, onResponse) {
  const res = await fetch(BASE + path, { headers: { Authorization: "Bearer " + key(), "User-Agent": "N3D-Catalog/" + version } });
  if (res.status === 429) {
    if (res.headers.get("X-Monthly-Limit")) {
      const days = Number(res.headers.get("X-Days-Until-Reset"));
      const e = new Error("N3D's monthly request limit is used up" + (days > 0 ? "; it resets in " + days + (days === 1 ? " day." : " days.") : ".")); e.isMonthly = true;
      throw e;
    }
    const e = new Error("N3D's rate limit was reached. Try again in a few minutes."); e.isRateLimit = true;
    e.resetAt = resetTime(res) || Date.now() + 15000;
    throw e;
  }
  if (onResponse) onResponse(res);
  if (res.status === 401) { const e = new Error("N3D rejected the API key (401). Check N3D_API_KEY."); e.isAuth = true; throw e; }
  if (!res.ok) {
    let msg = "N3D request failed (" + res.status + ")";
    try { const j = await res.json(); if (j.error) msg = j.error; } catch (_) {}
    const e = new Error(msg); e.status = res.status; if (res.status === 403) e.isAuth = true;
    throw e;
  }
  return res.json();
}

const checkKey = () => request("/me");

// One design in full, the only answer that includes its keychains, plus what's
// left of the rate limit so the caller can pace itself.
async function getDesign(slug) {
  let limit = {};
  const json = await request("/designs/" + encodeURIComponent(slug), (res) => {
    const left = res.headers.get("X-RateLimit-Remaining");
    limit = { remaining: left == null ? null : Number(left), resetAt: resetTime(res), tier: res.headers.get("X-API-Tier") };
  });
  return Object.assign({ design: (json && json.data) || json }, limit);
}

// Pages through /designs; onPage(array) is called for each page.
async function syncCatalog({ since, onPage } = {}) {
  let page = 1, hasNext = true, cursor = since || null, total = 0, retries = 0;
  while (hasNext) {
    const qs = new URLSearchParams({ limit: "200", include: "details", include_extras: "true", page: String(page) });
    if (since) qs.set("updated_since", since);
    let json;
    try { json = await request("/designs?" + qs); }
    catch (e) {
      if (e.isRateLimit && retries++ < 5) { await sleep(Math.max(1000, e.resetAt - Date.now()) + 500); continue; }
      throw e;
    }
    retries = 0;
    const data = json.data || [];
    for (const d of data) if (d.updated_at && (!cursor || d.updated_at > cursor)) cursor = d.updated_at;
    total += data.length;
    if (onPage) await onPage(data);
    hasNext = !!(json.pagination && json.pagination.has_next);
    page++;
    if (hasNext) await sleep(250);
  }
  return { cursor, total };
}

module.exports = { checkKey, syncCatalog, getDesign, configured, config };
