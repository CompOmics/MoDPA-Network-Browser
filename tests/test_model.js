// Checks of the data model and the exports against the built data. No dependencies.
// Run after scripts/build_data.py:  node tests/test_model.js
const fs = require("fs"), path = require("path"), assert = require("assert");
const site = path.join(__dirname, "..", "site");
global.window = {};
for (const f of ["data/modpa-data.js", "model.js", "export.js", "layout.js"]) require(path.join(site, f));
const M = window.MoDPA, X = M.exp, { N, E } = M;
const o = { t: 0, shell: true, max: 300, hidden: new Set(), pep: true, intra: true };
const read = (f) => fs.readFileSync(path.join(site, "data", "downloads", f), "utf8").replace(/\r\n/g, "\n");
let checks = 0;
const ok = (cond, msg) => { assert(cond, msg); checks++; };

// ---- data integrity
ok(N.length > 0 && E.length > 0, "data loaded");
ok(E.every((e, k) => k === 0 || E[k - 1].s >= e.s), "edges are sorted by score");
ok(E.every((e) => e.a !== e.b && e.q < M.D.meta.qmax && e.s >= M.D.meta.minScore), "edges pass the build filters");
ok(E.every((e) => !e.pep || e.intra) && E.every((e) => !e.ppi || !e.intra), "edge flags fit the proteins");
ok(N.every((n) => !n.win || (n.win.length === 2 * M.D.meta.window + 1 && n.win[M.D.meta.window] === n.res)), "windows are centred on the site");
ok(N.every((n) => !n.known || n.ann.length > 0), "a known site has an annotation");

// ---- search: every site, protein and cluster is found under its own name
const show = (q) => (!q ? null : q.type === "site" ? "site:" + N[q.i].id : q.type === "protein" ? "protein:" + q.accs
  : q.type === "list" ? `list:${q.accs}:${q.sites.map((i) => N[i].id)}` : `${q.type}:${q.mod !== undefined ? q.mod : q.cl}`);
for (const n of N) ok(show(M.parseQuery(n.id)) === "site:" + n.id, "node ID " + n.id);
for (const n of N.filter((_, i) => i % 7 === 0)) {
  const q = M.parseQuery(`${M.gene(n.acc)} ${M.siteLabel(n)}`);
  ok(q && (q.type === "site" ? q.i === n.i : q.type === "list" && q.sites.includes(n.i)), "site label " + M.fullLabel(n));
}
for (const acc of M.byProt.keys()) ok(M.parseQuery(acc.toLowerCase()).accs.includes(acc), "accession " + acc);
for (const [g, accs] of M.byGene) ok(M.parseQuery(g).accs.join() === accs.join(), "gene " + g);
for (const cl of M.byCl.keys()) ok(M.parseQuery("cluster " + cl).cl === cl, "cluster " + cl);
for (const m of M.byMod.keys()) ok(M.parseQuery(M.modName(m)).mod === m && M.parseQuery("unimod:" + m).mod === m, "modification " + m);
ok(M.parseQuery("") === null && M.parseQuery("not-a-gene") === null && M.parseQuery("cluster 99999") === null, "unknown queries");

// ---- lists
const [p1, p2] = [...M.byProt.keys()];
const g1 = M.gene(p1), g2 = M.gene(p2), s2 = N[M.byProt.get(p2)[0]];
ok(show(M.parseQuery(`${g1}, ${g2}`)) === `protein:${p1},${p2}`, "two proteins with a comma");
ok(M.parseQuery(`${g1}, nope`).missing.join() === "nope", "missing entries are reported");
ok(show(M.parseList(`${g1}\n${g2} ${s2.res}${s2.pos}\n`)).startsWith(`list:${p1}:`), "protein and site, one per line");
ok(show(M.parseList(`${g1}\n${g1} ${N[M.byProt.get(p1)[0]].pos}`)) === `protein:${p1}`, "a listed protein covers its sites");
ok(M.parseList("nope; nada") === null, "nothing recognised");
const two = N.find((n) => N.some((m) => m !== n && m.acc === n.acc && m.pos === n.pos));
if (two) ok(M.parseQuery(`${M.gene(two.acc)} ${two.res}${two.pos}`).type === "list", "a residue with two modifications gives both");

