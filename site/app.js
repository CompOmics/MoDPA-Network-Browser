/* MoDPA network browser: user interface. Data model: model.js. File exports: export.js. */
(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const M = window.MoDPA, D = M && M.D;
  if (!D) {
    $("welcome").innerHTML = "<h1>No data</h1><p>site/data/modpa-data.js is missing. Run scripts/build_data.py.</p>";
    return;
  }
  const X = M.exp;
  const { N, E, adj, other, byProt, byMod, byCl, MODSTYLE, MOD_ORDER, modName, gene, protLabel, siteLabel, fullLabel } = M;

  const fmtScore = (s) => s.toFixed(3);
  const fmtQ = (q) => (q < 0.001 ? q.toExponential(1) : q.toPrecision(2));
  const fmtInt = (n) => n.toLocaleString("en-US");
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const DOI_URL = "https://doi.org/" + D.meta.doi;

  // ---------------------------------------------------------------- colors and theme
  const HUES = [...new Set(MOD_ORDER.map((m) => MODSTYLE[m].v))];
  let COLORS = {};
  function readColors() {
    const cs = getComputedStyle(document.documentElement);
    const get = (v) => cs.getPropertyValue(v).trim();
    COLORS = {
      edge: get("--edge"), edgeHi: get("--edge-hi"), text: get("--text-primary"),
      textMuted: get("--text-secondary"), surface: get("--surface-0"), surface1: get("--surface-1"),
      compound: get("--compound"), compoundBorder: get("--compound-border"), accent: get("--accent"),
      hue: HUES.map(get),
    };
    for (const m of MOD_ORDER) COLORS[m] = get(MODSTYLE[m].v);
  }
  const modColor = (m) => COLORS[m] || "#888";
  const dot = (m) => `<span class="dot" style="background:${modColor(m)}"></span>`;

  // ---------------------------------------------------------------- state
  const T_MIN = Math.floor(D.meta.minScore * 100) / 100;
  const DEF = { t: T_MIN, shell: true, max: 300, group: true, labels: true, pep: true, intra: true, level: "site", labelBy: "gene" };
  const state = Object.assign({ query: null, hidden: new Set(), selected: null, tab: "network", page: "" }, DEF);
  const opts = () => ({ t: state.t, shell: state.shell, max: state.max, hidden: state.hidden, pep: state.pep, intra: state.intra });
  let view = null, cy = null, netHash = "";

  // ---------------------------------------------------------------- search box
  const input = $("search"), list = $("suggest");
  let items = [], active = -1;
  function renderSuggest() {
    items = M.suggestions(input.value);
    active = items.length ? 0 : -1;
    list.innerHTML = items.map((s, k) =>
      `<li role="option" data-k="${k}" aria-selected="${k === active}"><span class="kind">${s.kind}</span>` +
      `<span>${esc(s.label)}</span><span class="sub">${esc(s.sub)}</span></li>`).join("");
    list.hidden = !items.length;
  }
  function choose(q) {
    list.hidden = true;
    if (!q) return;
    input.blur();
    openQuery(q);
  }
  input.addEventListener("input", renderSuggest);
  input.addEventListener("focus", () => input.value && renderSuggest());
  input.addEventListener("blur", () => setTimeout(() => (list.hidden = true), 150));
  input.addEventListener("keydown", (ev) => {
    if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
      if (!items.length) return;
      ev.preventDefault();
      active = (active + (ev.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
      [...list.children].forEach((li, k) => li.setAttribute("aria-selected", k === active));
      list.children[active].scrollIntoView({ block: "nearest" });
    } else if (ev.key === "Enter") {
      ev.preventDefault();
      const q = M.parseQuery(input.value) || (items[active] && items[active].q);
      if (q) choose(q);
      else if (input.value.trim()) toast(`"${input.value.trim()}" is not in the network.`);
    } else if (ev.key === "Escape") {
      list.hidden = true;
    }
  });
  list.addEventListener("mousedown", (ev) => {
    const li = ev.target.closest("li");
    if (li) { ev.preventDefault(); choose(items[+li.dataset.k].q); }
  });

  // ---------------------------------------------------------------- query text
  function queryText(q) {
    if (q.type === "protein") return q.accs.map(gene).join(", ");
    if (q.type === "site") return `${gene(N[q.i].acc)} ${N[q.i].res}${N[q.i].pos}`;
    return q.type === "mod" ? modName(q.mod) : `cluster ${q.cl}`;
  }
  function queryTitle(q) {
    if (q.type === "protein" && q.accs.length === 1) {
      const p = D.proteins[q.accs[0]];
      return `${esc(p[0])}<small>${q.accs[0]} · ${esc(p[1])}</small>`;
    }
    if (q.type === "protein") return `${esc(q.accs.slice(0, 6).map(gene).join(", "))}${q.accs.length > 6 ? ", …" : ""}<small>${q.accs.length} proteins</small>`;
    if (q.type === "site") { const n = N[q.i]; return `${esc(fullLabel(n))}<small>${n.id} · ${esc(modName(n.mod))}</small>`; }
    if (q.type === "mod") return `${esc(modName(q.mod))}<small>Unimod ${q.mod} · all sites</small>`;
    return `Cluster ${q.cl}<small>Leiden cluster · ${byCl.get(q.cl).length} sites</small>`;
  }
  function fileStem() {
    const q = state.query;
    const name = q.type === "protein" ? q.accs.slice(0, 4).map(gene).join("-") + (q.accs.length > 4 ? "-etc" : "")
      : q.type === "site" ? `${gene(N[q.i].acc)}-${N[q.i].res}${N[q.i].pos}-${MODSTYLE[N[q.i].mod].short}`
      : q.type === "mod" ? modName(q.mod) : "cluster" + q.cl;
    return "modpa_" + name.replace(/[^\w.-]+/g, "") + (state.t > T_MIN ? `_score${state.t.toFixed(2)}` : "");
  }
  function describeView() {
    return `MoDPA network ${D.meta.version}. Query: ${queryText(state.query)}. Cosine similarity >= ${state.t.toFixed(2)}. ` +
      `${view.nodes.size} PTM sites, ${view.edges.length} associations. Data license: CC BY 4.0. ${DOI_URL}`;
  }

  // ---------------------------------------------------------------- cytoscape
  const hasCy = typeof cytoscape !== "undefined";
  const hasFcose = hasCy && typeof cytoscapeFcose !== "undefined";
  if (hasFcose) cytoscape.use(cytoscapeFcose);

  function cyStyle() {
    const pie = { "pie-size": "100%" };
    HUES.forEach((h, k) => {
      pie[`pie-${k + 1}-background-color`] = COLORS.hue[k];
      pie[`pie-${k + 1}-background-size`] = `data(h${k})`;
    });
    return [
      { selector: "node", style: {
        "background-color": "data(color)", width: 18, height: 18,
        "border-width": 1.5, "border-color": COLORS.surface1,
        label: state.labels ? "data(label)" : "", "font-size": 9, color: COLORS.text,
        "text-valign": "bottom", "text-margin-y": 2,
        "text-outline-color": COLORS.surface, "text-outline-width": 2, "min-zoomed-font-size": 6,
      } },
      { selector: "node.seed", style: { width: 24, height: 24, "border-width": 2.5, "border-color": COLORS.text } },
      // Protein view: one node per protein, drawn as a pie of the modifications of its sites.
      { selector: "node.prot", style: Object.assign({ width: "data(size)", height: "data(size)", "font-size": 10 }, pie) },
      { selector: ":parent", style: {
        "background-color": COLORS.compound, "background-opacity": 1, "border-width": 1,
        "border-color": COLORS.compoundBorder, shape: "round-rectangle", padding: 10,
        label: "data(label)", "font-size": 11, "font-weight": 600, color: COLORS.textMuted,
        "text-valign": "top", "text-halign": "center", "text-margin-y": -2, "text-outline-width": 0,
      } },
      { selector: "edge", style: {
        width: `mapData(s, ${T_MIN}, 1, 0.8, 5)`, "line-color": COLORS.edge, opacity: 0.75, "curve-style": "haystack",
      } },
      { selector: "edge.pep", style: { "line-style": "dashed", "curve-style": "straight" } },
      { selector: ".faded", style: { opacity: 0.12 } },
      { selector: "edge.hl", style: { "line-color": COLORS.edgeHi, opacity: 1 } },
      { selector: "node:selected", style: { "border-color": COLORS.accent, "border-width": 4 } },
      { selector: "edge:selected", style: { "line-color": COLORS.accent, opacity: 1 } },
    ];
  }

  // fcose packs protein boxes poorly in large views, leaving empty boxes behind; group small views only.
  const GROUP_MAX = 200;
  const groupingOn = (v) => state.group && v.nodes.size <= GROUP_MAX;

  // Proteins of a view and the associations between them: the data behind the protein view.
  function aggregate(v) {
    const groups = new Map(), pairs = new Map();
    for (const i of v.nodes) {
      const acc = N[i].acc;
      if (!groups.has(acc)) groups.set(acc, { acc, sites: [], seed: false, intra: 0 });
      const g = groups.get(acc);
      g.sites.push(i);
      if (v.seeds.has(i)) g.seed = true;
    }
    for (const e of v.edges) { // strongest first, so edges[0] of a pair is its best association
      const a = N[e.a].acc, b = N[e.b].acc;
      if (a === b) { groups.get(a).intra++; continue; }
      const key = a < b ? `${a}|${b}` : `${b}|${a}`;
      if (!pairs.has(key)) pairs.set(key, { key, a: a < b ? a : b, b: a < b ? b : a, edges: [] });
      pairs.get(key).edges.push(e);
    }
    return { groups, pairs };
  }

  function siteElements(v) {
    const els = [], parents = new Set();
    for (const i of v.nodes) {
      const n = N[i];
      const grouped = groupingOn(v) && v.prot.groups.get(n.acc).sites.length > 1;
      if (grouped && !parents.has(n.acc)) {
        parents.add(n.acc);
        els.push({ data: { id: "p:" + n.acc, label: protLabel(n.acc) } });
      }
      els.push({
        data: { id: "n" + i, idx: i, color: modColor(n.mod), label: grouped ? siteLabel(n) : fullLabel(n),
          parent: grouped ? "p:" + n.acc : undefined },
        classes: v.seeds.has(i) ? "seed" : "",
      });
    }
    for (const e of v.edges) {
      els.push({ data: { id: "e" + e.k, source: "n" + e.a, target: "n" + e.b, s: e.s }, classes: e.pep ? "pep" : "" });
    }
    return els;
  }
  function proteinElements(v) {
    const els = [];
    for (const g of v.prot.groups.values()) {
      const data = { id: "P:" + g.acc, label: protLabel(g.acc), color: COLORS.surface1,
        size: Math.min(56, 22 + 6 * Math.sqrt(g.sites.length - 1)) };
      HUES.forEach((h, k) => {
        data["h" + k] = (100 * g.sites.filter((i) => MODSTYLE[N[i].mod].v === h).length) / g.sites.length;
      });
      els.push({ data, classes: g.seed ? "prot seed" : "prot" });
    }
    for (const p of v.prot.pairs.values()) {
      els.push({ data: { id: "PE:" + p.key, source: "P:" + p.a, target: "P:" + p.b, s: p.edges[0].s } });
    }
    return els;
  }

  function layoutOpts(n) {
    if (hasFcose) {
      return { name: "fcose", quality: n > 400 ? "draft" : "default", randomize: true, animate: false,
        nodeRepulsion: 6000, idealEdgeLength: 55, edgeElasticity: 0.3, nestingFactor: 0.4,
        nodeSeparation: 60, nodeDimensionsIncludeLabels: true, numIter: 4000, packComponents: true,
        tilingPaddingVertical: 20, tilingPaddingHorizontal: 20, fit: true, padding: 30 };
    }
    return { name: "cose", animate: false, fit: true, padding: 30, nodeRepulsion: 8000 };
  }
  // Fit, but never zoom past 1.4x: a five-node view should not fill the screen with giant nodes.
  function fitView() {
    if (!cy) return;
    cy.resize();
    cy.fit(undefined, 30);
    if (cy.zoom() > 1.4) { cy.zoom(1.4); cy.center(); }
  }
  function runLayout() {
    const l = cy.layout(layoutOpts(cy.nodes().length));
    l.one("layoutstop", fitView);
    l.run();
  }

  function render(push) {
    if (!state.query || !hasCy) return;
    M.labelBy = state.labelBy;
    view = M.buildView(state.query, opts());
    view.prot = aggregate(view);
    if (state.level === "site" && state.group && view.nodes.size > GROUP_MAX) view.notes.push(`Protein grouping is off above ${GROUP_MAX} sites.`);
    $("welcome").hidden = true;
    $("viewbar").hidden = false;
    $("tooltip").hidden = true; // the element under the pointer is about to be replaced
    if (!cy) {
      cy = cytoscape({ container: $("cy"), elements: [], style: cyStyle(), wheelSensitivity: 0.25,
        minZoom: 0.05, maxZoom: 4, boxSelectionEnabled: false });
      bindCy();
    }
    const els = state.level === "protein" ? proteinElements(view) : siteElements(view);
    cy.batch(() => { cy.elements().remove(); cy.add(els); });
    cy.style(cyStyle());
    // Track and notice change the canvas height, so draw them before the layout fits the view.
    renderTitle(); renderNotice(); renderTrack();
    cy.resize();
    runLayout();
    if (!selectionValid(state.selected)) state.selected = null;
    if (state.selected) cy.getElementById(state.selected).select();
    renderLegend(); renderDetails(); renderTable(); writeHash(push);
  }

  function selectionValid(id) {
    if (!id || !view) return false;
    if (id.startsWith("PE:")) return state.level === "protein" && view.prot.pairs.has(id.slice(3));
    if (id.startsWith("P:")) return state.level === "protein" && view.prot.groups.has(id.slice(2));
    if (id[0] === "n") return view.nodes.has(+id.slice(1));
    return view.edges.includes(E[+id.slice(1)]);
  }
  function select(id) {
    state.selected = id;
    if (cy) { cy.elements().unselect(); if (id) cy.getElementById(id).select(); }
    renderDetails();
    for (const tr of document.querySelectorAll("#tableview tr.sel")) tr.classList.remove("sel");
    for (const tr of document.querySelectorAll("#tableview tr[data-sel]")) if (tr.dataset.sel === id) tr.classList.add("sel");
  }

  function bindCy() {
    const tip = $("tooltip");
    cy.on("mouseover", "node, edge", (ev) => {
      const el = ev.target;
      if (el.isParent()) return;
      tip.innerHTML = tipHtml(el.id());
      tip.hidden = false;
      if (el.isNode()) {
        const nb = el.closedNeighborhood();
        cy.elements().not(nb).not(el.ancestors()).not(nb.ancestors()).addClass("faded");
        el.connectedEdges().addClass("hl");
        highlightTrack(el.data("idx"));
      }
    });
    cy.on("mousemove", (ev) => {
      if (tip.hidden) return;
      const r = $("cy").getBoundingClientRect(), s = $("cy").closest(".stage").getBoundingClientRect();
      const x = ev.renderedPosition.x + r.left - s.left + 14, y = ev.renderedPosition.y + r.top - s.top + 14;
      tip.style.left = Math.max(4, Math.min(x, s.width - tip.offsetWidth - 8)) + "px";
      tip.style.top = Math.max(4, Math.min(y, s.height - tip.offsetHeight - 8)) + "px";
    });
    cy.on("mouseout", "node, edge", () => {
      tip.hidden = true;
      cy.elements().removeClass("faded hl");
      highlightTrack(null);
    });
    cy.on("tap", (ev) => {
      if (ev.target === cy) { select(null); return; }
      if (!ev.target.isParent()) select(ev.target.id());
    });
    cy.on("dbltap", "node", (ev) => {
      const id = ev.target.id();
      if (id.startsWith("P:")) openQuery({ type: "protein", accs: [id.slice(2)] });
      else if (!ev.target.isParent()) openQuery({ type: "protein", accs: [N[ev.target.data("idx")].acc] });
    });
  }

  function tipHtml(id) {
    if (id.startsWith("PE:")) {
      const p = view.prot.pairs.get(id.slice(3));
      return `<b>${esc(protLabel(p.a))} – ${esc(protLabel(p.b))}</b><br>${p.edges.length} associated site pair${p.edges.length > 1 ? "s" : ""}` +
        ` · best score ${fmtScore(p.edges[0].s)}`;
    }
    if (id.startsWith("P:")) {
      const g = view.prot.groups.get(id.slice(2));
      return `<b>${esc(protLabel(g.acc))}</b><br>${esc(D.proteins[g.acc][1] || g.acc)}<br>` +
        `<span class="muted">${g.sites.length} site${g.sites.length > 1 ? "s" : ""} in view: ` +
        M.composition(g.sites).map(([m, c]) => `${c} ${esc(modName(m))}`).join(", ") + `</span>`;
    }
    if (id[0] === "n") {
      const n = N[+id.slice(1)];
      return `<b>${esc(fullLabel(n))}</b><br>${esc(D.proteins[n.acc][1] || n.acc)}<br>` +
        `${dot(n.mod)}${esc(modName(n.mod))} on ${n.res}${n.pos}` +
        `<br><span class="muted">${n.acc} · cluster ${n.cl} · ${M.degree(n.i, opts())} edges ≥ ${state.t.toFixed(2)}</span>`;
    }
    const e = E[+id.slice(1)];
    return `<b>${esc(fullLabel(N[e.a]))} – ${esc(fullLabel(N[e.b]))}</b><br>score ${fmtScore(e.s)} · q ${fmtQ(e.q)}` +
      (e.pep ? `<br><span class="muted">sites fit on one tryptic peptide</span>` : "");
  }

  // ---------------------------------------------------------------- title, notice, legend, histogram
  function renderTitle() {
    $("view-title").innerHTML = queryTitle(state.query) +
      `<small class="counts">${view.nodes.size} sites · ${view.edges.length} edges · ${view.prot.groups.size} proteins in view</small>`;
  }
  function renderNotice() {
    const notes = view.notes.slice();
    if (view.nodes.size && !view.edges.length) notes.push("No associations at these settings. Lower the score threshold or switch the edge filters back on.");
    if (!view.nodes.size) notes.push("No sites to show. Check the modification filter.");
    $("notice").textContent = notes.join(" ");
    $("notice").hidden = !notes.length;
  }

  function renderLegend() {
    const counts = new Map(view ? M.composition(view.nodes) : []);
    $("legend").innerHTML = MOD_ORDER.filter((m) => byMod.has(m)).map((m) =>
      `<li><button type="button" data-mod="${m}" aria-pressed="${!state.hidden.has(m)}" title="Hide or show ${esc(modName(m))}">` +
      `<span class="swatch" style="background:${modColor(m)}"></span><span class="name">${esc(modName(m))}</span>` +
      `<span class="count">${fmtInt(view ? counts.get(m) || 0 : byMod.get(m).length)}</span></button></li>`).join("");
  }
  function modsChanged() { state.query ? render(false) : renderLegend(); }
  $("legend").addEventListener("click", (ev) => {
    const b = ev.target.closest("button");
    if (!b) return;
    const m = +b.dataset.mod;
    state.hidden.has(m) ? state.hidden.delete(m) : state.hidden.add(m);
    modsChanged();
  });
  $("mods-all").addEventListener("click", () => { state.hidden.clear(); modsChanged(); });
  $("mods-none").addEventListener("click", () => { for (const m of MOD_ORDER) state.hidden.add(m); modsChanged(); });

  // Score distribution of all edges, above the slider. Bars at or above the threshold are highlighted.
  const HBIN = 0.02, HN = Math.round((1 - T_MIN) / HBIN + 0.49);
  const hist = new Array(HN).fill(0);
  for (const e of E) hist[Math.min(HN - 1, Math.floor((e.s - T_MIN) / HBIN + 1e-9))]++;
  function renderHist() {
    const W = 218, H = 34, base = 32, top = Math.max(...hist), bw = W / HN;
    let svg = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">`;
    hist.forEach((c, k) => {
      const lo = T_MIN + k * HBIN, h = c ? Math.max(1.5, (c / top) * base) : 0;
      svg += `<rect class="${lo + HBIN > state.t + 1e-9 ? "on" : ""}" x="${(k * bw + 1).toFixed(1)}" y="${(base - h).toFixed(1)}" width="${(bw - 2).toFixed(1)}" height="${h.toFixed(1)}" rx="1.5">` +
        `<title>${lo.toFixed(2)} to ${Math.min(1, lo + HBIN).toFixed(2)}: ${fmtInt(c)} edges</title></rect>`;
    });
    // The bars stretch with the panel; the axis labels are HTML so that they do not.
    $("hist").innerHTML = svg + `</svg><div class="hist-axis"><span>${T_MIN.toFixed(2)}</span><span>1.00</span></div>`;
  }
  function updateScoreHint() {
    const n = E.filter((e) => e.s >= state.t).length;
    $("score-hint").textContent = `Cosine similarity. ${fmtInt(n)} of ${fmtInt(E.length)} edges pass.`;
    renderHist();
  }

  // ---------------------------------------------------------------- protein track
  // Every site of the protein in the network, as a lollipop on the sequence axis.
  function trackAcc() {
    const q = state.query;
    return q.type === "protein" && q.accs.length === 1 ? q.accs[0] : q.type === "site" ? N[q.i].acc : null;
  }
  function renderTrack() {
    const box = $("track");
    const acc = trackAcc();
    if (!acc) { box.hidden = true; return; }
    const len0 = D.proteins[acc][2];
    const sites = byProt.get(acc);
    const len = Math.max(len0, ...sites.map((i) => N[i].pos));
    const W = Math.max(400, box.clientWidth || $("cy").clientWidth - 24), H = 74, L = 16, R = 22, base = 54;
    const x = (p) => L + ((p - 1) / Math.max(1, len - 1)) * (W - L - R);
    const stack = new Map();
    let svg = `<svg viewBox="0 0 ${W} ${H}" height="${H}" role="img" aria-label="${esc(gene(acc))} sites along the sequence">`;
    svg += `<rect x="${L}" y="${base - 3}" width="${W - L - R}" height="6" rx="3" fill="${COLORS.compound}" stroke="${COLORS.compoundBorder}"/>`;
    for (const t of niceTicks(len)) svg += `<text x="${x(t)}" y="${H - 2}" text-anchor="middle">${t}</text>`;
    let lastLabel = -Infinity;
    for (const i of sites) {
      const n = N[i];
      const lvl = stack.get(n.pos) || 0;
      stack.set(n.pos, lvl + 1);
      const cy0 = base - 20 - lvl * 11, xx = x(n.pos);
      const inView = view.nodes.has(i), labeled = lvl === 0 && xx - lastLabel >= 34;
      svg += `<g class="lolli${inView ? "" : " dim"}" data-i="${i}" tabindex="0" role="button"><title>${esc(fullLabel(n))} · ${esc(modName(n.mod))}${inView ? "" : " (not in view)"}</title>` +
        `<line x1="${xx}" x2="${xx}" y1="${base - 3}" y2="${cy0}"/>` +
        `<circle cx="${xx}" cy="${cy0}" r="5" fill="${modColor(n.mod)}"/>` +
        (labeled ? `<text x="${xx}" y="${cy0 - 8}" text-anchor="middle">${n.res}${n.pos}</text>` : "") + `</g>`;
      if (labeled) lastLabel = xx;
    }
    box.innerHTML = svg + `</svg>`;
    box.hidden = false;
  }
  function niceTicks(len) {
    const step = [10, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000].find((s) => len / s <= 8) || 10000;
    const out = [1];
    for (let t = step; t < len; t += step) out.push(t);
    if (len - out[out.length - 1] > step / 3) out.push(len);
    return out;
  }
  function highlightTrack(i) {
    for (const g of $("track").querySelectorAll(".lolli")) g.classList.toggle("hi", +g.dataset.i === i);
  }
  const cyIdOfSite = (i) => (state.level === "protein" ? "P:" + N[i].acc : "n" + i);
  function trackActivate(ev) {
    const g = ev.target.closest(".lolli");
    if (!g || (ev.type === "keydown" && ev.key !== "Enter" && ev.key !== " ")) return;
    ev.preventDefault();
    const i = +g.dataset.i;
    if (!view.nodes.has(i)) { openQuery({ type: "site", i }); return; }
    select("n" + i);
    const el = cy.getElementById(cyIdOfSite(i));
    if (el.length) cy.animate({ center: { eles: el }, duration: 250 });
  }
  $("track").addEventListener("click", trackActivate);
  $("track").addEventListener("keydown", trackActivate);
  $("track").addEventListener("mouseover", (ev) => {
    const g = ev.target.closest(".lolli");
    if (!g || !cy) return;
    const el = cy.getElementById(cyIdOfSite(+g.dataset.i));
    if (el.length) { cy.elements().not(el.closedNeighborhood()).not(el.ancestors()).addClass("faded"); el.connectedEdges().addClass("hl"); }
  });
  $("track").addEventListener("mouseout", () => cy && cy.elements().removeClass("faded hl"));

  // ---------------------------------------------------------------- small building blocks
  function tiles(pairs) {
    return pairs.map(([label, value]) => `<div class="tile"><b>${typeof value === "number" ? fmtInt(value) : esc(value)}</b><span>${label}</span></div>`).join("");
  }
  // Thin segmented bar of the modifications of a set of sites; the list below it carries names and counts.
  function compBar(comp) {
    const total = comp.reduce((s, x) => s + x[1], 0);
    const text = comp.map(([m, c]) => `${modName(m)} ${c}`).join(", ");
    return `<span class="comp" role="img" aria-label="${esc(text)}">` + comp.map(([m, c]) =>
      `<i style="flex:${c} 1 0;background:${modColor(m)}" title="${esc(modName(m))}: ${fmtInt(c)} (${((100 * c) / total).toFixed(c / total < 0.1 ? 1 : 0)}%)"></i>`).join("") + `</span>`;
  }
  function compList(comp) {
    return `<ul class="comp-list">` + comp.map(([m, c]) => `<li>${dot(m)}${esc(modName(m))} ${fmtInt(c)}</li>`).join("") + `</ul>`;
  }
  function seqHtml(n) {
    const w = D.meta.window;
    return n.win ? `<span class="seq">${esc(n.win.slice(0, w))}<b>${esc(n.win[w])}</b>${esc(n.win.slice(w + 1))}</span>` : "";
  }
  const out = (href, text) => `<a href="${href}" target="_blank" rel="noopener">${text}</a>`;
  function extLinks(acc) {
    return `<p class="ext">` + out(`https://www.uniprot.org/uniprotkb/${acc}/entry`, "UniProt") +
      out(`https://alphafold.ebi.ac.uk/entry/${acc}`, "AlphaFold DB") +
      out(`https://www.phosphosite.org/uniprotAccAction?id=${acc}`, "PhosphoSitePlus") +
      out(`https://iomics.ugent.be/scop3p/index?protein=${acc}`, "Scop3P") +
      out(`https://string-db.org/cgi/network?identifiers=${acc}&amp;species=9606`, "STRING") + `</p>`;
  }
  const siteCell = (n) => `${dot(n.mod)}${esc(fullLabel(n))}`;

  // ---------------------------------------------------------------- sortable tables
  // spec: { cols: [{ key, label, num, get(row), html(row), cls }], rows, sort: { key, dir }, limit, attrs(row), note }
  function mountTable(el, spec) { el._spec = spec; drawTable(el); }
  function drawTable(el) {
    const sp = el._spec, col = sp.cols.find((c) => c.key === sp.sort.key) || sp.cols[0];
    const rows = sp.rows.slice().sort((a, b) => {
      const x = col.get(a), y = col.get(b);
      return (typeof x === "number" ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true })) * sp.sort.dir;
    });
    const shown = sp.limit ? rows.slice(0, sp.limit) : rows;
    el.innerHTML = (sp.note ? `<p class="hint">${sp.note}</p>` : "") + `<table class="dt"><thead><tr>` +
      sp.cols.map((c) => `<th class="${c.num ? "num" : ""}"${c.key === col.key ? ` aria-sort="${sp.sort.dir > 0 ? "ascending" : "descending"}"` : ""}>` +
        `<button type="button" data-sort="${c.key}"${c.title ? ` title="${esc(c.title)}"` : ""}>${c.label}</button></th>`).join("") +
      `</tr></thead><tbody>` +
      shown.map((r) => `<tr class="link${sp.selected && sp.selected(r) ? " sel" : ""}" ${sp.attrs(r)}>` +
        sp.cols.map((c) => `<td class="${c.num ? "num" : ""}${c.cls ? " " + c.cls : ""}">${c.html ? c.html(r) : esc(c.get(r))}</td>`).join("") + `</tr>`).join("") +
      `</tbody></table>` +
      (rows.length > shown.length ? `<p class="hint">Showing ${fmtInt(shown.length)} of ${fmtInt(rows.length)} rows, in the current sort order. The downloads hold all rows.</p>` : "") +
      (!rows.length ? `<p class="hint">Nothing to show.</p>` : "");
  }
  function sortClicked(button) {
    let el = button;
    while (el && !el._spec) el = el.parentElement;
    if (!el) return;
    const sp = el._spec, col = sp.cols.find((c) => c.key === button.dataset.sort);
    if (sp.sort.key === col.key) sp.sort.dir *= -1;
    else { sp.sort.key = col.key; sp.sort.dir = col.num ? -1 : 1; }
    drawTable(el);
  }

  // The data of the current view, as tables.
  const sorts = { edges: { key: "s", dir: -1 }, sites: { key: "view", dir: -1 }, clusters: { key: "sites", dir: -1 }, proteins: { key: "sites", dir: -1 } };
  function viewDegrees() {
    const deg = new Map();
    for (const e of view.edges) { deg.set(e.a, (deg.get(e.a) || 0) + 1); deg.set(e.b, (deg.get(e.b) || 0) + 1); }
    return deg;
  }
  function renderTable() {
    const el = $("tableview");
    for (const b of document.querySelectorAll(".viewbar [data-tab]")) b.setAttribute("aria-selected", b.dataset.tab === state.tab);
    el.hidden = state.tab === "network" || !view;
    if (el.hidden) return;
    const note = "The data behind the network view. Click a row for details; the Download menu writes the full table.";
    if (state.tab === "edges") {
      mountTable(el, { rows: view.edges, sort: sorts.edges, limit: 1000, note, attrs: (e) => `data-sel="e${e.k}"`,
        selected: (e) => state.selected === "e" + e.k,
        cols: [
          { key: "a", label: "Site A", get: (e) => fullLabel(N[e.a]), html: (e) => siteCell(N[e.a]) },
          { key: "b", label: "Site B", get: (e) => fullLabel(N[e.b]), html: (e) => siteCell(N[e.b]) },
          { key: "s", label: "Score", num: true, get: (e) => e.s, html: (e) => fmtScore(e.s), title: "Cosine similarity" },
          { key: "q", label: "q-value", num: true, get: (e) => e.q, html: (e) => fmtQ(e.q) },
          { key: "rel", label: "Same protein", get: (e) => (e.pep ? 2 : e.intra ? 1 : 0),
            html: (e) => (e.intra ? `${Math.abs(N[e.a].pos - N[e.b].pos)} residues apart${e.pep ? ' <span class="chip">same peptide</span>' : ""}` : '<span class="muted">no</span>') },
          { key: "cl", label: "Cluster", get: (e) => N[e.a].cl * 1e4 + N[e.b].cl,
            html: (e) => (N[e.a].cl === N[e.b].cl ? N[e.a].cl : `${N[e.a].cl} <span class="muted">and</span> ${N[e.b].cl}`) },
        ] });
    } else {
      const deg = viewDegrees();
      mountTable(el, { rows: [...view.nodes], sort: sorts.sites, limit: 1000, note, attrs: (i) => `data-sel="n${i}"`,
        selected: (i) => state.selected === "n" + i,
        cols: [
          { key: "site", label: "Site", get: (i) => fullLabel(N[i]), html: (i) => siteCell(N[i]) },
          { key: "name", label: "Protein", cls: "wrap", get: (i) => D.proteins[N[i].acc][1] },
          { key: "mod", label: "Modification", get: (i) => modName(N[i].mod) },
          { key: "seq", label: "Sequence window", get: (i) => N[i].win, html: (i) => seqHtml(N[i]) },
          { key: "cl", label: "Cluster", num: true, get: (i) => N[i].cl },
          { key: "view", label: "Edges in view", num: true, get: (i) => deg.get(i) || 0 },
          { key: "all", label: "Edges in network", num: true, get: (i) => adj[i].length },
          { key: "seed", label: "Matches query", get: (i) => (view.seeds.has(i) ? "yes" : "partner") },
        ] });
    }
  }
  for (const b of document.querySelectorAll(".viewbar [data-tab]")) {
    b.addEventListener("click", () => { state.tab = b.dataset.tab; renderTable(); if (state.tab === "network") fitView(); });
  }

  // ---------------------------------------------------------------- details panel
  function renderDetails() {
    const box = $("details"), s = state.selected;
    if (!view) box.innerHTML = datasetHtml();
    else if (!s) box.innerHTML = viewDetails();
    else if (s.startsWith("PE:")) box.innerHTML = pairDetails(view.prot.pairs.get(s.slice(3)));
    else if (s.startsWith("P:")) box.innerHTML = proteinDetails(view.prot.groups.get(s.slice(2)));
    else if (s[0] === "n") box.innerHTML = nodeDetails(N[+s.slice(1)]);
    else box.innerHTML = edgeDetails(E[+s.slice(1)]);
    box.parentElement.scrollTop = 0;
  }

  function partnerRows(i, limit) {
    const all = adj[i].filter((e) => M.edgeOk(e, opts()));
    if (!all.length) return `<p class="empty">No partners at these settings.</p>`;
    return `<table><thead><tr><th>Partner</th><th class="num">Score</th><th class="num">q</th></tr></thead><tbody>` +
      all.slice(0, limit).map((e) => {
        const m = N[other(e, i)];
        return `<tr class="link" data-site="${m.i}" title="Open ${esc(fullLabel(m))}"><td>${siteCell(m)}` +
          `${e.pep ? ' <span class="chip">same peptide</span>' : ""}</td>` +
          `<td class="num">${fmtScore(e.s)}</td><td class="num">${fmtQ(e.q)}</td></tr>`;
      }).join("") + `</tbody></table>` +
      (all.length > limit ? `<p class="hint">The ${limit} strongest of ${all.length} partners.</p>` : "");
  }

  function nodeDetails(n) {
    const p = D.proteins[n.acc];
    const sameSite = byProt.get(n.acc).filter((i) => N[i].pos === n.pos && i !== n.i);
    return `<h3>${esc(fullLabel(n))}</h3><p class="subtitle">${esc(p[1] || "")}</p><dl>` +
      `<dt>Protein</dt><dd>${out(`https://www.uniprot.org/uniprotkb/${n.acc}/entry`, n.acc)} · ${esc(p[0])}${p[3] ? ` (${esc(p[3])})` : ""}${p[2] ? ` · ${p[2]} aa` : ""}</dd>` +
      `<dt>Site</dt><dd>${n.res}${n.pos}</dd>` +
      `<dt>Modification</dt><dd>${dot(n.mod)}${esc(modName(n.mod))} (${out(`https://www.unimod.org/modifications_view.php?editid1=${n.mod}`, "Unimod " + n.mod)})</dd>` +
      (n.win ? `<dt>Sequence</dt><dd>${seqHtml(n)}</dd>` : "") +
      (sameSite.length ? `<dt>Same residue</dt><dd>${sameSite.map((i) => `<a href="#" data-site="${i}">${esc(modName(N[i].mod))}</a>`).join(", ")}</dd>` : "") +
      `<dt>Cluster</dt><dd><a href="#" data-cluster="${n.cl}">${n.cl}</a> (${byCl.get(n.cl).length} sites)</dd>` +
      `<dt>Node ID</dt><dd>${n.id}</dd></dl>` + extLinks(n.acc) +
      `<div class="viewbar-actions"><button type="button" data-site="${n.i}">Center on this site</button>` +
      `<button type="button" data-prot="${n.acc}">All ${esc(p[0])} sites</button></div>` +
      `<h4>Partners (score ≥ ${state.t.toFixed(2)})</h4>${partnerRows(n.i, 200)}`;
  }

  function edgeDetails(e) {
    const a = N[e.a], b = N[e.b];
    const shared = M.sharedPartners(e, opts());
    return `<h3>${esc(fullLabel(a))} – ${esc(fullLabel(b))}</h3><dl>` +
      `<dt>Score</dt><dd>${fmtScore(e.s)} <span class="muted">cosine similarity</span></dd><dt>q-value</dt><dd>${fmtQ(e.q)}</dd>` +
      `<dt>Same protein</dt><dd>${e.intra ? "yes, " + Math.abs(a.pos - b.pos) + " residues apart" : "no"}</dd>` +
      (e.intra ? `<dt>Same peptide</dt><dd>${e.pep ? "yes" : "no"}</dd>` : "") +
      `<dt>Cluster</dt><dd>${a.cl === b.cl ? `both in <a href="#" data-cluster="${a.cl}">${a.cl}</a>` : `<a href="#" data-cluster="${a.cl}">${a.cl}</a> and <a href="#" data-cluster="${b.cl}">${b.cl}</a>`}</dd>` +
      `<dt>Shared partners</dt><dd>${shared.length}</dd></dl>` +
      (e.pep ? `<p class="hint">Both sites fit on one tryptic peptide with at most ${D.meta.missedCleavages} missed cleavages, so they can be quantified from the same spectra.</p>` : "") +
      `<table><tbody>` + [a, b].map((n) => `<tr class="link" data-site="${n.i}" title="Open ${esc(fullLabel(n))}"><td>${siteCell(n)}</td><td>${esc(modName(n.mod))}</td><td>${seqHtml(n)}</td></tr>`).join("") + `</tbody></table>` +
      (shared.length ? `<h4>Sites associated with both</h4><table><thead><tr><th>Site</th><th class="num">Score A</th><th class="num">Score B</th></tr></thead><tbody>` +
        shared.slice(0, 25).map((x) => `<tr class="link" data-site="${x.j}"><td>${siteCell(N[x.j])}</td><td class="num">${fmtScore(x.sa)}</td><td class="num">${fmtScore(x.sb)}</td></tr>`).join("") +
        `</tbody></table>` + (shared.length > 25 ? `<p class="hint">The 25 strongest of ${shared.length}.</p>` : "") : "");
  }

  function proteinDetails(g) {
    const p = D.proteins[g.acc], deg = viewDegrees();
    const partners = [...view.prot.pairs.values()].filter((x) => x.a === g.acc || x.b === g.acc)
      .sort((x, y) => y.edges.length - x.edges.length || y.edges[0].s - x.edges[0].s);
    return `<h3>${esc(protLabel(g.acc))}</h3><p class="subtitle">${esc(p[1] || "")}</p><dl>` +
      `<dt>Protein</dt><dd>${out(`https://www.uniprot.org/uniprotkb/${g.acc}/entry`, g.acc)} · ${esc(p[0])}${p[2] ? ` · ${p[2]} aa` : ""}</dd>` +
      `<dt>Sites</dt><dd>${g.sites.length} in view, ${byProt.get(g.acc).length} in the network</dd>` +
      `<dt>Within protein</dt><dd>${g.intra} association${g.intra === 1 ? "" : "s"} in view</dd></dl>` +
      compBar(M.composition(g.sites)) + compList(M.composition(g.sites)) + extLinks(g.acc) +
      `<div class="viewbar-actions"><button type="button" data-prot="${g.acc}">Open ${esc(p[0])}</button></div>` +
      `<h4>Sites in view</h4><table><thead><tr><th>Site</th><th class="num">Edges in view</th></tr></thead><tbody>` +
      g.sites.map((i) => `<tr class="link" data-sel="n${i}"><td>${siteCell(N[i])}</td><td class="num">${deg.get(i) || 0}</td></tr>`).join("") + `</tbody></table>` +
      (partners.length ? `<h4>Associated proteins in view</h4><table><thead><tr><th>Protein</th><th class="num">Site pairs</th><th class="num">Best score</th></tr></thead><tbody>` +
        partners.map((x) => `<tr class="link" data-sel="PE:${x.key}"><td>${esc(protLabel(x.a === g.acc ? x.b : x.a))}</td><td class="num">${x.edges.length}</td><td class="num">${fmtScore(x.edges[0].s)}</td></tr>`).join("") +
        `</tbody></table>` : "");
  }

  function pairDetails(p) {
    return `<h3>${esc(protLabel(p.a))} – ${esc(protLabel(p.b))}</h3><p class="subtitle">${esc(D.proteins[p.a][1])} and ${esc(D.proteins[p.b][1])}</p><dl>` +
      `<dt>Site pairs</dt><dd>${p.edges.length} associated in view</dd><dt>Best score</dt><dd>${fmtScore(p.edges[0].s)}</dd></dl>` +
      `<div class="viewbar-actions"><button type="button" data-prot="${p.a},${p.b}">Open both proteins</button></div>` +
      `<h4>Associated site pairs</h4><table><thead><tr><th>${esc(protLabel(p.a))}</th><th>${esc(protLabel(p.b))}</th><th class="num">Score</th><th class="num">q</th></tr></thead><tbody>` +
      p.edges.map((e) => {
        const [x, y] = N[e.a].acc === p.a ? [N[e.a], N[e.b]] : [N[e.b], N[e.a]];
        return `<tr class="link" data-sel="e${e.k}"><td>${dot(x.mod)}${siteLabel(x)}</td><td>${dot(y.mod)}${siteLabel(y)}</td><td class="num">${fmtScore(e.s)}</td><td class="num">${fmtQ(e.q)}</td></tr>`;
      }).join("") + `</tbody></table>`;
  }

  function viewDetails() {
    const q = state.query, deg = viewDegrees();
    const top = [...view.nodes].sort((a, b) => (deg.get(b) || 0) - (deg.get(a) || 0)).slice(0, 25);
    const topP = [...view.prot.groups.values()].sort((a, b) => b.sites.length - a.sites.length).slice(0, 15);
    const comp = M.composition(view.nodes);
    let head = "";
    if (q.type === "cluster") {
      const c = M.clusterTable().find((r) => r.cl === q.cl);
      head = `<h3>Cluster ${q.cl}</h3><div class="tiles">` + tiles([["Sites", c.sites], ["Proteins", c.proteins], ["Edges within cluster", c.edges],
        ["Most frequent: " + esc(modName(c.main)), Math.round(100 * c.mainShare) + "%"]]) + `</div>` +
        `<h4>Modifications in the cluster</h4>${compBar(c.comp)}${compList(c.comp)}`;
    }
    return head + (comp.length ? `<h4>Modifications in view</h4>${compBar(comp)}${compList(comp)}` : "") +
      `<h4>Most connected sites in view</h4><table><thead><tr><th>Site</th><th class="num">Edges in view</th></tr></thead><tbody>` +
      top.map((i) => `<tr class="link" data-sel="n${i}"><td>${siteCell(N[i])}</td><td class="num">${deg.get(i) || 0}</td></tr>`).join("") +
      `</tbody></table><h4>Proteins in view</h4><table><thead><tr><th>Protein</th><th class="num">Sites in view</th></tr></thead><tbody>` +
      topP.map((g) => `<tr class="link" data-prot="${g.acc}"><td>${esc(gene(g.acc))} <span class="chip">${g.acc}</span></td><td class="num">${g.sites.length}</td></tr>`).join("") +
      `</tbody></table><p class="hint">Click a node or an edge for details. Double-click a node to open its protein. ` +
      `The Edges and Sites tabs list all data of this view.</p>`;
  }

  const STATS = [["PTM sites", N.length], ["Associations", E.length], ["Proteins", byProt.size], ["Clusters", byCl.size]];
  function modsTable() {
    return `<thead><tr><th>Modification</th><th>Label</th><th>Unimod</th><th>Residues</th><th class="num">Sites</th></tr></thead><tbody>` +
      MOD_ORDER.filter((m) => byMod.has(m)).map((m) => {
        const res = [...new Set(byMod.get(m).map((i) => N[i].res))].sort().join(", ");
        return `<tr><td>${dot(m)}${esc(modName(m))}</td><td>${MODSTYLE[m].short}</td><td>${out(`https://www.unimod.org/modifications_view.php?editid1=${m}`, m)}</td>` +
          `<td>${res}</td><td class="num">${fmtInt(byMod.get(m).length)}</td></tr>`;
      }).join("") + `</tbody>`;
  }
  function datasetHtml() {
    return `<h4>The network</h4><div class="tiles">${tiles(STATS)}</div>` +
      `<p class="hint">Each node is a PTM site with one modification. An edge joins two sites whose occupancy profiles across public ` +
      `experiments are similar (cosine similarity of VAE latent vectors, q &lt; ${D.meta.qmax}).</p>` +
      `<h4>Modifications</h4>${compBar(M.composition(N.map((n) => n.i)))}${compList(M.composition(N.map((n) => n.i)))}` +
      `<h4>Data</h4><p class="hint">Network version ${esc(D.meta.version)}. <a href="#data">Download the full network</a> or read ` +
      `<a href="#about">how it was built</a>.</p>`;
  }

  // ---------------------------------------------------------------- clicks on data references, anywhere on the page
  document.addEventListener("click", (ev) => {
    const menu = $("download-menu");
    if (menu.open && !ev.target.closest("#download-menu")) menu.open = false;
    const sort = ev.target.closest("[data-sort]");
    if (sort) { sortClicked(sort); return; }
    if (ev.target.closest('a[target="_blank"]')) return;
    const t = ev.target.closest("[data-sel],[data-site],[data-prot],[data-cluster]");
    if (!t) return;
    ev.preventDefault();
    if (t.dataset.sel) select(t.dataset.sel);
    else if (t.dataset.site) openQuery({ type: "site", i: +t.dataset.site });
    else if (t.dataset.prot) openQuery({ type: "protein", accs: t.dataset.prot.split(",") });
    else openQuery({ type: "cluster", cl: +t.dataset.cluster });
  });
  document.addEventListener("keydown", (ev) => { if (ev.key === "Escape") $("download-menu").open = false; });

  // ---------------------------------------------------------------- downloads
  let toastTimer = 0;
  function toast(text) {
    let el = document.querySelector(".toast");
    if (!el) { el = document.createElement("div"); el.className = "toast"; el.setAttribute("role", "status"); document.body.appendChild(el); }
    el.textContent = text;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (el.hidden = true), 3500);
  }

  // What an exported image needs to stand on its own: title, settings, color legend and source.
  function caption() {
    const q = state.query;
    return {
      title: q.type === "site" ? fullLabel(N[q.i]) : q.type === "cluster" ? `Cluster ${q.cl}` : queryText(q),
      sub: `${view.nodes.size} PTM sites · ${view.edges.length} associations · ${view.prot.groups.size} proteins · cosine similarity ≥ ${state.t.toFixed(2)}`,
      legend: M.composition(view.nodes).map(([m]) => ({ color: modColor(m), label: `${modName(m)} (${MODSTYLE[m].short})` }))
        .concat(view.edges.some((e) => e.pep) && state.level === "site" ? [{ dash: true, label: "same tryptic peptide" }] : []),
      foot: `MoDPA network ${D.meta.version} · ${DOI_URL} · CC BY 4.0`,
    };
  }
  // Legend items in rows that fit the width. measure(label) gives the text width.
  function legendRows(legend, width, measure, gap) {
    const rows = [[]];
    let x = 0;
    for (const it of legend) {
      const w = measure(it.label) + gap;
      if (x + w > width && rows[rows.length - 1].length) { rows.push([]); x = 0; }
      rows[rows.length - 1].push(Object.assign({ x }, it));
      x += w;
    }
    return rows;
  }

  async function exportPng() {
    const bb = cy.elements().boundingBox();
    // Browsers refuse very large canvases, so cap the longest side.
    const scale = Math.max(0.25, Math.min(3, 6000 / Math.max(bb.w, bb.h, 1)));
    const net = await createImageBitmap(cy.png({ output: "blob", full: true, scale, bg: COLORS.surface }));
    // k scales the caption with the image, so the text stays readable when a large figure is shrunk to a page.
    const cap = caption(), k = Math.max(1, net.width / 1400), u = (v) => Math.round(v * k);
    const pad = u(48), W = Math.max(net.width + 2 * pad, u(1500));
    const c = document.createElement("canvas"), g = c.getContext("2d");
    const font = (px, bold) => `${bold ? "600 " : ""}${u(px)}px system-ui, "Segoe UI", Arial, sans-serif`;
    g.font = font(24);
    const rows = legendRows(cap.legend, W - 2 * pad, (s) => g.measureText(s).width + u(34), u(36));
    const top = pad + u(84), legendTop = top + net.height + u(36);
    c.width = W;
    c.height = legendTop + rows.length * u(38) + u(44) + pad / 2;
    g.fillStyle = COLORS.surface; g.fillRect(0, 0, c.width, c.height);
    g.textBaseline = "alphabetic";
    g.fillStyle = COLORS.text; g.font = font(38, true); g.fillText(cap.title, pad, pad + u(32));
    g.fillStyle = COLORS.textMuted; g.font = font(24); g.fillText(cap.sub, pad, pad + u(70));
    g.drawImage(net, Math.round((W - net.width) / 2), top);
    rows.forEach((row, r) => row.forEach((it) => {
      const y = legendTop + r * u(38);
      if (it.dash) {
        g.strokeStyle = COLORS.textMuted; g.lineWidth = u(3); g.setLineDash([u(8), u(6)]);
        g.beginPath(); g.moveTo(pad + it.x, y + u(10)); g.lineTo(pad + it.x + u(24), y + u(10)); g.stroke(); g.setLineDash([]);
      } else {
        g.fillStyle = it.color; g.beginPath(); g.arc(pad + it.x + u(12), y + u(10), u(10), 0, 2 * Math.PI); g.fill();
      }
      g.fillStyle = COLORS.text; g.font = font(24); g.fillText(it.label, pad + it.x + u(34), y + u(19));
    }));
    g.fillStyle = COLORS.textMuted; g.font = font(20); g.fillText(cap.foot, pad, c.height - pad / 2 - u(4));
    c.toBlob((blob) => X.download(blob, fileStem() + ".png"), "image/png");
  }

  function exportSvg() {
    if (!cy.svg && window.cytoscapeSvg) cytoscape.use(window.cytoscapeSvg);
    if (!cy.svg) { toast("The SVG export could not be loaded. Use the PNG export instead."); return; }
    const net = cy.svg({ full: true, scale: 1, bg: COLORS.surface }).replace(/^<\?xml[^>]*\?>\s*/, "").replace(/<!DOCTYPE[^>]*>\s*/i, "");
    const open = (net.match(/<svg[^>]*>/) || [""])[0];
    const w = +(/\swidth="([\d.]+)/.exec(open) || [])[1], h = +(/\sheight="([\d.]+)/.exec(open) || [])[1];
    if (!w || !h) { X.download(net, fileStem() + ".svg", "image/svg+xml"); return; } // unexpected markup: plain network
    const cap = caption(), pad = 24, W = Math.max(w + 2 * pad, 760), x = (s) => esc(s);
    const rows = legendRows(cap.legend, W - 2 * pad, (s) => s.length * 7 + 20, 18);
    const top = pad + 48, legendTop = top + h + 20, H = legendTop + rows.length * 22 + 30;
    let svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Arial, Helvetica, sans-serif">` +
      `<rect width="${W}" height="${H}" fill="${COLORS.surface}"/>` +
      `<text x="${pad}" y="${pad + 16}" font-size="20" font-weight="bold" fill="${COLORS.text}">${x(cap.title)}</text>` +
      `<text x="${pad}" y="${pad + 36}" font-size="13" fill="${COLORS.textMuted}">${x(cap.sub)}</text>` +
      `<g transform="translate(${((W - w) / 2).toFixed(1)},${top})">${net}</g>`;
    rows.forEach((row, r) => row.forEach((it) => {
      const y = legendTop + r * 22, x0 = pad + it.x;
      svg += it.dash ? `<line x1="${x0}" x2="${x0 + 14}" y1="${y + 6}" y2="${y + 6}" stroke="${COLORS.textMuted}" stroke-width="2" stroke-dasharray="5 4"/>`
        : `<circle cx="${x0 + 6}" cy="${y + 6}" r="6" fill="${it.color}"/>`;
      svg += `<text x="${x0 + 20}" y="${y + 11}" font-size="13" fill="${COLORS.text}">${x(it.label)}</text>`;
    }));
    svg += `<text x="${pad}" y="${H - 10}" font-size="11" fill="${COLORS.textMuted}">${x(cap.foot)}</text></svg>`;
    X.download(svg, fileStem() + ".svg", "image/svg+xml");
  }

  const TSV = "text/tab-separated-values";
  const downloads = {
    edges: () => X.download(X.edgesTsv(view.edges), fileStem() + "_edges.tsv", TSV),
    sites: () => {
      const deg = viewDegrees();
      X.download(X.nodesTsv(view.nodes, ["matches_query", "degree_in_view"],
        (i) => ({ matches_query: view.seeds.has(i), degree_in_view: deg.get(i) || 0 })), fileStem() + "_sites.tsv", TSV);
    },
    graphml: () => X.download(X.graphml(view.nodes, view.edges, describeView()), fileStem() + ".graphml", "application/xml"),
    png: () => exportPng().catch(() => toast("The image is too large for this browser. Lower the number of nodes or use the SVG export.")),
    svg: exportSvg,
  };
  $("download-menu").addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-dl]");
    if (ev.target.closest("a")) $("download-menu").open = false;
    if (!b || !view) return;
    $("download-menu").open = false;
    downloads[b.dataset.dl]();
  });
  $("dl-full-graphml").addEventListener("click", () => {
    X.download(X.graphml(N.map((n) => n.i), E, `MoDPA network ${D.meta.version}, complete. Data license: CC BY 4.0. ${DOI_URL}`),
      "modpa-network.graphml", "application/xml");
  });
  $("link").addEventListener("click", () => {
    const done = () => toast("Link copied.");
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(location.href).then(done, () => window.prompt("Link to this view", location.href));
    else window.prompt("Link to this view", location.href);
  });

  // ---------------------------------------------------------------- pages: browse, data, about
  const PAGES = ["browse", "data", "about"];
  const browse = { tab: "clusters", texts: new Map() };
  function browseText(kind, r) {
    const key = kind + (kind === "clusters" ? r.cl : r.acc);
    if (!browse.texts.has(key)) {
      browse.texts.set(key, (kind === "clusters"
        ? `cluster ${r.cl} ${[...new Set(byCl.get(r.cl).map((i) => gene(N[i].acc)))].join(" ")} ${r.comp.map(([m]) => modName(m)).join(" ")}`
        : `${r.gene} ${r.alias} ${r.acc} ${r.name} ${r.comp.map(([m]) => modName(m)).join(" ")}`).toUpperCase());
    }
    return browse.texts.get(key);
  }
  function renderBrowse() {
    const kind = browse.tab, words = $("browse-filter").value.trim().toUpperCase().split(/\s+/).filter(Boolean);
    for (const b of document.querySelectorAll("[data-browse]")) b.setAttribute("aria-selected", b.dataset.browse === kind);
    const all = kind === "clusters" ? M.clusterTable() : M.proteinTable();
    const rows = words.length ? all.filter((r) => words.every((w) => browseText(kind, r).includes(w))) : all;
    $("browse-count").textContent = `${fmtInt(rows.length)} of ${fmtInt(all.length)} ${kind}`;
    const share = (r) => r.comp.reduce((b, x) => Math.max(b, x[1]), 0) / r.sites;
    mountTable($("browse-table"), kind === "clusters" ? {
      rows, sort: sorts.clusters, attrs: (r) => `data-cluster="${r.cl}"`,
      cols: [
        { key: "cl", label: "Cluster", get: (r) => r.cl, html: (r) => `Cluster ${r.cl}` },
        { key: "sites", label: "Sites", num: true, get: (r) => r.sites },
        { key: "proteins", label: "Proteins", num: true, get: (r) => r.proteins },
        { key: "edges", label: "Edges", num: true, get: (r) => r.edges, title: "Associations between two sites of the cluster" },
        { key: "comp", label: "Modifications", get: share, html: (r) => compBar(r.comp), title: "Sorts by the share of the most frequent modification" },
        { key: "main", label: "Most frequent", get: (r) => modName(r.main), html: (r) => `${dot(r.main)}${esc(modName(r.main))} <span class="muted">${Math.round(100 * r.mainShare)}%</span>` },
        { key: "top", label: "Proteins with most sites", cls: "wrap", get: (r) => r.top.join(", ") },
      ] } : {
      rows, sort: sorts.proteins, attrs: (r) => `data-prot="${r.acc}"`,
      cols: [
        { key: "gene", label: "Gene", get: (r) => r.gene, html: (r) => `<b>${esc(r.gene)}</b>${r.alias ? ` <span class="muted">${esc(r.alias)}</span>` : ""}` },
        { key: "acc", label: "UniProt", get: (r) => r.acc },
        { key: "name", label: "Protein", cls: "wrap", get: (r) => r.name },
        { key: "sites", label: "Sites", num: true, get: (r) => r.sites },
        { key: "edges", label: "Edges", num: true, get: (r) => r.edges, title: "Associations of the sites of this protein" },
        { key: "clusters", label: "Clusters", num: true, get: (r) => r.clusters },
        { key: "comp", label: "Modifications", get: share, html: (r) => compBar(r.comp), title: "Sorts by the share of the most frequent modification" },
      ] });
  }
  for (const b of document.querySelectorAll("[data-browse]")) b.addEventListener("click", () => { browse.tab = b.dataset.browse; renderBrowse(); });
  $("browse-filter").addEventListener("input", renderBrowse);

  function fillPages() {
    const stat = { version: D.meta.version, sites: fmtInt(N.length), proteins: fmtInt(byProt.size), edges: fmtInt(E.length),
      clusters: fmtInt(byCl.size), qmax: D.meta.qmax, minscore: D.meta.minScore.toFixed(2), missed: D.meta.missedCleavages };
    for (const el of document.querySelectorAll("[data-stat]")) el.textContent = stat[el.dataset.stat];
    for (const a of document.querySelectorAll("a[data-doi]")) { a.href = DOI_URL; a.textContent = a.hasAttribute("data-short") ? "Zenodo" : "doi:" + D.meta.doi; }
    for (const kind of ["nodes", "edges"]) {
      $("cols-" + kind).innerHTML = `<thead><tr><th>Column</th><th>Content</th></tr></thead><tbody>` +
        D.columns[kind].map(([c, d]) => `<tr><td><code>${esc(c)}</code></td><td>${esc(d)}</td></tr>`).join("") + `</tbody>`;
    }
    $("about-tiles").innerHTML = tiles(STATS);
    $("about-mods").innerHTML = modsTable();
    $("foot-version").textContent = `MoDPA network ${D.meta.version}`;
    if (location.protocol.startsWith("http")) {
      const url = (f) => new URL("data/downloads/" + f, location.href.split("#")[0]).href;
      $("data-urls").innerHTML = `Stable addresses for scripts: <code>${esc(url("modpa-nodes.tsv"))}</code> and <code>${esc(url("modpa-edges.tsv"))}</code>.`;
      $("data-urls").hidden = false;
    }
  }

  function showPage(p) {
    state.page = p;
    $("view-network").hidden = !!p;
    for (const x of PAGES) $("page-" + x).hidden = x !== p;
    for (const a of document.querySelectorAll(".nav a[data-page]")) {
      a.dataset.page === p ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current");
    }
    document.title = (p ? p[0].toUpperCase() + p.slice(1) + " · " : "") + "MoDPA Network Browser";
    if (p === "browse") renderBrowse();
    if (p) $("page-" + p).scrollTop = 0;
    else if (cy && view) { fitView(); renderTrack(); }
  }

  // ---------------------------------------------------------------- queries, controls, URL
  function openQuery(q) {
    if (state.page) showPage("");
    state.query = q;
    state.selected = q.type === "site" ? "n" + q.i : null;
    input.value = queryText(q);
    render(true);
  }
  function goHome() {
    state.query = null; state.selected = null; view = null; netHash = "";
    if (cy) cy.elements().remove();
    for (const id of ["viewbar", "track", "notice", "tableview", "tooltip"]) $(id).hidden = true;
    $("welcome").hidden = false;
    $("nav-network").href = "#";
    input.value = "";
    renderLegend(); renderDetails();
  }

  function syncControls() {
    scoreEl.value = state.t; $("score-out").value = state.t.toFixed(2);
    $("shell").checked = state.shell; $("group").checked = state.group; $("labels").checked = state.labels;
    $("pep").checked = state.pep; $("intra").checked = state.intra;
    $("maxnodes").value = String(state.max); $("level").value = state.level; $("labelby").value = state.labelBy;
    $("group").disabled = state.level === "protein";
    M.labelBy = state.labelBy;
    updateScoreHint();
  }
  const scoreEl = $("score");
  scoreEl.min = T_MIN;
  scoreEl.addEventListener("input", () => {
    state.t = +scoreEl.value;
    $("score-out").value = state.t.toFixed(2);
    updateScoreHint();
  });
  scoreEl.addEventListener("change", () => state.query && render(false));
  const bindCheck = (id) => $(id).addEventListener("change", (ev) => { state[id] = ev.target.checked; state.query && render(false); });
  ["shell", "group", "pep", "intra"].forEach(bindCheck);
  $("labels").addEventListener("change", (ev) => { state.labels = ev.target.checked; cy && cy.style(cyStyle()); });
  $("maxnodes").addEventListener("change", (ev) => { state.max = +ev.target.value; state.query && render(false); });
  $("level").addEventListener("change", (ev) => {
    state.level = ev.target.value;
    if (state.selected && state.selected.startsWith("P")) state.selected = null;
    syncControls();
    state.query && render(false);
  });
  $("labelby").addEventListener("change", (ev) => { state.labelBy = ev.target.value; syncControls(); state.query && render(false); });
  $("fit").addEventListener("click", fitView);
  $("relayout").addEventListener("click", () => cy && runLayout());
  $("home-link").addEventListener("click", (ev) => {
    ev.preventDefault();
    if (location.hash) history.pushState(null, "", location.pathname + location.search);
    showPage("");
    goHome();
  });

  function writeHash(push) {
    const q = state.query;
    const v = q.type === "protein" ? q.accs.join(",") : q.type === "site" ? N[q.i].id : q.type === "mod" ? q.mod : q.cl;
    const p = new URLSearchParams({ [q.type]: v });
    if (state.t > T_MIN) p.set("t", state.t.toFixed(2));
    if (!state.shell) p.set("shell", "0");
    if (state.max !== DEF.max) p.set("max", state.max);
    if (!state.group) p.set("group", "0");
    if (!state.pep) p.set("pep", "0");
    if (!state.intra) p.set("intra", "0");
    if (state.level !== DEF.level) p.set("level", state.level);
    if (state.labelBy !== DEF.labelBy) p.set("lab", state.labelBy);
    if (state.hidden.size) p.set("hide", [...state.hidden].join(","));
    const h = p.toString(), same = location.hash.slice(1) === h;
    netHash = h;
    $("nav-network").href = "#" + h;
    if (!same) history[push ? "pushState" : "replaceState"](null, "", "#" + h);
  }
  // Settings and query of a network address. Settings that are absent return to their defaults.
  function readHash(hash) {
    const p = new URLSearchParams(hash);
    Object.assign(state, DEF);
    state.t = Math.min(1, Math.max(T_MIN, +p.get("t") || T_MIN));
    state.shell = p.get("shell") !== "0";
    state.max = [100, 300, 600, 1000].includes(+p.get("max")) ? +p.get("max") : DEF.max;
    state.group = p.get("group") !== "0";
    state.pep = p.get("pep") !== "0";
    state.intra = p.get("intra") !== "0";
    state.level = p.get("level") === "protein" ? "protein" : "site";
    state.labelBy = p.get("lab") === "acc" ? "acc" : "gene";
    state.hidden = new Set((p.get("hide") || "").split(",").filter(Boolean).map(Number).filter((m) => MODSTYLE[m]));
    syncControls();
    const accs = (p.get("protein") || "").split(",").filter((a) => D.proteins[a]);
    if (accs.length) return { type: "protein", accs };
    if (p.has("site") && M.byId.has(p.get("site"))) return { type: "site", i: M.byId.get(p.get("site")) };
    if (p.has("mod") && byMod.has(+p.get("mod"))) return { type: "mod", mod: +p.get("mod") };
    if (p.has("cluster") && byCl.has(+p.get("cluster"))) return { type: "cluster", cl: +p.get("cluster") };
    return null;
  }
  function route() {
    const h = location.hash.slice(1);
    if (PAGES.includes(h)) { showPage(h); return; }
    if (h && h === netHash && view) { showPage(""); return; } // back from a page: keep the layout
    showPage("");
    const q = readHash(h);
    if (!q) { goHome(); return; }
    state.query = q;
    state.selected = q.type === "site" ? "n" + q.i : null;
    input.value = queryText(q);
    render(false);
  }
  window.addEventListener("hashchange", route);

  // ---------------------------------------------------------------- theme
  function restyle() {
    readColors();
    if (cy) {
      cy.style(cyStyle());
      cy.nodes().forEach((n) => { if (n.data("idx") !== undefined) n.data("color", modColor(N[n.data("idx")].mod)); else if (n.hasClass("prot")) n.data("color", COLORS.surface1); });
    }
    renderLegend(); renderHist(); renderDetails();
    if (view) { renderTrack(); renderTable(); }
    if (state.page === "browse") renderBrowse();
    $("about-mods").innerHTML = modsTable();
  }
  const mq = window.matchMedia("(prefers-color-scheme: dark)");
  const storedTheme = (() => { try { return localStorage.getItem("modpa-theme"); } catch (e) { return null; } })();
  if (storedTheme === "light" || storedTheme === "dark") document.documentElement.dataset.theme = storedTheme;
  $("theme").addEventListener("click", () => {
    const now = document.documentElement.dataset.theme || (mq.matches ? "dark" : "light");
    document.documentElement.dataset.theme = now === "dark" ? "light" : "dark";
    try { localStorage.setItem("modpa-theme", document.documentElement.dataset.theme); } catch (e) { /* private mode */ }
    restyle();
  });
  mq.addEventListener && mq.addEventListener("change", restyle);
  window.addEventListener("resize", () => { if (view && !state.page) renderTrack(); });

  // ---------------------------------------------------------------- start
  function examples() {
    const topProt = [...byProt].sort((a, b) => b[1].length - a[1].length).slice(0, 2).map(([acc]) => ({ type: "protein", accs: [acc] }));
    const topSite = N.reduce((b, n) => (adj[n.i].length > adj[b].length ? n.i : b), 0);
    const rare = MOD_ORDER.filter((m) => byMod.has(m) && m !== 21).sort((a, b) => byMod.get(b).length - byMod.get(a).length)[1];
    // The two proteins joined by the most associations between their sites.
    const pairs = new Map();
    for (const e of E) if (!e.intra) { const k = [N[e.a].acc, N[e.b].acc].sort().join(","); pairs.set(k, (pairs.get(k) || 0) + 1); }
    const pair = [...pairs].reduce((b, x) => (x[1] > b[1] ? x : b), ["", 0])[0];
    // The most mixed of the larger clusters shows more than one color.
    const mixed = M.clusterTable().filter((c) => c.sites >= 50).reduce((b, c) => (c.mainShare < b.mainShare ? c : b), M.clusterTable()[0]);
    const ex = [...topProt, { type: "site", i: topSite }, { type: "mod", mod: rare }, { type: "cluster", cl: mixed.cl }];
    if (pair) ex.splice(2, 0, { type: "protein", accs: pair.split(",") });
    $("examples").innerHTML = ex.map((q, k) => `<button type="button" data-k="${k}">${esc(q.type === "cluster" ? "Cluster " + q.cl : queryText(q))}</button>`).join("");
    $("examples").onclick = (ev) => { const b = ev.target.closest("button"); if (b) openQuery(ex[+b.dataset.k]); };
  }

  readColors();
  fillPages();
  $("tiles").innerHTML = tiles(STATS);
  examples();
  syncControls();
  renderLegend();
  renderDetails();
  if (!hasCy) {
    $("welcome").innerHTML = "<h1>The network library did not load</h1><p>site/vendor/cytoscape.min.js is missing.</p>";
    return;
  }
  route();
})();
