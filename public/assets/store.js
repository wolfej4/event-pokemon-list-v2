(function(){
  "use strict";
  var $ = function(id){ return document.getElementById(id); };
  var KIOSK_KEY = "n3dcat-kiosk";

  var designs = [], bySlug = {}, settings = {}, loaded = false;
  var view = { kind:"start", value:"" }, sortBy = "dex";
  var shown = [], currentSlug = null; // list order, for stepping through designs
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
    ? { title:"Here today", some:"here today", count:"here now", line:"you can take home now" }
    : { title:"In stock", some:"in stock", count:"in stock", line:"ready now, no wait for printing" };

  var TYPE_COLORS = {
    grass:"#5FB65B", fire:"#EC8A3A", water:"#4F93DE", electric:"#EDC92F", psychic:"#E4648F", normal:"#A3A8A3",
    bug:"#9DBB36", poison:"#9A55A8", ground:"#CBA35A", flying:"#8AA5E8", rock:"#B5A055", ghost:"#6B5498",
    ice:"#74CFCF", fighting:"#C24F46", fairy:"#E78FCA", dragon:"#6D5BE0", dark:"#64554B", steel:"#8A99A9"
  };
  var REGIONS = ["Kanto", "Johto", "Hoenn", "Sinnoh", "Unova", "Kalos", "Alola", "Galar", "Paldea"];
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

  // ---------- stock (from Stockroom; d.stock is null for designs it doesn't track) ----------
  function inStock(d, version){ return !!d.stock && d.stock[version] > 0; }
  function anyInStock(d){ return inStock(d, "regular") || inStock(d, "shiny") || (!!d.keychain && inStock(d, "keychain")); }
  function stockBadge(d){ // on a list item
    if (!d.stock) return "";
    var on = "";
    if (keychainView()) {
      if (!("keychain" in d.stock)) return "";
      on = inStock(d, "keychain") ? WORDS.title : "";
    } else if (inStock(d, "regular")) on = WORDS.title;
    else if (inStock(d, "shiny")) on = "Shiny " + WORDS.some;
    else if (d.keychain && inStock(d, "keychain")) on = "Keychain " + WORDS.some;
    return on ? '<span class="stock in">' + on + '</span>' : '<span class="stock">Made to order</span>';
  }
  function stockTag(d, version){ // in the design view
    if (!d.stock) return "";
    if (version === "large") return '<span class="stock">Made to order</span>'; // Stockroom doesn't count this size
    if (!(version in d.stock)) return "";
    return d.stock[version] > 0 ? '<span class="stock in">' + d.stock[version] + " " + WORDS.count + '</span>' : '<span class="stock">Made to order</span>';
  }

  // ---------- where we are, kept in the URL so the phone's Back button works ----------
  // #/  #/stock  #/type/fire  #/region/Kanto  #/category/standard  #/keychains  #/all  #/search/eevee
  // and any list followed by /design/<slug>
  function decode(s){ try { return decodeURIComponent(s); } catch(e){ return s; } }
  function parse(hash){
    var m = /^#\/(.*?)(?:\/design\/([^/]+))?$/.exec(hash || ""), parts = m ? m[1].split("/") : [""];
    var kind = parts[0], value = decode(parts.slice(1).join("/")), slug = m && m[2] ? decode(m[2]) : null;
    var ok = { stock:1, keychains:1, all:1 }[kind] ||
      (kind === "type" && TYPE_COLORS.hasOwnProperty(value)) ||
      (kind === "region" && REGIONS.indexOf(value) > -1) ||
      (kind === "category" && CATEGORIES.hasOwnProperty(value)) || (kind === "search" && value);
    if (!ok) return { view:{ kind:"start", value:"" }, slug:null };
    return { view:{ kind:kind, value:value }, slug: bySlug.hasOwnProperty(slug) ? slug : null };
  }
  function hashOf(v, slug){
    if (v.kind === "start") return "#/";
    return "#/" + v.kind + (v.value ? "/" + encodeURIComponent(v.value) : "") + (slug ? "/design/" + encodeURIComponent(slug) : "");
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
      showBeside(at.slug || shown[0] || null);
    } else if (at.slug) openSheet(at.slug);
    else closeSheet();
  }

  function keychainView(){ return view.kind === "keychains"; }
  function matches(d){
    switch (view.kind) {
      case "stock": return anyInStock(d);
      case "keychains": return !!d.keychain;
      case "type": return typesOf(d).indexOf(view.value) > -1;
      case "region": return regionOf(d) === view.value;
      case "category": return d.category === view.value;
      case "search":
        var p = d.pokemon || {};
        var hay = fold([d.title, d.slug, p.name, p.pokedex_number ? "#" + p.pokedex_number : "", typesOf(d).join(" "), regionOf(d),
          CATEGORIES[d.category], d.keychain ? "keychain keychains" : ""].join(" "));
        return fold(view.value).split(/\s+/).every(function(w){ return hay.indexOf(w) > -1; });
      default: return true;
    }
  }
  function titleOf(v){
    return { start:"Find your Pokémon", stock:WORDS.title, keychains:"Keychains", all:"Every design", search:"Search",
      type:cap(v.value) + " type", region:v.value, category:CATEGORIES[v.value] }[v.kind];
  }

  // ---------- sort ----------
  function byName(a, b){ return (a.title || "").localeCompare(b.title || "", undefined, { numeric:true, sensitivity:"base" }); }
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
    var start = view.kind === "start", color = view.kind === "type" ? colorStyle(TYPE_COLORS[view.value]) : view.kind === "stock" ? { c:"#1C7C45", k:"#FFFFFF" } : null;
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
  function drawStart(){
    var h = "", stocked = designs.filter(anyInStock), ranked = designs.slice().sort(SORTS.dex);
    if (stocked.length) {
      var pics = stocked.filter(function(d){ return d.sprite; }), every = Math.max(1, Math.floor(pics.length / 5));
      pics = pics.filter(function(d, i){ return i % every === 0; }).slice(0, 5);
      h += '<button type="button" class="today" data-go="#/stock"><span><b>' + WORDS.title + '</b>' + plural(stocked.length, "design") + " " + WORDS.line + '</span>' +
        '<span class="balls">' + pics.map(spriteImg).join("") + '</span></button>';
    }
    var or = stocked.length ? "Or pick" : "Pick";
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
    var kc = designs.filter(function(d){ return d.keychain; }).length; // keychains off: no button
    if (kc) h += pill({ kind:"keychains", value:"" }, "Keychains", kc);
    $("start").innerHTML = h + pill({ kind:"all", value:"" }, "Every design", designs.length) + '</div>';
  }

  // "Bulbasaur Keychain": the keychain is the Pokémon, not the ball design
  function keychainName(d){ return (d.pokemon && d.pokemon.name ? nameOf(d.slug) : d.title) + " Keychain"; }
  function photoHtml(d, lazy){
    return d.image_url ? '<img' + (lazy ? ' loading="lazy" alt=""' : ' alt="' + esc(d.title) + '"') + ' src="' + esc(safeSrc(d.image_url)) + '">' : '<span class="no-photo">Photo coming soon</span>';
  }
  function drawList(){
    var kc = keychainView(), list = designs.filter(matches).sort(SORTS[sortBy] || SORTS.dex);
    shown = list.map(function(d){ return d.slug; });
    $("count").textContent = plural(list.length, kc ? "keychain" : "design");
    $("grid").innerHTML = list.map(function(d){
      return '<button type="button" class="item" data-open="' + esc(d.slug) + '"><span class="thumb">' + photoHtml(d, true) + (d.is_extra ? '<span class="limited">Limited</span>' : '') + '</span>' +
        '<b>' + esc(kc ? keychainName(d) : d.title) + '</b>' +
        '<span class="price">' + money(kc ? d.keychain.price : d.price) + '</span>' + stockBadge(d) + '</button>';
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
  function familyHtml(d){
    if (!d.family) return "";
    var stages = [];
    (function walk(nodes, depth){
      nodes.forEach(function(n){ (stages[depth] = stages[depth] || []).push(n.slug); walk(n.to, depth + 1); });
    })(d.family, 0);
    return '<div><h3>Evolution family</h3><div class="fam">' + stages.map(function(stage){
      return stage.map(function(slug){
        var m = bySlug[slug], src = m ? safeSrc(m.sprite || m.image_url) : "";
        var inner = (src ? '<img alt="" src="' + esc(src) + '">' : '') + '<span>' + esc(nameOf(slug)) + '</span>';
        return slug === d.slug ? '<span class="mon me" aria-current="true">' + inner + '</span>'
          : '<button type="button" class="mon" data-open="' + esc(slug) + '">' + inner + '</button>';
      }).join("");
    }).join('<span class="arr" aria-hidden="true">\u2192</span>') + '</div></div>';
  }

  // ---------- one design ----------
  function detailHtml(d, titleId){
    var p = d.pokemon || {}, types = typesOf(d).map(cap);
    var sub = [p.pokedex_number ? "No. " + p.pokedex_number : "", types.length ? types.join(" and ") + " type" : ""].filter(Boolean).join(", ") || CATEGORIES[d.category] || "";
    var versions = [["regular", "Regular", d.price]];
    if (d.shiny_price) versions.push(["shiny", "Shiny", d.shiny_price]);
    if (d.large_price) versions.push(["large", "Large", d.large_price]);
    if (d.keychain) versions[keychainView() ? "unshift" : "push"](["keychain", "Keychain", d.keychain.price, "Flat with a hoop, 4\u20135 cm"]);
    var h = '<div class="photo">' + photoHtml(d) + '</div><div class="info"><div><h2 id="' + titleId + '">' + esc(d.title) + '</h2>' + (sub ? '<p class="sub">' + esc(sub) + '</p>' : '') + '</div>';
    h += '<ul class="versions">' + versions.map(function(v){
      return '<li><b>' + v[1] + (v[3] ? '<small>' + v[3] + '</small>' : '') + '</b>' + stockTag(d, v[0]) + '<span class="price">' + money(v[2]) + '</span></li>';
    }).join("") + '</ul>';
    if (!kiosk && safeUrl(d.shop_url)) h += '<a class="btn primary buy" href="' + esc(d.shop_url) + '" target="_blank" rel="noopener">Buy online</a>';
    h += familyHtml(d);
    var made = [d.print_time ? "Takes " + esc(d.print_time) + " to print" : "", d.total_weight_grams ? "weighs " + Math.round(d.total_weight_grams) + " g" : ""].filter(Boolean).join(" and ");
    var filaments = (d.filaments || []).map(function(f){
      return '<li><span class="swatch" style="background:' + safeColor(f.hex_color) + '"></span><span>' + esc(f.color) + (f.series ? ' <small>' + esc(f.series) + '</small>' : '') + '</span>' +
        '<span>' + (f.weight_grams ? Math.round(f.weight_grams) + " g" : "") + '</span></li>';
    }).join("");
    if (p.description || made || filaments) h += '<details class="about"><summary>About this print</summary>' +
      (p.description ? '<p>' + esc(p.description) + '</p>' : '') + (made ? '<p>' + cap(made) + '.</p>' : '') +
      (filaments ? '<ul class="filaments">' + filaments + '</ul>' : '') + '</details>';
    return h + '</div>';
  }

  function showBeside(slug){
    var changed = slug !== currentSlug || !$("side").innerHTML;
    currentSlug = slug;
    [].forEach.call($("grid").querySelectorAll(".item"), function(b){
      if (b.dataset.open === slug) b.setAttribute("aria-current", "true"); else b.removeAttribute("aria-current");
    });
    if (!slug) { $("side").innerHTML = ""; return; }
    if (changed) { $("side").innerHTML = detailHtml(bySlug[slug], "side-title"); $("side").scrollTop = 0; }
  }

  function sheetBar(){
    var i = shown.indexOf(currentSlug), n = shown.length;
    return (i > -1 && n > 1 ? '<button type="button" class="step" data-step="-1" aria-label="Previous design"' + (i === 0 ? " disabled" : "") + '>\u2039</button>' +
      '<span class="pos">' + (i + 1) + ' of ' + n + '</span>' +
      '<button type="button" class="step" data-step="1" aria-label="Next design"' + (i === n - 1 ? " disabled" : "") + '>\u203a</button>' : '') +
      '<button type="button" class="close" data-close>Close</button>';
  }
  function openSheet(slug){
    var was = $("sheet").hidden ? null : currentSlug, body = $("sheet-body"), bar = $("sheet-bar");
    if (was === slug) return;
    var dir = was ? (shown.indexOf(slug) < shown.indexOf(was) ? -1 : 1) : 0;
    var step = document.activeElement && document.activeElement.dataset.step;
    currentSlug = slug;
    body.innerHTML = detailHtml(bySlug[slug], "sheet-title");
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
    var i = shown.indexOf(slug);
    if (i > -1) [shown[i - 1], shown[i + 1]].forEach(function(s){ if (s && bySlug[s].image_url) new Image().src = safeSrc(bySlug[s].image_url); });
  }
  function closeSheet(){
    if ($("sheet").hidden) return;
    $("sheet").hidden = true;
    document.body.style.overflow = "";
    [$("head"), $("results"), $("site-footer")].forEach(function(el){ el.inert = false; });
    currentSlug = null;
    if (lastFocus && lastFocus.isConnected) lastFocus.focus({ preventScroll:true });
  }

  // On a phone, opening a design is a step Back can undo. Moving between
  // designs isn't, so Back never has to walk through each one.
  function openDesign(slug){
    var sheetOpen = !$("sheet").hidden;
    go(hashOf(view, slug), split() || sheetOpen, split() ? null : sheetOpen ? history.state : { sheet:true });
  }
  function leaveSheet(){
    if (history.state && history.state.sheet) history.back();
    else go(hashOf(view), true);
  }
  function step(dir){
    var next = shown[shown.indexOf(currentSlug) + dir];
    if (shown.indexOf(currentSlug) < 0 || !next) return;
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
      if (currentSlug && view.kind !== "start") {
        var y = box.scrollTop, about = box.querySelector(".about"), wasOpen = about && about.open;
        box.innerHTML = detailHtml(bySlug[currentSlug], box === $("side") ? "side-title" : "sheet-title");
        if (wasOpen) box.querySelector(".about").open = true;
        box.scrollTop = y;
        if (box === $("side")) showBeside(currentSlug); else $("sheet-bar").innerHTML = sheetBar();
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