// ---- views
for (const text of [g1, "cluster " + M.byCl.keys().next().value, M.modName(21), `${g1}, ${g2}`]) {
  for (const shell of [true, false]) {
    const q = M.parseQuery(text), v = M.buildView(q, Object.assign({}, o, { shell, t: 0.7 }));
    ok(v.nodes.size <= o.max && [...v.seeds].every((i) => v.nodes.has(i)), "view size: " + text);
    ok(v.edges.every((e) => v.nodes.has(e.a) && v.nodes.has(e.b) && e.s >= 0.7), "view edges: " + text);
    if (!shell) ok([...v.nodes].every((i) => v.seeds.has(i)), "no partners without first shell: " + text);
  }
}
const hiddenAll = M.buildView(M.parseQuery(g1), Object.assign({}, o, { hidden: new Set(M.MOD_ORDER) }));
ok(hiddenAll.nodes.size === 0, "hidden modifications empty the view");

// ---- the node limit chooses by rank: the query sites with the most associations, then the strongest partners
{
  const q = M.parseQuery(M.modName(21)), small = Object.assign({}, o, { t: 0.7, max: 100 });
  const view = M.buildView(q, small), cap = Math.floor(small.max * M.SEED_SHARE);
  const matching = M.seedsFor(q).filter((i) => M.degree(i, small) > 0);
  const kept = [...view.seeds].map((i) => M.degree(i, small)), dropped = matching.filter((i) => !view.seeds.has(i)).map((i) => M.degree(i, small));
  ok(view.seeds.size === cap && dropped.length > 0 && Math.min(...kept) >= Math.max(...dropped), "the query sites with the most associations are kept");
  const best = new Map(); // strongest association of every partner to a site of the query
  for (const i of view.seeds) for (const e of M.adj[i]) {
    const j = M.other(e, i);
    if (M.edgeOk(e, small) && !view.seeds.has(j)) best.set(j, Math.max(best.get(j) || 0, e.s));
  }
  const partners = [...view.nodes].filter((i) => !view.seeds.has(i)), left = [...best.keys()].filter((j) => !view.nodes.has(j));
  ok(partners.length === small.max - cap && left.length > 0, "partners fill the places that remain");
  ok(Math.min(...partners.map((i) => best.get(i))) >= Math.max(...left.map((j) => best.get(j))), "the partners with the strongest association are kept");
  ok(JSON.stringify([...M.buildView(q, small).nodes]) === JSON.stringify([...view.nodes]), "the choice is the same every time");
}

