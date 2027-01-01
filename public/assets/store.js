(function(){
  "use strict";
  var $ = function(id){ return document.getElementById(id); };
  var KIOSK_KEY = "n3dcat-kiosk";

  var designs = [], bySlug = {}, settings = {}, loaded = false;
  var view = { kind:"start", value:"" }, sortBy = "dex";
  var shown = [], current = null; // keys in list order, for stepping through designs
  var beforeSearch = "#/";            // where clearing the search box goes back to
  var lastFocus = null;

  // ---------- kiosk mode (?kiosk=1 to turn on for this device, ?kiosk=0 to turn off) ----------
  var params = new URLSearchParams(location.search);
  try {
    if (params.get("kiosk") === "1") localStorage.setItem(KIOSK_KEY, "1");
    if (params.get("kiosk") === "0") localStorage.removeItem(KIOSK_KEY);
  } catch(e){}
  var kiosk = false;
  try { kiosk = localStorage.getItem(KIOSK_KEY) === "1"; } catch(e){}
  if (kiosk) document.body.classList.add("kiosk");

  // the kiosk stands next to the shelf; everyone else may be at home
  var WORDS = kiosk
    ? { title:"Here today", count:"here now", line:"you can take home now" }
    : { title:"In stock", count:"in stock", line:"ready now, no wait for printing" };

  var TYPE_COLORS = {
    grass:"#5FB65B", fire:"#EC8A3A", water:"#4F93DE", electric:"#EDC92F", psychic:"#E4648F", normal:"#A3A8A3",
    bug:"#9DBB36", poison:"#9A55A8", ground:"#CBA35A", flying:"#8AA5E8", rock:"#B5A055", ghost:"#6B5498",
    ice:"#74CFCF", fighting:"#C24F46", fairy:"#E78FCA", dragon:"#6D5BE0", dark:"#64554B", steel:"#8A99A9"
  };
  var REGIONS = ["Kanto", "Johto", "Hoenn", "Sinnoh", "Unova", "Kalos", "Alola", "Galar", "Paldea"];
  var BANDS = { stock:{ c:"#1C7C45", k:"#FFFFFF" }, keychains:{ c:"#2B4BD9", k:"#FFFFFF" } }; // the two big buttons on the start screen
  var CATEGORIES = { standard:"Poké Balls", model:"Extras" };

  function esc(s){ return String(s == null ? "" : s).replace(/[&<>"']/g, function(c){ return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]; }); }
  function safeUrl(u){ return /^https?:\/\//i.test(u || "") ? u : ""; }
  function safeSrc(u){ return /^(https?:\/\/|\/(?!\/))/i.test(u || "") ? u : ""; } // also our own /sprites/ paths
  function safeColor(c){ return /^#[0-9a-f]{3,8}$/i.test(c || "") ? c : "#888"; }
  function cap(s){ s = String(s || ""); return s.charAt(0).toUpperCase() + s.slice(1); }
  function fold(s){ return String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""); } // "Poké" finds "poke"
  function typesOf(d){ return ((d.pokemon && d.pokemon.types) || []).map(function(t){ return String(t).toLowerCase(); }); }
  function regionOf(d){ return (d.pokemon && d.pokemon.region) || ""; }
  function money(s){ return esc(String(s || "").replace(/\.00$/, "")); } // "$16.00" reads faster as "$16"
  function printTime(t){ // N3D sends "3:32:04", or "0:00:00" when it doesn't know
    var m = /^(\d+):(\d\d)(?::\d\d)?$/.exec(t || "");
    if (!m) return t || "";
    return [Number(m[1]) ? Number(m[1]) + " h" : "", Number(m[2]) ? Number(m[2]) + " min" : ""].filter(Boolean).join(" ");
  }
  function plural(n, word){ return n + " " + word + (n === 1 ? "" : "s"); }
  function colorStyle(hex){ // background plus whichever text color reads better on it
    var n = parseInt(hex.slice(1), 16);
    var lum = [n >> 16, n >> 8 & 255, n & 255].map(function(v){ v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); });
    var l = .2126 * lum[0] + .7152 * lum[1] + .0722 * lum[2];
    return { c: hex, k: (l + .05) / .0597 > 1.05 / (l + .05) ? "#141A26" : "#FFFFFF" };
  }

  // ---------- load ----------
  Promise.all([
    fetch("/api/public/settings").then(function(r){ return r.json(); }),
    fetch("/api/public/designs").then(function(r){ return r.json(); })
  ]).then(function(res){
    settings = res[0] || {};
    designs = (res[1] && res[1].data) || [];
    designs.forEach(function(d){ bySlug[d.slug] = d; });
    $("brand").textContent = settings.businessName || "Design Catalog";
    applyLogo(settings.logo, settings.logoShowName);
    $("tagline").textContent = settings.tagline || "";
    $("site-footer").textContent = "Every design is 3D printed to order. Prices include tax.";
    loaded = true;
    $("notice").hidden = designs.length > 0;
    $("notice").textContent = "No designs are listed yet.";
    route();
  }).catch(function(e){
    console.error(e);
    $("notice").hidden = false;
    $("notice").textContent = "The catalog didn't load. Check your connection and refresh the page.";
  });

  function applyLogo(logo, showName){
    var light = $("logo-light"), dark = $("logo-dark");
    if (!logo || !logo.light) return;
    light.src = logo.light; dark.src = logo.dark;
    light.alt = dark.alt = settings.businessName || "Logo";
    light.hidden = false;
    // only render the second <img> when a real dark version exists
    var distinct = logo.dark !== logo.light;
    dark.hidden = !distinct;
    light.classList.toggle("has-dark", distinct);
    dark.classList.toggle("has-light", distinct);
    if (showName === false) { $("brand").classList.add("sr-only"); light.alt = dark.alt = ""; }
  }

  // ---------- what's for sale ----------
  // A keychain is its own product, separate from the ball with the same design.
  // Lists hold keys: "pikachu-ball" for the ball, "k:pikachu-ball" for the keychain.
  function keyOf(slug, kc){ return (kc ? "k:" : "") + slug; }
  // N3D's titles start with the Pokédex number ("0001 - Bulbasaur - Christmas"); the page shows that separately
  function titleName(d){ var t = d.title || ""; return (d.pokemon && t.replace(/^\d{3,4}\s*-?\s+/, "")) || t; }
  function product(key){
    var kc = /^k:/.test(key || ""), d = key ? bySlug[key.replace(/^k:/, "")] : null;
    return d && (!kc || d.keychain) ? { key:key, d:d, kc:kc, name: titleName(d) + (kc ? " Keychain" : ""), price: kc ? d.keychain.price : d.price } : null;
  }
  function products(kc){ return designs.filter(function(d){ return !kc || d.keychain; }).map(function(d){ return product(keyOf(d.slug, kc)); }); }

  // ---------- stock (from Stockroom; d.stock is null for designs it doesn't track) ----------
  function countOf(x){ var n = x.d.stock && x.d.stock[x.kc ? "keychain" : "regular"]; return n == null ? null : n; } // null: not tracked
  function stockBadge(x, withCount){
    var n = countOf(x);
    if (n === null) return "";
    return n > 0 ? '<span class="stock in">' + (withCount ? n + " " + WORDS.count : WORDS.title) + '</span>' : '<span class="stock">Made to order</span>';
  }

  // ---------- where we are, kept in the URL so the phone's Back button works ----------
  // #/  #/stock  #/type/fire  #/region/Kanto  #/category/standard  #/keychains  #/all  #/search/eevee
  // and any list followed by /design/<slug> or /keychain/<slug>
  function decode(s){ try { return decodeURIComponent(s); } catch(e){ return s; } }
  function parse(hash){
    var m = /^#\/(.*?)(?:\/(design|keychain)\/([^/]+))?$/.exec(hash || ""), parts = m ? m[1].split("/") : [""];
    var kind = parts[0], value = decode(parts.slice(1).join("/")), slug = m && m[3] ? decode(m[3]) : "", kc = !!m && m[2] === "keychain";
    var ok = { stock:1, keychains:1, all:1 }[kind] ||
      (kind === "type" && TYPE_COLORS.hasOwnProperty(value)) ||
      (kind === "region" && REGIONS.indexOf(value) > -1) ||
      (kind === "category" && CATEGORIES.hasOwnProperty(value)) || (kind === "search" && value);
    if (!ok) return { view:{ kind:"start", value:"" }, key:null };
    return { view:{ kind:kind, value:value }, key: bySlug.hasOwnProperty(slug) && product(keyOf(slug, kc)) ? keyOf(slug, kc) : null };
  }
  function hashOf(v, key){
    var x = product(key);
    if (v.kind === "start") return "#/";
    return "#/" + v.kind + (v.value ? "/" + encodeURIComponent(v.value) : "") + (x ? (x.kc ? "/keychain/" : "/design/") + encodeURIComponent(x.d.slug) : "");
  }
  function go(hash, replace, state){
    if (hash !== location.hash) history[replace ? "replaceState" : "pushState"](state || null, "", location.pathname + location.search + hash);
    route();
  }
  window.addEventListener("popstate", route);

  // room for the list and the design side by side? (not on a phone held sideways)
  var wide = window.matchMedia("(min-width:760px) and (min-height:500px)");
  function split(){ return wide.matches && view.kind !== "start"; }
  wide.addEventListener("change", function(){ if (loaded) { closeSheet(); drawn = null; route(); } });

  var drawn = null; // the list on screen, so opening a design doesn't redraw it
  function route(){
    if (!loaded || !designs.length) return;
    var at = parse(location.hash), key = hashOf(at.view) + "|" + sortBy;
    view = at.view;
    if (key !== drawn) {
      var moved = drawn !== null && drawn.split("|")[0] !== hashOf(view);
      drawn = key;
      draw();
      if (moved || view.kind === "start") { window.scrollTo(0, 0); $("list").scrollTop = 0; }
      if (moved && document.activeElement !== $("search")) $("title").focus({ preventScroll:true });
    }
    if (split()) {
      closeSheet();
      showBeside(at.key || shown[0] || null);
    } else if (at.key) openSheet(at.key);
    else closeSheet();
  }

  // balls for most lists, keychains for theirs, both when searching or looking at stock
  function listed(){
    if (view.kind === "keychains") return products(true);
    if (view.kind === "stock") return products(false).concat(products(true)).filter(function(x){ return countOf(x) > 0; });
    if (view.kind === "search") {
      var words = fold(view.value).split(/\s+/);
      return products(false).concat(products(true)).filter(function(x){
        var d = x.d, p = d.pokemon || {};
        var hay = fold([x.name, x.kc ? "keychains" : d.title + " " + d.slug, p.name, p.pokedex_number ? "#" + p.pokedex_number : "", typesOf(d).join(" "), regionOf(d),
          CATEGORIES[d.category]].join(" "));
        return words.every(function(w){ return hay.indexOf(w) > -1; });
      });
    }
    return products(false).filter(function(x){
      return view.kind === "type" ? typesOf(x.d).indexOf(view.value) > -1 : view.kind === "region" ? regionOf(x.d) === view.value
        : view.kind === "category" ? x.d.category === view.value : true;
    });
  }
  function titleOf(v){
    return { start:"Find your Pokémon", stock:WORDS.title, keychains:"Keychains", all:"Every design", search:"Search",
      type:cap(v.value) + " type", region:v.value, category:CATEGORIES[v.value] }[v.kind];
  }

  // ---------- sort ----------
  function byName(a, b){ return titleName(a).localeCompare(titleName(b), undefined, { numeric:true, sensitivity:"base" }); }
  function dexOf(d){ var n = Number(d.pokemon && d.pokemon.pokedex_number); return n > 0 ? n : Infinity; }
  function timeOf(d){ var t = Date.parse(d.added_at || ""); return isNaN(t) ? null : t; }
  function byTime(dir){ // undated designs go last either way
    return function(a, b){
      var ta = timeOf(a), tb = timeOf(b);
      if (ta === tb) return byName(a, b);
      if (ta === null) return 1;
      if (tb === null) return -1;
      return (ta - tb) * dir;
    };
  }
  var SORTS = {
    // designs without a Pokémon go after the numbered ones
    dex: function(a, b){ var na = dexOf(a), nb = dexOf(b); return na === nb ? byName(a, b) : (na < nb ? -1 : 1); },
    az: byName,
    za: function(a, b){ return byName(b, a); },
    newest: byTime(-1),
    oldest: byTime(1)
  };

  // ---------- drawing ----------
  function draw(){
    var start = view.kind === "start", color = view.kind === "type" ? colorStyle(TYPE_COLORS[view.value]) : BANDS[view.kind] || null;
    document.body.dataset.view = start ? "start" : "list";
    document.body.classList.toggle("split", split());
    $("head").style.cssText = color ? "--head:" + color.c + ";--head-ink:" + color.k : "";
    $("title").textContent = titleOf(view);
    document.title = (start ? "" : titleOf(view) + " - ") + (settings.businessName || "Design Catalog");
    if (document.activeElement !== $("search") || view.kind !== "search") $("search").value = view.kind === "search" ? view.value : "";
    $("start").hidden = !start; $("results").hidden = start;
    if (start) { shown = []; drawStart(); } else drawList();
  }

  function spriteImg(d){ return '<img alt="" loading="lazy" src="' + esc(safeSrc(d.sprite)) + '">'; }
  function pill(v, label, n){ return '<button type="button" class="pill" data-go="' + esc(hashOf(v)) + '">' + esc(label) + ' <span>' + n + '</span></button>'; }
  function band(kind, title, line, from){ // a big button with a few of its sprites
    var pics = from.filter(function(x){ return x.d.sprite; }), every = Math.max(1, Math.floor(pics.length / 3));
    pics = pics.filter(function(x, i){ return i % every === (kind === "keychains" ? every >> 1 : 0); }).slice(0, 3); // different ones on each
    return '<button type="button" class="band" data-go="#/' + kind + '" style="--c:' + BANDS[kind].c + ';--k:' + BANDS[kind].k + '"><span><b>' + title + '</b>' + line + '</span>' +
      '<span class="balls">' + pics.map(function(x){ return spriteImg(x.d); }).join("") + '</span></button>';
  }
  function drawStart(){
    var h = "", ranked = designs.slice().sort(SORTS.dex);
    var stocked = products(false).concat(products(true)).filter(function(x){ return countOf(x) > 0; }), keychains = products(true);
    if (stocked.length) h += band("stock", WORDS.title, stocked.length + " " + WORDS.line, stocked);
    if (keychains.length) { // keychains off in admin: no button
      keychains.sort(function(a, b){ return a.d.keychain.price_cents - b.d.keychain.price_cents; });
      var low = keychains[0].price, same = keychains[keychains.length - 1].price === low;
      h += band("keychains", "Keychains", plural(keychains.length, "design") + ", " + (same ? money(low) + " each" : "from " + money(low)), products(true));
    }
    var or = h ? "Or pick" : "Pick";
    if (h) h = '<div class="bands">' + h + '</div>';
    var used = {}; // a different Pokémon on every tile
    var types = Object.keys(TYPE_COLORS).map(function(t){
      var of = ranked.filter(function(d){ return typesOf(d).indexOf(t) > -1; });
      if (!of.length) return "";
      // a final evolution of that main type looks best on the tile; any sprite will do
      var mains = of.filter(function(d){ return d.sprite && !used[d.slug] && typesOf(d)[0] === t; });
      var pic = mains[2] || mains[0] || of.find(function(d){ return d.sprite && !used[d.slug]; });
      if (pic) used[pic.slug] = true;
      var c = colorStyle(TYPE_COLORS[t]);
      return '<button type="button" class="type" data-go="#/type/' + t + '" style="--c:' + c.c + ';--k:' + c.k + '"><b>' + cap(t) + '</b><span>' + of.length + '</span>' + (pic ? spriteImg(pic) : "") + '</button>';
    }).join("");
    if (types) { h += '<h2>' + or + ' a type</h2><div class="types">' + types + '</div>'; or = "Or pick"; }
    var regions = REGIONS.map(function(r){
      var n = designs.filter(function(d){ return regionOf(d) === r; }).length;
      return n ? pill({ kind:"region", value:r }, r, n) : "";
    }).join("");
    if (regions) { h += '<h2>' + or + ' a region</h2><div class="pills">' + regions + '</div>'; }
    h += '<h2>More to browse</h2><div class="pills">';
    Object.keys(CATEGORIES).forEach(function(c){
      var n = designs.filter(function(d){ return d.category === c; }).length;
      if (n) h += pill({ kind:"category", value:c }, CATEGORIES[c], n);
    });
    $("start").innerHTML = h + pill({ kind:"all", value:"" }, "Every design", designs.length) + '</div>';
  }

  // a keychain is the sprite, so that's its picture (big on its page, small in lists)
  function photoOf(x, small){ return safeSrc((x.kc && ((small && x.d.sprite) || x.d.keychain.image_url)) || x.d.image_url); }
  function photoHtml(x, lazy){
    var src = photoOf(x, lazy), art = x.kc && x.d.keychain.image_url;
    return src ? '<img' + (lazy ? ' loading="lazy" alt=""' : ' alt="' + esc(x.name) + '"') + (art ? ' class="art"' : '') + ' src="' + esc(src) + '">' : '<span class="no-photo">Photo coming soon</span>';
  }
  function drawList(){
    var sort = SORTS[sortBy] || SORTS.dex;
    var list = listed().sort(function(a, b){ return sort(a.d, b.d) || a.kc - b.kc; }); // a ball, then its keychain
    shown = list.map(function(x){ return x.key; });
    $("count").textContent = plural(list.length, { keychains:"keychain", stock:"item", search:"result" }[view.kind] || "design");
    $("grid").innerHTML = list.map(function(x){
      return '<button type="button" class="item" data-open="' + esc(x.key) + '"><span class="thumb">' + photoHtml(x, true) + (x.d.is_extra && !x.kc ? '<span class="limited">Limited</span>' : '') + '</span>' +
        '<b>' + esc(x.name) + '</b><span class="price">' + money(x.price) + '</span>' + stockBadge(x) + '</button>';
    }).join("") || '<div class="empty">' + (view.kind === "search"
      ? 'No designs match "' + esc(view.value) + '". Check the spelling, or start over and pick a type.'
      : view.kind === "stock" ? "Nothing is in stock right now. Every design can be made to order." : "No designs here yet.") +
      '<br><button type="button" class="pill" data-go="#/">Start over</button></div>';
  }

  // ---------- evolution family ----------
  // d.family is a forest of { slug, to: [...] } holding only the family members
  // this catalog has designs for (see familyFor in src/routes/public.js).
  function nameOf(slug){
    var d = bySlug[slug], n = d ? ((d.pokemon && d.pokemon.name) || d.title) : "";
    return n.replace(/(^|[\s-])([a-z])/g, function(m, sep, c){ return sep + c.toUpperCase(); }); // N3D sends "squirtle"
  }
  // on a keychain, the family is the other keychains
  function familyHtml(x){
    var d = x.d, stages = [];
    if (!d.family) return "";
    (function walk(nodes, depth){
      nodes.forEach(function(n){ if (product(keyOf(n.slug, x.kc))) (stages[depth] = stages[depth] || []).push(n.slug); walk(n.to, depth + 1); });
    })(d.family, 0);
    stages = stages.filter(Boolean);
    if (stages.reduce(function(n, stage){ return n + stage.length; }, 0) < 2) return "";
    return '<div><h3>Evolution family</h3><div class="fam">' + stages.map(function(stage){
      return stage.map(function(slug){
        var m = bySlug[slug], src = m ? safeSrc(m.sprite || m.image_url) : "";
        var inner = (src ? '<img alt="" src="' + esc(src) + '">' : '') + '<span>' + esc(nameOf(slug)) + '</span>';
        return slug === d.slug ? '<span class="mon me" aria-current="true">' + inner + '</span>'
          : '<button type="button" class="mon" data-open="' + esc(keyOf(slug, x.kc)) + '">' + inner + '</button>';
      }).join("");
    }).join('<span class="arr" aria-hidden="true">\u2192</span>') + '</div></div>';
  }

  // ---------- one design ----------
  function detailHtml(key, titleId){
    var x = product(key), d = x.d, p = d.pokemon || {}, types = typesOf(d).map(cap);
    var sub = [p.pokedex_number ? "No. " + p.pokedex_number : "", types.length ? types.join(" and ") + " type" : ""].filter(Boolean).join(", ") || CATEGORIES[d.category] || "";
    var large = !x.kc && d.large_price, made = countOf(x) === null ? "" : '<span class="stock">Made to order</span>'; // Stockroom doesn't count Large
    var h = '<div class="photo">' + photoHtml(x) + '</div><div class="info"><div><h2 id="' + titleId + '">' + esc(x.name) + '</h2>' + (sub ? '<p class="sub">' + esc(sub) + '</p>' : '') + '</div>';
    h += '<ul class="versions"><li><b>' + (large ? "Regular" : "Price") + '</b>' + stockBadge(x, true) + '<span class="price">' + money(x.price) + '</span></li>' +
      (large ? '<li><b>Large</b>' + made + '<span class="price">' + money(d.large_price) + '</span></li>' : '') + '</ul>';
    if (!kiosk && safeUrl(d.shop_url)) h += '<a class="btn primary buy" href="' + esc(d.shop_url) + '" target="_blank" rel="noopener">Buy online</a>';
    h += familyHtml(x);
    if (x.kc) {
      var mins = d.keychain.print_minutes, colors = (d.keychain.colors || []).map(function(c){
        return '<li><span class="swatch" style="background:' + safeColor(c.hex_color) + '"></span><span>' + esc(c.color) + '</span></li>';
      }).join("");
      h += '<p class="kc-about">The pixel sprite printed flat in full color, with a hoop for your keys or bag. 4\u20135 cm across and 4 mm thick.</p>';
      if (mins || colors) h += '<details class="about"><summary>About this print</summary>' +
        (mins ? '<p>Takes ' + printTime(Math.floor(mins / 60) + ":" + ("0" + Math.round(mins % 60)).slice(-2)) + ' to print.</p>' : '') +
        (colors ? '<ul class="filaments">' + colors + '</ul>' : '') + '</details>';
      return h + '</div>';
    }
    var facts = [printTime(d.print_time) ? "Takes " + esc(printTime(d.print_time)) + " to print" : "", d.total_weight_grams ? "weighs " + Math.round(d.total_weight_grams) + " g" : ""].filter(Boolean).join(" and ");
    var filaments = (d.filaments || []).map(function(f){
      return '<li><span class="swatch" style="background:' + safeColor(f.hex_color) + '"></span><span>' + esc(f.color) + (f.series ? ' <small>' + esc(f.series) + '</small>' : '') + '</span>' +
        '<span>' + (f.weight_grams ? Math.round(f.weight_grams) + " g" : "") + '</span></li>';
    }).join("");
    if (p.description || facts || filaments) h += '<details class="about"><summary>About this print</summary>' +
      (p.description ? '<p>' + esc(p.description) + '</p>' : '') + (facts ? '<p>' + cap(facts) + '.</p>' : '') +
      (filaments ? '<ul class="filaments">' + filaments + '</ul>' : '') + '</details>';
    return h + '</div>';
  }

  function showBeside(key){
    var changed = key !== current || !$("side").innerHTML;
    current = key;
    [].forEach.call($("grid").querySelectorAll(".item"), function(b){
      if (b.dataset.open === key) b.setAttribute("aria-current", "true"); else b.removeAttribute("aria-current");
    });
    if (!key) { $("side").innerHTML = ""; return; }
    if (changed) { $("side").innerHTML = detailHtml(key, "side-title"); $("side").scrollTop = 0; }
  }

  function sheetBar(){
    var i = shown.indexOf(current), n = shown.length;
    return (i > -1 && n > 1 ? '<button type="button" class="step" data-step="-1" aria-label="Previous design"' + (i === 0 ? " disabled" : "") + '>\u2039</button>' +
      '<span class="pos">' + (i + 1) + ' of ' + n + '</span>' +
      '<button type="button" class="step" data-step="1" aria-label="Next design"' + (i === n - 1 ? " disabled" : "") + '>\u203a</button>' : '') +
      '<button type="button" class="close" data-close>Close</button>';
  }
  function openSheet(key){
    var was = $("sheet").hidden ? null : current, body = $("sheet-body"), bar = $("sheet-bar");
    if (was === key) return;
    var dir = was ? (shown.indexOf(key) < shown.indexOf(was) ? -1 : 1) : 0;
    var step = document.activeElement && document.activeElement.dataset.step;
    current = key;
    body.innerHTML = detailHtml(key, "sheet-title");
    bar.innerHTML = sheetBar();
    body.classList.remove("from-left", "from-right");
    if (dir) { void body.offsetWidth; body.classList.add(dir > 0 ? "from-right" : "from-left"); } // restart the slide
    else {
      lastFocus = document.activeElement;
      $("sheet").hidden = false;
      document.body.style.overflow = "hidden";
      [$("head"), $("results"), $("site-footer")].forEach(function(el){ el.inert = true; });
    }
    body.scrollTop = 0;
    ((step && bar.querySelector('[data-step="' + step + '"]:not([disabled])')) || bar.querySelector("[data-close]")).focus({ preventScroll:true });
    // warm up the neighbors' photos so swiping feels instant
    var i = shown.indexOf(key);
    if (i > -1) [shown[i - 1], shown[i + 1]].forEach(function(s){ var x = product(s); if (x && photoOf(x)) new Image().src = photoOf(x); });
  }
  function closeSheet(){
    if ($("sheet").hidden) return;
    $("sheet").hidden = true;
    document.body.style.overflow = "";
    [$("head"), $("results"), $("site-footer")].forEach(function(el){ el.inert = false; });
    current = null;
    if (lastFocus && lastFocus.isConnected) lastFocus.focus({ preventScroll:true });
  }

  // On a phone, opening a design is a step Back can undo. Moving between
  // designs isn't, so Back never has to walk through each one.
  function openDesign(key){
    var sheetOpen = !$("sheet").hidden;
    go(hashOf(view, key), split() || sheetOpen, split() ? null : sheetOpen ? history.state : { sheet:true });
  }
  function leaveSheet(){
    if (history.state && history.state.sheet) history.back();
    else go(hashOf(view), true);
  }
  function step(dir){
    var next = shown[shown.indexOf(current) + dir];
    if (shown.indexOf(current) < 0 || !next) return;
    openDesign(next);
    if (split()) { var b = $("grid").querySelector('[aria-current="true"]'); if (b) b.scrollIntoView({ block:"nearest" }); }
  }

  // ---------- controls ----------
  // the owner's way in: five quick taps on the business name open /admin
  // (a shortcut, not protection: /admin still asks for the password)
  var taps = [];
  function fifthTap(){
    var now = Date.now();
    taps = taps.filter(function(t){ return now - t < 3000; }).concat(now);
    if (taps.length < 5) return false;
    taps = [];
    return true;
  }
  document.addEventListener("click", function(e){
    var b = e.target.closest("[data-go],[data-open],[data-step],[data-close],#start-over,.brand");
    if (!b) { if (e.target === $("sheet")) leaveSheet(); return; }
    if (b.dataset.open) openDesign(b.dataset.open);
    else if (b.dataset.go) go(b.dataset.go);
    else if (b.dataset.step) step(Number(b.dataset.step));
    else if ("close" in b.dataset) leaveSheet();
    else {
      e.preventDefault();
      if (b.classList.contains("brand") && fifthTap()) { location.href = "/admin"; return; }
      go("#/");
    }
  });
  $("sort").addEventListener("change", function(e){ sortBy = e.target.value; go(hashOf(view), true); $("list").scrollTop = 0; });
  $("search").addEventListener("input", function(e){
    var q = e.target.value.trim(), searching = view.kind === "search";
    if (q) {
      if (!searching) beforeSearch = hashOf(view);
      go(hashOf({ kind:"search", value:q }), searching);
    } else if (searching) go(beforeSearch, true);
  });
  $("search").addEventListener("keydown", function(e){ if (e.key === "Enter") e.target.blur(); }); // puts the phone keyboard away
  document.addEventListener("keydown", function(e){
    if (/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === "Escape" && !$("sheet").hidden) leaveSheet();
    else if (!split() && $("sheet").hidden) return;
    else if (e.key === "ArrowRight") { e.preventDefault(); step(1); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); step(-1); }
  });
  // swipe left for the next design, right for the previous one
  var touch = null;
  $("sheet-body").addEventListener("touchstart", function(e){
    touch = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() } : null;
  }, { passive: true });
  $("sheet-body").addEventListener("touchend", function(e){
    if (!touch) return;
    var t = e.changedTouches[0], dx = t.clientX - touch.x, dy = t.clientY - touch.y, quick = Date.now() - touch.t < 800;
    touch = null;
    if (quick && Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) step(dx < 0 ? 1 : -1);
  }, { passive: true });

  if (!kiosk) return;

  // ---------- kiosk: keep the stock badges current through a long event day ----------
  setInterval(function(){
    if (document.hidden || !designs.length) return;
    fetch("/api/public/stock", { cache: "no-store" }).then(function(r){ return r.json(); }).then(function(j){
      var stock = j && j.stock, changed = false;
      designs.forEach(function(d){
        var next = stock ? (stock[d.slug] || null) : null;
        if (JSON.stringify(next) !== JSON.stringify(d.stock)) { d.stock = next; changed = true; }
      });
      if (!changed) return;
      // redraw in place: same scroll, same picked design, "About this print" left as it was
      var focus = document.activeElement, open = focus && focus.dataset.open, goTo = focus && focus.dataset.go;
      var top = $("list").scrollTop;
      draw();
      $("list").scrollTop = top;
      var box = $("sheet").hidden ? $("side") : $("sheet-body");
      if (current && view.kind !== "start") {
        var y = box.scrollTop, about = box.querySelector(".about"), wasOpen = about && about.open;
        box.innerHTML = detailHtml(current, box === $("side") ? "side-title" : "sheet-title");
        if (wasOpen) box.querySelector(".about").open = true;
        box.scrollTop = y;
        if (box === $("side")) showBeside(current); else $("sheet-bar").innerHTML = sheetBar();
      }
      if (focus && !focus.isConnected) {
        var again = [].find.call(document.querySelectorAll("[data-open],[data-go]"), function(b){ return (open && b.dataset.open === open) || (goTo && b.dataset.go === goTo); });
        if (again) again.focus({ preventScroll:true });
      }
    }).catch(function(){});
  }, 60 * 1000);

  // ---------- kiosk idle reset ----------
  var idleTimer;
  function reset(){
    $("search").blur(); $("search").value = "";
    $("sort").value = sortBy = "dex";
    go("#/", true);
    window.scrollTo(0, 0);
  }
  function bump(){
    clearTimeout(idleTimer);
    idleTimer = setTimeout(reset, (settings.kioskIdleSeconds || 90) * 1000);
  }
  // capture: the list and the design scroll inside their own panes
  ["pointerdown","keydown","scroll","touchstart"].forEach(function(ev){ document.addEventListener(ev, bump, { passive:true, capture:true }); });
  bump();
})();
