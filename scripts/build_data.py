"""
Build the data files for the MoDPA network browser.

Reads the association list, the Leiden cluster table and the human FASTA, and writes:

  site/data/modpa-data.js              compact bundle, assigned to window.MODPA_DATA
  site/data/downloads/modpa-nodes.tsv  one row per PTM event (node)
  site/data/downloads/modpa-edges.tsv  one row per association (edge)
  site/data/downloads/README.txt       column descriptions, version, license

The bundle is a .js file (rather than .json) so that index.html runs straight from disk,
with no web server: browsers block fetch() on file:// URLs but not <script src>.

Only edges with qvalue < QMAX are kept. Scores are stored with four decimals and q-values
with three significant digits, in the bundle and in the TSV files alike.

Usage (the defaults point at the files in data/):
    python scripts/build_data.py
    python scripts/build_data.py --edges E.parquet --clusters C.parquet --fasta F.fasta.gz --version 2026-11-24
"""
import argparse
import bisect
import csv
import gzip
import json
import re
from datetime import date
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
QMAX = 0.05
WINDOW = 7  # residues shown on each side of the modified residue
# ionbot searched tryptic peptides with at most two missed cleavages.
MISSED_CLEAVAGES = 2
DATA_LICENSE = "CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)"
ZENODO_DOI = "10.5281/zenodo.18310674"

# Unimod ID -> display name. Names follow N-runs-per-ptm.csv.gz, as documented in
# MoDPAv1.0/4-PTM-pairs-annotation/scripts/_common.py; 535 is the LRGG ubiquitin remnant.
UNIMOD = {
    1: "Acetyl",
    7: "Deamidated",
    21: "Phospho",
    23: "Dehydrated",
    34: "Methyl",
    36: "Dimethyl",
    37: "Trimethyl",
    53: "HNE",
    64: "Succinyl",
    299: "Carboxy",
    535: "GG (ubiquitin)",
}

NODE_COLUMNS = [
    ("node_id", "Identifier of the PTM event: accession|position|residue|Unimod ID."),
    ("uniprot_accession", "UniProtKB accession of the modified protein."),
    ("gene", "Gene name (the accession where no gene name exists)."),
    ("protein_name", "Protein name from UniProtKB."),
    ("position", "Position of the modified residue in the UniProtKB canonical sequence (1-based)."),
    ("residue", "Modified amino acid, one-letter code."),
    ("modification", "Name of the modification."),
    ("unimod_id", "Unimod accession of the modification."),
    ("sequence_window", f"The modified residue with {WINDOW} residues on each side; '_' pads the protein termini."),
    ("leiden_cluster", "Leiden cluster of the PTM event."),
    ("degree", "Number of associations (edges) of the PTM event in the network."),
]
EDGE_COLUMNS = [
    ("node_a", "Identifier of the first PTM event (see modpa-nodes.tsv)."),
    ("node_b", "Identifier of the second PTM event."),
    ("gene_a", "Gene name of the first PTM event."),
    ("site_a", "Residue and position of the first PTM event."),
    ("modification_a", "Modification of the first PTM event."),
    ("gene_b", "Gene name of the second PTM event."),
    ("site_b", "Residue and position of the second PTM event."),
    ("modification_b", "Modification of the second PTM event."),
    ("cosine_similarity", "Association score: cosine similarity of the two latent vectors."),
    ("q_value", f"Benjamini-Hochberg q-value of the association (all edges have q < {QMAX})."),
    ("same_protein", "true if both PTM events are on the same protein."),
    ("residue_distance", "Distance in residues between the two sites; empty for different proteins."),
    ("same_tryptic_peptide",
     f"true if both sites fit on one tryptic peptide with at most {MISSED_CLEAVAGES} missed cleavages "
     "(cleavage after K or R, not before P). Such pairs can be quantified from the same spectra."),
]


def read_fasta(path, wanted):
    """Return {accession: (gene, protein_name, sequence)} for the wanted accessions of a UniProt FASTA."""
    opener = gzip.open if str(path).endswith(".gz") else open
    head = re.compile(r"^>\w+\|([^|]+)\|\S+\s+(.*?)\s+OS=")
    gene_re = re.compile(r"\sGN=(\S+)")
    out, acc, gene, name, seq = {}, None, "", "", []
    with opener(path, "rt") as fh:
        for line in fh:
            if line.startswith(">"):
                if acc:
                    out[acc] = (gene, name, "".join(seq))
                m = head.match(line)
                acc = m.group(1) if m and m.group(1) in wanted else None
                if acc:
                    g = gene_re.search(line)
                    gene, name, seq = (g.group(1) if g else ""), m.group(2), []
            elif acc:
                seq.append(line.strip())
    if acc:
        out[acc] = (gene, name, "".join(seq))
    return out


