/* MoDPA network browser: data model, search and subnetwork construction. No DOM access.
   Data: window.MODPA_DATA, written by scripts/build_data.py. Everything is exported on window.MoDPA. */
(function () {
  "use strict";

  const D = window.MODPA_DATA;
  const M = (window.MoDPA = { D });
  if (!D) return;

  // ---------------------------------------------------------------- modifications
  // Colour follows the modification, in the fixed categorical order of the validated palette.
  // The methyl family shares one hue; its members differ by label (me1/me2/me3).
  // Succinyl has three sites and folds into "other" rather than adding a ninth hue.
  const MODSTYLE = {
    21: { v: "--mod-phospho", short: "p" },
    1: { v: "--mod-acetyl", short: "ac" },
    34: { v: "--mod-methyl", short: "me1" },
    36: { v: "--mod-methyl", short: "me2" },
    37: { v: "--mod-methyl", short: "me3" },
    23: { v: "--mod-dehydrated", short: "dh" },
    535: { v: "--mod-gg", short: "ub" },
    299: { v: "--mod-carboxy", short: "cx" },
    7: { v: "--mod-deamidated", short: "cit" },
    53: { v: "--mod-hne", short: "hne" },
    64: { v: "--mod-other", short: "su" },
  };
  const MOD_ORDER = [21, 1, 34, 36, 37, 23, 535, 299, 7, 53, 64];
  const modName = (m) => D.mods[m] || "Unimod " + m;

  // ---------------------------------------------------------------- nodes, edges, indices
  const N = D.nodes.map((r, i) => {
    const [acc, pos, res, mod, cl, win] = r;
    return { i, acc, pos, res, mod, cl, win: win || "", id: `${acc}|${pos}|${res}|${mod}` };
  });
  const E = D.edges.map((r, k) => ({
    k, a: r[0], b: r[1], s: r[2] / 10000, q: r[3], pep: r[4] === 1, intra: N[r[0]].acc === N[r[1]].acc,
  }));
  const adj = N.map(() => []);
  for (const e of E) { adj[e.a].push(e); adj[e.b].push(e); }
  for (const l of adj) l.sort((x, y) => y.s - x.s);
  const other = (e, i) => (e.a === i ? e.b : e.a);

  function push(m, k, v) { const l = m.get(k); l ? l.push(v) : m.set(k, [v]); }
  const byProt = new Map(), byMod = new Map(), byCl = new Map(), byGene = new Map(), byId = new Map();
  for (const n of N) { push(byProt, n.acc, n.i); push(byMod, n.mod, n.i); push(byCl, n.cl, n.i); byId.set(n.id, n.i); }
  // Gene names and aliases, upper case, to accessions. A few gene names map to two accessions.
  for (const [acc, p] of Object.entries(D.proteins)) {
    for (const g of [p[0], p[3]]) if (g && !(byGene.get(g.toUpperCase()) || []).includes(acc)) push(byGene, g.toUpperCase(), acc);
  }
  const resolve = (s) => (D.proteins[s] ? [s] : byGene.get(s) || []);

  // ---------------------------------------------------------------- labels
  M.labelBy = "gene"; // "gene" or "acc"; set by the UI
  const gene = (acc) => D.proteins[acc][0];
  const protLabel = (acc) => (M.labelBy === "acc" ? acc : gene(acc));
  const siteLabel = (n) => `${MODSTYLE[n.mod].short}${n.res}${n.pos}`;
  const fullLabel = (n) => `${protLabel(n.acc)} ${siteLabel(n)}`;

  // ---------------------------------------------------------------- search
  const SUGG = [];
  for (const [acc, p] of Object.entries(D.proteins)) {
    const n = byProt.get(acc).length;
    SUGG.push({ kind: "protein", label: p[0], keys: [p[0].toUpperCase(), acc, (p[3] || "").toUpperCase()].filter(Boolean),
      sub: `${acc}${p[3] ? " · " + p[3] : ""} · ${n} site${n > 1 ? "s" : ""}`, q: { type: "protein", accs: [acc] } });
  }
  for (const m of MOD_ORDER) {
    if (!byMod.has(m)) continue;
    SUGG.push({ kind: "modification", label: modName(m), keys: [modName(m).toUpperCase(), "UNIMOD:" + m],
      sub: `${byMod.get(m).length} sites`, q: { type: "mod", mod: m } });
  }
  for (const [cl, l] of [...byCl].sort((a, b) => a[0] - b[0])) {
    SUGG.push({ kind: "cluster", label: `Cluster ${cl}`, keys: [`CLUSTER ${cl}`], sub: `${l.length} sites`, q: { type: "cluster", cl } });
  }

  // Accepted: node ID, "cluster 12", a modification name, a gene or accession, "TP53 S15", "TP53 pS15",
  // and several proteins ("TP53, MDM2").
  function parseQuery(text) {
    const up = text.trim().toUpperCase();
    if (!up) return null;
    if (byId.has(up)) return { type: "site", i: byId.get(up) };
    let m = up.match(/^CLUSTER\s*(\d+)$/);
    if (m && byCl.has(+m[1])) return { type: "cluster", cl: +m[1] };
    for (const md of MOD_ORDER) {
      if (byMod.has(md) && (modName(md).toUpperCase() === up || up === "UNIMOD:" + md)) return { type: "mod", mod: md };
    }
    if (resolve(up).length) return { type: "protein", accs: resolve(up) };

    const listed = /[,;]/.test(up);
    const tokens = up.split(listed ? /[,;]+/ : /\s+/).map((s) => s.trim()).filter(Boolean);
    const accs = [], missing = [];
    for (const t of tokens) { const r = resolve(t); r.length ? accs.push(...r) : missing.push(t); }
    const many = () => ({ type: "protein", accs: [...new Set(accs)], missing });
    if (tokens.length > 1 && !missing.length) return many();

    // Protein, then an optional modification prefix, an optional residue and a position.
    m = up.match(/^(\S+?)[\s_:|-]+([A-Z0-9]*?)([A-Z])?(\d+)$/);
    if (m && resolve(m[1]).length) {
      const hits = resolve(m[1]).flatMap((acc) => byProt.get(acc)).filter((i) => N[i].pos === +m[4] &&
        (!m[3] || N[i].res === m[3]) && (!m[2] || MODSTYLE[N[i].mod].short.toUpperCase() === m[2]));
      if (hits.length === 1) return { type: "site", i: hits[0] };
      if (hits.length > 1) return { type: "protein", accs: resolve(m[1]) };
    }
    if (listed && accs.length) return many();
    return null;
  }

  function suggestions(text) {
    const up = text.trim().toUpperCase();
    if (!up) return [];
    if (/[,;]/.test(up)) {
      const q = parseQuery(up);
      if (!q || q.type !== "protein") return [];
      return [{ kind: "proteins", label: q.accs.map(gene).join(", "),
        sub: q.missing.length ? `not in the network: ${q.missing.join(", ")}` : `${q.accs.length} proteins`, q }];
    }
    const scored = [];
    for (const s of SUGG) {
      let best = 0;
      for (const k of s.keys) {
        if (k === up) best = Math.max(best, 3);
        else if (k.startsWith(up)) best = Math.max(best, 2);
        else if (up.length >= 3 && k.includes(up)) best = Math.max(best, 1);
      }
      if (best) scored.push([best, s]);
    }
    // Sites of an exactly matched protein, e.g. "TP53 S1" lists TP53 sites starting with S1.
    const m = up.match(/^(\S+)(?:\s+(\S*))?$/);
    if (m) {
      const frag = (m[2] || "").replace(/^[A-Z]{1,3}\d?(?=[A-Z]\d)/, ""); // drop a modification prefix: pS15 -> S15
      for (const acc of resolve(m[1])) for (const i of byProt.get(acc)) {
        const n = N[i];
        if (frag && !`${n.res}${n.pos}`.startsWith(frag) && !String(n.pos).startsWith(frag)) continue;
        scored.push([m[2] ? 2.5 : 0.5, { kind: "site", label: `${gene(n.acc)} ${siteLabel(n)}`,
          sub: `${modName(n.mod)} · cluster ${n.cl}`, q: { type: "site", i } }]);
      }
    }
    scored.sort((a, b) => b[0] - a[0] || a[1].label.localeCompare(b[1].label, undefined, { numeric: true }));
    return scored.slice(0, 14).map((x) => x[1]);
  }

  // ---------------------------------------------------------------- subnetwork of a query
  // o: { t, shell, max, hidden: Set of Unimod IDs, pep, intra }
  const edgeOk = (e, o) => e.s >= o.t && (o.pep || !e.pep) && (o.intra || !e.intra) &&
    !o.hidden.has(N[e.a].mod) && !o.hidden.has(N[e.b].mod);
  function degree(i, o) {
    let d = 0;
    for (const e of adj[i]) if (edgeOk(e, o)) d++;
    return d;
  }
  function seedsFor(q) {
    if (q.type === "protein") return q.accs.flatMap((acc) => byProt.get(acc));
    if (q.type === "site") return [q.i];
    if (q.type === "mod") return byMod.get(q.mod).slice();
    if (q.type === "cluster") return byCl.get(q.cl).slice();
    return [];
  }

  function buildView(q, o) {
    const notes = [];
    if (q.missing && q.missing.length) notes.push(`Not in the network: ${q.missing.join(", ")}.`);
    let seeds = seedsFor(q).filter((i) => !o.hidden.has(N[i].mod));
    const broad = q.type === "mod" || q.type === "cluster";
    if (broad) {
      const before = seeds.length;
      seeds = seeds.filter((i) => degree(i, o) > 0);
      if (seeds.length < before) notes.push(`${before - seeds.length} sites without edges at these settings are hidden.`);
    }
    // In broad views, keep 40% of the node budget for partners, so truncated seeds do not end up isolated.
    const seedCap = broad && o.shell ? Math.floor(o.max * 0.6) : o.max;
    if (seeds.length > seedCap) {
      const deg = new Map(seeds.map((i) => [i, degree(i, o)]));
      seeds.sort((a, b) => deg.get(b) - deg.get(a));
      notes.push(`Showing the ${seedCap} best-connected of ${seeds.length} matching sites. Raise "Max nodes" or the score threshold. Downloads cover the sites shown.`);
      seeds = seeds.slice(0, seedCap);
    }
    const seedSet = new Set(seeds);
    const nodes = new Set(seeds);
    if (o.shell) {
      const cand = new Map();
      for (const i of seeds) for (const e of adj[i]) {
        if (!edgeOk(e, o)) continue;
        const j = other(e, i);
        if (!nodes.has(j) && (!cand.has(j) || cand.get(j) < e.s)) cand.set(j, e.s);
      }
      const ranked = [...cand].sort((a, b) => b[1] - a[1]);
      const room = Math.max(0, o.max - nodes.size);
      if (ranked.length > room) notes.push(`${ranked.length - room} of ${ranked.length} partners not shown (node limit).`);
      for (const [j] of ranked.slice(0, room)) nodes.add(j);
    }
    const edges = [];
    for (const i of nodes) for (const e of adj[i]) {
      if (e.a === i && nodes.has(e.b) && edgeOk(e, o)) edges.push(e);
    }
    edges.sort((x, y) => y.s - x.s);
    return { seeds: seedSet, nodes, edges, notes };
  }

  // Sites associated with both ends of an edge, strongest first.
  function sharedPartners(e, o) {
    const sa = new Map();
    for (const x of adj[e.a]) if (edgeOk(x, o)) sa.set(other(x, e.a), x.s);
    const out = [];
    for (const x of adj[e.b]) {
      const j = other(x, e.b);
      if (edgeOk(x, o) && sa.has(j)) out.push({ j, sa: sa.get(j), sb: x.s });
    }
    return out.sort((x, y) => Math.min(y.sa, y.sb) - Math.min(x.sa, x.sb));
  }

  // ---------------------------------------------------------------- summaries
  // Site counts per modification, in legend order: [[unimod, count], ...].
  function composition(sites) {
    const c = new Map();
    for (const i of sites) c.set(N[i].mod, (c.get(N[i].mod) || 0) + 1);
    return MOD_ORDER.filter((m) => c.has(m)).map((m) => [m, c.get(m)]);
  }
  function topGenes(sites, k) {
    const c = new Map();
    for (const i of sites) c.set(N[i].acc, (c.get(N[i].acc) || 0) + 1);
    return [...c].sort((a, b) => b[1] - a[1] || gene(a[0]).localeCompare(gene(b[0]))).slice(0, k).map(([acc]) => gene(acc));
  }
  let clusterRows = null, proteinRows = null;
  function clusterTable() {
    if (clusterRows) return clusterRows;
    const inner = new Map();
    for (const e of E) if (N[e.a].cl === N[e.b].cl) inner.set(N[e.a].cl, (inner.get(N[e.a].cl) || 0) + 1);
    clusterRows = [...byCl].map(([cl, sites]) => {
      const comp = composition(sites);
      const main = comp.reduce((b, x) => (x[1] > b[1] ? x : b));
      return { cl, sites: sites.length, proteins: new Set(sites.map((i) => N[i].acc)).size, edges: inner.get(cl) || 0,
        comp, main: main[0], mainShare: main[1] / sites.length, top: topGenes(sites, 5) };
    }).sort((a, b) => a.cl - b.cl);
    return clusterRows;
  }
  function proteinTable() {
    if (proteinRows) return proteinRows;
    proteinRows = [...byProt].map(([acc, sites]) => {
      const edges = new Set();
      for (const i of sites) for (const e of adj[i]) edges.add(e.k);
      const p = D.proteins[acc];
      return { acc, gene: p[0], alias: p[3] || "", name: p[1], sites: sites.length, edges: edges.size,
        clusters: new Set(sites.map((i) => N[i].cl)).size, comp: composition(sites) };
    }).sort((a, b) => a.gene.localeCompare(b.gene));
    return proteinRows;
  }

  // ---------------------------------------------------------------- records for tables and downloads
  // Columns are defined once, in scripts/build_data.py, and match site/data/downloads/*.tsv.
  const NODE_COLS = D.columns.nodes.map((c) => c[0]);
  const EDGE_COLS = D.columns.edges.map((c) => c[0]);
  function nodeRecord(i) {
    const n = N[i], p = D.proteins[n.acc];
    return { node_id: n.id, uniprot_accession: n.acc, gene: p[0], protein_name: p[1], position: n.pos, residue: n.res,
      modification: modName(n.mod), unimod_id: n.mod, sequence_window: n.win, leiden_cluster: n.cl, degree: adj[i].length };
  }
  function edgeRecord(e) {
    const a = N[e.a], b = N[e.b];
    return { node_a: a.id, node_b: b.id, gene_a: gene(a.acc), site_a: a.res + a.pos, modification_a: modName(a.mod),
      gene_b: gene(b.acc), site_b: b.res + b.pos, modification_b: modName(b.mod), cosine_similarity: e.s.toFixed(4),
      q_value: e.q, same_protein: e.intra, residue_distance: e.intra ? Math.abs(a.pos - b.pos) : "",
      same_tryptic_peptide: e.pep };
  }

  Object.assign(M, {
    MODSTYLE, MOD_ORDER, modName, N, E, adj, other, byProt, byMod, byCl, byGene, byId, resolve,
    gene, protLabel, siteLabel, fullLabel, parseQuery, suggestions, edgeOk, degree, buildView, sharedPartners,
    composition, topGenes, clusterTable, proteinTable, NODE_COLS, EDGE_COLS, nodeRecord, edgeRecord,
  });
})();
