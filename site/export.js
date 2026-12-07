/* MoDPA network browser: file exports (TSV, GraphML). Builders return strings; only download() touches the DOM. */
(function () {
  "use strict";

  const M = window.MoDPA;
  if (!M || !M.D) return;
  const X = (M.exp = {});

  const cell = (v) => String(v === undefined || v === null ? "" : v).replace(/[\t\r\n]+/g, " ");
  X.tsv = (cols, records) =>
    cols.join("\t") + "\n" + records.map((r) => cols.map((c) => cell(r[c])).join("\t") + "\n").join("");

  // extra(i) may add columns to a site record, e.g. whether the site is a query seed.
  X.nodesTsv = (sites, extraCols, extra) =>
    X.tsv(M.NODE_COLS.concat(extraCols || []), [...sites].map((i) => Object.assign(M.nodeRecord(i), extra ? extra(i) : null)));
  X.edgesTsv = (edges) => X.tsv(M.EDGE_COLS, edges.map(M.edgeRecord));

  // GraphML opens in Cytoscape (File > Import > Network from File), Gephi, igraph and NetworkX.
  const xml = (v) => String(v).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const NODE_TYPES = { position: "int", unimod_id: "int", leiden_cluster: "int", degree: "int", uniprot_same_modification: "boolean" };
  const EDGE_TYPES = { cosine_similarity: "double", q_value: "double", same_protein: "boolean",
    residue_distance: "int", same_tryptic_peptide: "boolean", known_interaction: "boolean" };
  X.graphml = (sites, edges, description) => {
    const nodeCols = ["label"].concat(M.NODE_COLS.slice(1));
    const edgeCols = M.EDGE_COLS.slice(8);
    const out = ['<?xml version="1.0" encoding="UTF-8"?>', '<graphml xmlns="http://graphml.graphdrawing.org/xmlns">'];
    // A comment, not <desc>: Cytoscape fails on a <desc> before <graph> and takes one inside <graph> as the network name.
    if (description) out.push(`  <!-- ${xml(description).replace(/--+/g, "-")} -->`);
    for (const c of nodeCols) out.push(`  <key id="n_${c}" for="node" attr.name="${c}" attr.type="${NODE_TYPES[c] || "string"}"/>`);
    for (const c of edgeCols) out.push(`  <key id="e_${c}" for="edge" attr.name="${c}" attr.type="${EDGE_TYPES[c] || "string"}"/>`);
    out.push('  <graph id="MoDPA" edgedefault="undirected">');
    const data = (prefix, cols, r) =>
      cols.filter((c) => r[c] !== "").map((c) => `<data key="${prefix}_${c}">${xml(r[c])}</data>`).join("");
    for (const i of sites) {
      const r = M.nodeRecord(i);
      r.label = `${r.gene} ${M.siteLabel(M.N[i])}`;
      out.push(`    <node id="${xml(r.node_id)}">${data("n", nodeCols, r)}</node>`);
    }
    for (const e of edges) {
      const r = M.edgeRecord(e);
      out.push(`    <edge source="${xml(r.node_a)}" target="${xml(r.node_b)}">${data("e", edgeCols, r)}</edge>`);
    }
    out.push("  </graph>", "</graphml>", "");
    return out.join("\n");
  };

  X.download = (content, name, type) => {
    const blob = content instanceof Blob ? content : new Blob([content], { type: type || "text/plain" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
})();