def window(seq, pos):
    """The residue at 1-based pos with WINDOW residues on each side, padded with '_'."""
    padded = "_" * WINDOW + seq + "_" * WINDOW
    return padded[pos - 1: pos + 2 * WINDOW]


def cleavage_sites(seq):
    """Sorted 1-based positions after which trypsin cleaves: K or R, not followed by P."""
    return [i + 1 for i, aa in enumerate(seq) if aa in "KR" and seq[i + 1: i + 2] != "P"]


def same_peptide(cuts, a, b):
    """True if positions a and b fit on one tryptic peptide with at most MISSED_CLEAVAGES."""
    lo, hi = min(a, b), max(a, b)
    # A cleavage after position c separates the sites when lo <= c < hi.
    return bisect.bisect_left(cuts, hi) - bisect.bisect_left(cuts, lo) <= MISSED_CLEAVAGES


def self_check():
    seq = "AAKBBRPCCKDDKEEKFF"  # cleavage after 3, 10, 13, 16; R6 is followed by P
    cuts = cleavage_sites(seq)
    assert cuts == [3, 10, 13, 16], cuts
    assert same_peptide(cuts, 1, 2) and same_peptide(cuts, 1, 12)  # 0 and 2 missed cleavages
    assert same_peptide(cuts, 3, 14) is False  # the cleavage after a modified K counts as missed
    assert not same_peptide(cuts, 1, 17) and same_peptide(cuts, 17, 11)  # argument order is free
    assert window("ABCDEFGHIJ", 1) == "_______ABCDEFGH" and window("ABCDEFGHIJ", 10)[WINDOW] == "J"


def read_table(path):
    return pd.read_parquet(path) if str(path).endswith(".parquet") else pd.read_csv(path)


