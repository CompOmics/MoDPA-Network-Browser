// Checks of the data model and the exports against the built data. No dependencies.
// Run after scripts/build_data.py:  node tests/test_model.js
const fs = require("fs"), path = require("path"), assert = require("assert");
const site = path.join(__dirname, "..", "site");
global.window = {};
for (const f of ["data/modpa-data.js", "model.js", "export.js"]) require(path.join(site, f));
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
ok(Math.abs(Object.values(M.D.meta.aaFreq).reduce((a, b) => a + b, 0) - 1) < 1e-3, "proteome frequencies sum to 1");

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

// ---- exports are identical to the files written by build_data.py
ok(X.nodesTsv(N.map((n) => n.i)) === read("modpa-nodes.tsv"), "nodes TSV differs from the download file");
ok(X.edgesTsv(E) === read("modpa-edges.tsv"), "edges TSV differs from the download file");
const v = M.buildView(M.parseQuery(g1), o), g = X.graphml(v.nodes, v.edges, "a & b <c>");
ok((g.match(/<node /g) || []).length === v.nodes.size && (g.match(/<edge /g) || []).length === v.edges.length, "GraphML counts");
ok(g.includes("<desc>a &amp; b &lt;c&gt;</desc>") && !/<data key="[^"]*"><\/data>/.test(g), "GraphML escaping, no empty values");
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

// ---- sequence motif
const phospho = M.byMod.get(21);
const whole = M.motif(phospho, 21, "network");
ok(whole.n === phospho.length && whole.cols.every((c) => !c.up.length && !c.down.length), "a set equal to its reference has no motif");
const sp = phospho.filter((i) => N[i].win[M.D.meta.window + 1] === "P"); // proline-directed sites
const mo = M.motif(sp, 21, "network"), plus1 = mo.cols.find((c) => c.p === 1);
ok(plus1.up.length === 1 && plus1.up[0].aa === "P" && plus1.up[0].fs === 1, "proline at +1 is recovered");
ok(mo.cols.every((c) => c.up.concat(c.down).every((x) => Math.abs(x.z) >= 1.96 && x.d > 0)), "motif letters are significant");
for (const ref of ["network", "proteome"]) ok(M.motif(sp, 21, ref).cols.find((c) => c.p === 0).up.length === 0, "the modified residue is not part of the logo");
ok(Math.abs(mo.centre.reduce((t, c) => t + c.fs, 0) - 1) < 1e-9 && mo.centre.every((c) => "STY".includes(c.aa) && c.fr > 0), "modified residues of the set");

console.log(`${checks} checks passed (${N.length} sites, ${E.length} edges).`);
