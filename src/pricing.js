"use strict";
// Price for one unit of a design, in cents.
// A per-design override (price_cents) always wins; otherwise the formula from
// settings.pricing estimates it from filament weight and print time.

function parsePrintHours(t) {
  if (t == null || t === "") return 0;
  if (typeof t === "number") return t / 3600; // seconds
  const s = String(t).trim();
  const hms = s.match(/^(\d+):(\d{1,2})(?::(\d{1,2}))?$/);
  if (hms) return Number(hms[1]) + Number(hms[2]) / 60 + Number(hms[3] || 0) / 3600;
  let h = 0;
  const d = s.match(/(\d+(?:\.\d+)?)\s*d/i); if (d) h += Number(d[1]) * 24;
  const hh = s.match(/(\d+(?:\.\d+)?)\s*h/i); if (hh) h += Number(hh[1]);
  const m = s.match(/(\d+(?:\.\d+)?)\s*m/i); if (m) h += Number(m[1]) / 60;
  return h;
}

// Ease-off: a 16-hour print isn't 16 times the work, so above easeAbove only
// easePct % of the rest counts. A bigger print never ends up cheaper than a smaller one.
function easeOff(dollars, p) {
  const above = Number(p.easeAbove) || 0;
  const pct = p.easePct === undefined ? 100 : Math.min(100, Number(p.easePct) || 0);
  return above > 0 && dollars > above ? above + (dollars - above) * pct / 100 : dollars;
}

function formulaCents(d, p) {
  const grams = Number(d.total_weight_grams) || 0;
  const hours = parsePrintHours(d.print_time);
  let dollars = (Number(p.baseFee) || 0) + grams * (Number(p.perGram) || 0) + hours * (Number(p.perHour) || 0);
  dollars *= 1 + (Number(p.markupPct) || 0) / 100;
  dollars = easeOff(dollars, p);
  dollars = Math.max(dollars, Number(p.minPrice) || 0);
  const r = Number(p.roundTo) || 0;
  if (r > 0) dollars = Math.ceil(dollars / r - 1e-9) * r;
  return Math.round(dollars * 100);
}

function unitCents(d, pricing) {
  if (d.price_cents !== null && d.price_cents !== undefined) return d.price_cents;
  return formulaCents(d, pricing);
}

// The Shiny variation's price: the design's price plus the Shiny upcharge. Only
// Pokémon designs have one (plain balls and extras don't), so null otherwise.
function shinyCents(d, pricing) {
  if (!d.pokemon) return null;
  return unitCents(d, pricing) + Math.round((Number(pricing.shinyUpcharge) || 0) * 100);
}

// Designs also come as keychains: the pixel sprite printed flat with a hoop,
// regular colors only (no Shiny keychain). N3D says which designs have one
// (src/keychains.js); until it has been asked about a design, assume it does.
// A price set for a design's keychain always wins: above 0 offers it even if N3D
// has no file for it, and 0 means that design has no keychain. Otherwise the
// price comes from the same formula as the balls, using the keychain filament
// weight and print time in settings (N3D doesn't list the weight). "Offer
// keychains" off in settings turns them off everywhere. null = no keychain.
function hasKeychain(d) {
  return !!d && (d.keychain_price_cents > 0 || d.n3d_keychain !== null);
}
function keychainsOn(pricing) {
  return !!pricing && pricing.keychainsOn !== false;
}
// The formula's price for one keychain (same for every design).
function keychainFormulaCents(pricing) {
  return formulaCents({
    total_weight_grams: Number(pricing.keychainGrams) || 0,
    print_time: (Number(pricing.keychainMinutes) || 0) * 60 // seconds
  }, pricing);
}
function keychainCents(d, pricing) {
  if (!hasKeychain(d) || !keychainsOn(pricing)) return null;
  if (d.keychain_price_cents !== null && d.keychain_price_cents !== undefined) return d.keychain_price_cents > 0 ? d.keychain_price_cents : null;
  return keychainFormulaCents(pricing);
}

function fmt(cents, currency = "USD") {
  return (cents / 100).toLocaleString("en-US", { style: "currency", currency });
}

module.exports = { parsePrintHours, formulaCents, unitCents, shinyCents, hasKeychain, keychainsOn, keychainFormulaCents, keychainCents, fmt };