def write_tsv(path, columns, rows):
    with open(path, "w", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh, delimiter="\t", lineterminator="\n")
        w.writerow([c for c, _ in columns])
        w.writerows(rows)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--edges", default=str(ROOT / "data" / "2026-11-24-MoDPA-edges 1.parquet"))
    ap.add_argument("--clusters", default=str(ROOT / "data" / "2026-11-24-MoDPA-nodes 1.parquet"))
    ap.add_argument("--fasta", default=str(ROOT / "data" / "human_UP000005640.fasta.gz"))
    ap.add_argument("--version", default="2026-11-24", help="version of the network, shown in the browser")
    ap.add_argument("--out", default=str(ROOT / "site" / "data"))
    a = ap.parse_args()
    self_check()

    edges = read_table(a.edges)
    edges = edges[edges.qvalue < QMAX]
    # Collapse duplicate and reversed pairs, keeping the highest score.
    key = edges[["nodeA", "nodeB"]].apply(lambda r: "__".join(sorted(r)), axis=1)
    edges = edges.assign(key=key).sort_values("Score", ascending=False).drop_duplicates("key")

    clusters = read_table(a.clusters).set_index("name")
    names = sorted(set(edges.nodeA) | set(edges.nodeB),
                   key=lambda s: (s.split("|")[0], int(s.split("|")[1]), s))
    index = {n: i for i, n in enumerate(names)}
    fasta = read_fasta(a.fasta, {n.split("|")[0] for n in names})

    proteins, nodes, cuts, mismatches = {}, [], {}, []
    for n in names:
        acc, pos, res, mod = n.split("|")
        pos = int(pos)
        cl = int(clusters.LeidenCluster[n]) if n in clusters.index else -1
        gene, pname, seq = fasta.get(acc, ("", "", ""))
        if acc not in proteins:
            own = clusters.Gene[n] if n in clusters.index and isinstance(clusters.Gene[n], str) else ""
            # The cluster table cuts gene names at a hyphen (H1-4 -> H1, HLA-A -> HLA); the FASTA repairs those.
            # Where the two sources simply disagree, the cluster table wins and the FASTA name is a search alias.
            if own and gene and gene != own and not gene.startswith(own + "-"):
                proteins[acc] = [own, pname, len(seq), gene]
            else:
                proteins[acc] = [gene or own or acc, pname, len(seq)]
            cuts[acc] = cleavage_sites(seq)
        ok = seq[pos - 1: pos] == res
        if not ok:
            mismatches.append(n)
        nodes.append([acc, pos, res, int(mod), cl, window(seq, pos) if ok else ""])

    # A site that does not match the FASTA points at a different sequence version; a few are tolerated.
    if len(mismatches) > 0.01 * len(nodes):
        raise SystemExit(f"{len(mismatches)} of {len(nodes)} sites do not match the FASTA, e.g. {mismatches[:5]}")
    unknown = sorted({n[3] for n in nodes} - set(UNIMOD))
    if unknown:
        raise SystemExit(f"Unimod IDs without a display name: {unknown}")
    bad = set(mismatches)

    edge_rows, degree = [], [0] * len(nodes)
    for r in edges.itertuples():
        ia, ib = index[r.nodeA], index[r.nodeB]
        na, nb = nodes[ia], nodes[ib]
        pep = (na[0] == nb[0] and r.nodeA not in bad and r.nodeB not in bad
               and same_peptide(cuts[na[0]], na[1], nb[1]))
        edge_rows.append([ia, ib, int(round(r.Score * 10000)), float(f"{r.qvalue:.3g}"), 1 if pep else 0])
        degree[ia] += 1
        degree[ib] += 1

    out = Path(a.out)
    (out / "downloads").mkdir(parents=True, exist_ok=True)
    n_clusters = len({n[4] for n in nodes})
    meta = {
        "version": a.version,
        "built": date.today().isoformat(),
        "qmax": QMAX,
        "minScore": min(e[2] for e in edge_rows) / 10000,
        "window": WINDOW,
        "missedCleavages": MISSED_CLEAVAGES,
        "doi": ZENODO_DOI,
    }
    bundle = {"meta": meta, "mods": {str(k): v for k, v in UNIMOD.items()},
              "columns": {"nodes": NODE_COLUMNS, "edges": EDGE_COLUMNS},
              "proteins": proteins, "nodes": nodes, "edges": edge_rows}
    js = out / "modpa-data.js"
    js.write_text("window.MODPA_DATA=" + json.dumps(bundle, separators=(",", ":")) + ";\n", encoding="utf-8")

    def site(n):
        return f"{n[2]}{n[1]}"

    write_tsv(out / "downloads" / "modpa-nodes.tsv", NODE_COLUMNS, (
        [names[i], n[0], proteins[n[0]][0], proteins[n[0]][1], n[1], n[2], UNIMOD[n[3]], n[3], n[5], n[4], degree[i]]
        for i, n in enumerate(nodes)))
    write_tsv(out / "downloads" / "modpa-edges.tsv", EDGE_COLUMNS, (
        [names[ia], names[ib], proteins[nodes[ia][0]][0], site(nodes[ia]), UNIMOD[nodes[ia][3]],
         proteins[nodes[ib][0]][0], site(nodes[ib]), UNIMOD[nodes[ib][3]], f"{s / 10000:.4f}", q,
         "true" if nodes[ia][0] == nodes[ib][0] else "false",
         abs(nodes[ia][1] - nodes[ib][1]) if nodes[ia][0] == nodes[ib][0] else "",
         "true" if pep else "false"]
        for ia, ib, s, q, pep in edge_rows))

    def describe(columns):
        return "\n".join(f"  {c:<22}{d}" for c, d in columns)

    (out / "downloads" / "README.txt").write_text(f"""MoDPA: Modification-Dependent Protein Associations
Network version {a.version} (files written {meta['built']})

The MoDPA network links post-translational modification (PTM) events whose occupancy
profiles across public mass spectrometry experiments are similar. A node is a PTM event:
one modification on one residue of one protein. An edge joins two PTM events with a
significant positive association (q < {QMAX}).

{len(nodes):,} PTM events on {len(proteins):,} proteins, {len(edge_rows):,} associations, {n_clusters:,} Leiden clusters.

Files (tab-separated, UTF-8, one header line)

modpa-nodes.tsv
{describe(NODE_COLUMNS)}

modpa-edges.tsv
{describe(EDGE_COLUMNS)}

License
  The network data are distributed under {DATA_LICENSE}.
  The code is distributed under the Apache License 2.0.

Archive and code
  Zenodo        https://doi.org/{ZENODO_DOI}
  Analysis code https://github.com/CompOmics/MoDPAv1.0
  Browser code  https://github.com/CompOmics/MoDPA-Network-Browser
""", encoding="utf-8")

    n_pep = sum(e[4] for e in edge_rows)
    print(f"{len(nodes)} nodes, {len(edge_rows)} edges, {len(proteins)} proteins, {n_clusters} clusters -> {js} "
          f"({js.stat().st_size / 1e6:.2f} MB)")
    print(f"{n_pep} same-peptide edges; {len(mismatches)} sites do not match the FASTA: {mismatches[:10]}")


if __name__ == "__main__":
    main()