// ---- exports are identical to the files written by build_data.py
ok(X.nodesTsv(N.map((n) => n.i)) === read("modpa-nodes.tsv"), "nodes TSV differs from the download file");
ok(X.edgesTsv(E) === read("modpa-edges.tsv"), "edges TSV differs from the download file");
const v = M.buildView(M.parseQuery(g1), o), g = X.graphml(v.nodes, v.edges, "a & b <c>");
ok((g.match(/<node /g) || []).length === v.nodes.size && (g.match(/<edge /g) || []).length === v.edges.length, "GraphML counts");
ok(g.includes("<!-- a &amp; b &lt;c&gt; -->") && !g.includes("<desc>") &&!/<data key="[^"]*"><\/data>/.test(g), "GraphML escaping, no empty values");
ok([...g.matchAll(/<data key="([^"]+)"/g)].every((m) => g.includes(`<key id="${m[1]}"`)), "GraphML keys are declared");

// ---- summaries
const ct = M.clusterTable(), pt = M.proteinTable();
ok(ct.reduce((t, c) => t + c.sites, 0) === N.length && pt.reduce((t, p) => t + p.sites, 0) === N.length, "tables cover all sites");
ok(ct.reduce((t, c) => t + c.edges, 0) === E.filter((e) => N[e.a].cl === N[e.b].cl).length, "within-cluster edges");
const map = M.clusterMap(5, 3);
ok(map.clusters.every((c) => c.sites >= 5) && map.links.every((l) => l.n >= 3 && l.a < l.b), "cluster map thresholds");
ok(map.links.reduce((t, l) => t + l.n, 0) <= E.filter((e) => N[e.a].cl !== N[e.b].cl).length, "cluster map links");
const e0 = E.find((e) => M.sharedPartners(e, o).length > 0);
ok(M.sharedPartners(e0, o).every((x) => x.j !== e0.a && x.j !== e0.b), "shared partners exclude the pair");
ok(M.scoreRank(E[0]) === 1 && M.scoreRank(E[E.length - 1]) === 0, "score rank");

// ---- layout: units, backbone and the sites of a box
const L = M.layout, dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
for (let k = 1; k <= 40; k++) {
  const sl = L.slots(k);
  ok(sl.length === k && sl.every((a, i) => sl.every((b, j) => i === j || dist(a, b) > 0.8 * L.SPACING)), "slots keep their distance, k = " + k);
}
// The protein with the most sites: its box is the largest that a view can hold.
const big = [...M.byProt].sort((a, b) => b[1].length - a[1].length)[0][0];
ok(M.byProt.get(big).length > 100, "the largest protein has more than 100 sites");
for (const text of [g1, "cluster " + M.byCl.keys().next().value, M.modName(1), `${g1}, ${g2}`, big]) {
  const view = M.buildView(M.parseQuery(text), Object.assign({}, o, { t: 0.7 }));
  const withEdges = new Set(view.edges.flatMap((e) => [e.a, e.b]));
  for (const mode of [{ group: true }, { group: false }, { group: true, loose: true }, { collapse: true }, { collapse: true, loose: true }]) {
    const p = L.plan(view, mode), tag = `${text} ${JSON.stringify(mode)}`;
    const members = p.units.flatMap((u) => u.members);
    ok(new Set(members).size === members.length && members.every((i) => p.units[p.unitOf.get(i)].members.includes(i)), "each site is in one unit: " + tag);
    if (mode.collapse) {
      ok(p.units.every((u) => u.members.every((i) => M.N[i].acc === u.acc)) && p.rest.every((acc) => typeof acc === "string"), "collapsed units are proteins: " + tag);
    } else {
      ok(members.length + p.rest.length === view.nodes.size, "drawn and undrawn sites make the view: " + tag);
      ok(p.unconnected.length === view.nodes.size - withEdges.size && p.rest.every((i) => p.unconnected.includes(i)), "unconnected sites are counted whether drawn or not: " + tag);
      ok(p.network === view.edges.length > 0 && (p.rest.length === 0 || (p.network && !mode.loose)), "sites are left out only next to a network and on request: " + tag);
      ok(p.rest.every((i) => !withEdges.has(i)) && (!view.edges.length || mode.loose || members.every((i) => withEdges.has(i))), "only unconnected sites are left out: " + tag);
      // With grouping, a protein has a box if and only if two or more of its sites are drawn, whatever their number.
      const drawn = new Map();
      for (const i of members) drawn.set(N[i].acc, (drawn.get(N[i].acc) || 0) + 1);
      ok(p.units.every((u) => !!u.box === (!!mode.group && drawn.get(u.acc) >= 2) && u.members.length === (u.box ? drawn.get(u.acc) : 1)),
        "a box holds all drawn sites of a protein with two or more: " + tag);
      if (text === big && mode.group) ok(p.units.some((u) => u.box && u.acc === big && u.members.length > 10), "a protein with many sites has a box: " + tag);
    }
    ok(p.links.every((l) => l.a < l.b && l.n >= 1 && l.len > 0), "links join two different units: " + tag);
    // The backbone keeps the connected components of the full set of links.
    const comps = (links) => {
      const root = p.units.map((_, i) => i), find = (i) => (root[i] === i ? i : (root[i] = find(root[i])));
      for (const l of links) root[find(l.a)] = find(l.b);
      return new Set(p.units.map((_, i) => find(i))).size;
    };
    const bb = L.backbone(p.units.length, p.links);
    ok(comps(bb) === comps(p.links) && bb.length <= p.links.length, "the backbone keeps the components: " + tag);
    // Sites of a box sit on distinct slots around the position of their unit.
    const pos = p.units.map((u, k) => ({ x: 1000 * (k % 7), y: 1000 * Math.floor(k / 7) })), placed = L.place(p, pos);
    ok(placed.size === members.length, "every drawn site gets a position: " + tag);
    ok(p.units.every((u, k) => u.members.every((i) => dist(placed.get(i), pos[k]) <= L.extent(u.members.length) + 1e-6 || !u.box)), "sites stay in their box: " + tag);
    ok(p.units.every((u, k) => !u.box || u.members.every((i) => Math.abs(placed.get(i).x - pos[k].x) < u.w / 2 && Math.abs(placed.get(i).y - pos[k].y) < u.h / 2)),
      "the rectangle of a box covers its sites: " + tag);
    // Overlapping units are moved apart: a box counts as a rectangle, two units without a box as ellipses.
    const heap = L.separate(p.units, p.units.map((u, k) => ({ x: 20 * (k % 17), y: 20 * Math.floor(k / 17) }))); // a crowded start
    const overlap = (a, b, i, j) => {
      const w = (p.units[i].w + p.units[j].w) / 2, h = (p.units[i].h + p.units[j].h) / 2;
      return p.units[i].box || p.units[j].box ? Math.abs(a.x - b.x) < w - 0.5 && Math.abs(a.y - b.y) < h - 0.5 : Math.hypot((a.x - b.x) / w, (a.y - b.y) / h) < 0.99;
    };
    ok(heap.every((a, i) => heap.every((b, j) => j <= i || !overlap(a, b, i, j))), "no overlapping units after separation: " + tag);
    // So no site lies inside the box of another protein.
    const apart = L.place(p, heap);
    ok(p.units.every((u, k) => !u.box || [...apart].every(([i, xy]) => p.unitOf.get(i) === k || Math.abs(xy.x - heap[k].x) >= u.w / 2 || Math.abs(xy.y - heap[k].y) >= u.h / 2)),
      "no site inside the box of another protein: " + tag);
    // Packing moves whole components and leaves no two of them on top of each other.
    const packed = L.pack(p.units, p.links, heap);
    ok(p.links.every((l) => Math.abs(dist(packed[l.a], packed[l.b]) - dist(heap[l.a], heap[l.b])) < 1e-6), "packing keeps the shape of a component: " + tag);
    ok(packed.every((q) => Number.isFinite(q.x) && Number.isFinite(q.y)), "packed positions are finite: " + tag);
    ok(packed.every((a, i) => packed.every((b, j) => j <= i || !overlap(a, b, i, j))), "no overlapping units after packing: " + tag);
    ok(p.units.every((u) => !u.box || new Set(u.members.map((i) => `${placed.get(i).x.toFixed(2)},${placed.get(i).y.toFixed(2)}`)).size === u.members.length), "sites of a box do not coincide: " + tag);
  }
}

// A browser keeps an old copy of a file unless its address in index.html changes with its content.
const index = fs.readFileSync(path.join(site, "index.html"), "utf8");
ok(require("../scripts/stamp_assets.js").stamped(index) === index, "file versions in index.html are current (run: node scripts/stamp_assets.js)");

console.log(`${checks} checks passed (${N.length} sites, ${E.length} edges).`);
