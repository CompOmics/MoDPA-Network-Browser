# MoDPA Network Browser

The MoDPA Network Browser is a web application to search, inspect and download the MoDPA network:
associations between post-translational modification (PTM) events, inferred from public mass
spectrometry data. It is the web resource of the MoDPA publication and runs at
<https://iomics.ugent.be/tabloidproteome>.

A node of the network is a PTM event: one modification on one residue of one protein. An edge joins
two PTM events whose occupancy profiles across experiments are similar (cosine similarity of
variational autoencoder latent vectors, q < 0.05). The analysis that produces the network is in
[CompOmics/MoDPAv1.0](https://github.com/CompOmics/MoDPAv1.0).

## What the browser does

- **Overview.** The start page shows the network at cluster level, with one circle per cluster.
- **Search** a protein (gene name or UniProt accession), a single site, several proteins at once,
  a modification or a Leiden cluster, and show the matching subnetwork with its first-shell partners.
  A pasted list of proteins and sites, for example the regulated sites of an experiment, gives the
  associations among them.
- **Inspect** every site and association: score, q-value, sequence window, cluster, shared partners,
  and links to UniProt, AlphaFold DB, PhosphoSitePlus, Scop3P and STRING.
- **Compare with UniProtKB.** Each site shows the modified residue annotation of UniProtKB, and each
  association shows whether the two proteins are known interaction partners or whether the two sites
  share a modifying enzyme.
- **Collapse** the sites of each protein into one node. For a single protein, the sites are drawn
  along the sequence, with arcs between associated sites.
- **Read the data** behind each view in sortable tables, and browse all clusters and proteins.
- **Download** each view as tab-separated files, as GraphML for Cytoscape, or as a PNG or SVG image
  with a legend, and download the complete network.

A node is labeled with its gene name, its residue and position, and the Unimod accession of its
modification in square brackets: `TP53 S392 [21]`. The legend and the details panel name the
modifications.

The layout places a node by its strongest associations, keeps the sites of one protein together in
one box, and packs separate parts of a network next to each other. Sites of a query without any
association are counted on a button under the network instead of being drawn one by one. The address
of a view records the query and the settings, and the layout of a view is reproducible, so a shared
link shows the same picture.

## Data and license

The complete network is in [`site/data/downloads`](site/data/downloads):

| File | Content |
|---|---|
| `modpa-nodes.tsv` | One row per PTM event: protein, position, residue, modification, sequence window, cluster, degree, UniProtKB annotation |
| `modpa-edges.tsv` | One row per association: the two PTM events, cosine similarity, q-value, same-protein and UniProtKB annotations |
| `README.txt` | Column descriptions, network version and license |

The network data are distributed under the
[Creative Commons Attribution 4.0 International license (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/).
The code in this repository is distributed under the [Apache License 2.0](LICENSE).
The data and the analysis code are archived on Zenodo: <https://doi.org/10.5281/zenodo.18310673>.

The annotation columns come from UniProtKB/Swiss-Prot (CC BY 4.0) and are not part of the MoDPA
analysis; `README.txt` names the release.

## Run the browser locally

The browser is a static site without a build step or a server component. Open `site/index.html`
in a web browser, or serve the folder:

```
python -m http.server 8000 --directory site
```

To deploy the browser, copy the content of `site/` to any web server. All paths are relative, so
the site works from a subfolder. The page loads nothing from other servers, with one exception: the
SVG export fetches cytoscape-svg from the jsDelivr content delivery network when it is first used.

## Rebuild the data

`scripts/build_data.py` reads the association list, the Leiden cluster table, the human FASTA and
the UniProtKB annotations from `data/`, and writes the data bundle of the browser
(`site/data/modpa-data.js`) and the download files. It requires Python with pandas and pyarrow.

```
python scripts/build_data.py
python scripts/build_data.py --edges EDGES.parquet --clusters NODES.parquet --fasta HUMAN.fasta.gz --version 2026-12-06
node scripts/stamp_assets.js
node tests/test_model.js
```

The edge table needs the columns `nodeA`, `nodeB`, `Score` and `qvalue`, and the cluster table the
columns `name`, `LeidenCluster` and `Gene`. Node names have the form
`accession|position|residue|Unimod ID`, for example `P04637|392|S|21`. The script checks every site
against the FASTA sequence, adds a sequence window to every site, and marks the pairs of sites that
fit on one tryptic peptide with at most two missed cleavages.

`scripts/stamp_assets.js` writes a version, derived from the content of each file, behind the file
names in `site/index.html` (`app.js?v=466db25b`). A browser therefore loads the new file after an
update instead of a stored copy. Run it after every change to a file in `site/`; the tests fail
when a version is out of date.

A site that does not match the FASTA points at a protein whose sequence changed in UniProtKB after
the search. `data/sequence_overrides.fasta` holds the earlier sequence of such a protein, with a
UniProtKB header, and replaces the FASTA entry. It currently holds RAB12 (Q6IQ22), sequence
version 3. Sites of these proteins get no UniProtKB annotation, as the annotations follow the
current sequence.

`scripts/fetch_uniprot.py` downloads the modified residues, cross-links and binary interaction
partners of all reviewed human UniProtKB entries to `data/uniprot_human_reviewed_<release>.tsv.gz`.
The build uses the most recent of these files. Run the script again to move to a newer release.

`tests/test_model.js` checks the built data, the search, the subnetwork construction, the layout
and the exports, and needs only Node.js. Among other things, it verifies that the exports of the
browser are identical to the download files.

## Repository layout

| Path | Content |
|---|---|
| `site/index.html`, `site/style.css` | Page structure, the About and Data pages, and styles |
| `site/model.js` | Data model, search and subnetwork construction (no DOM access) |
| `site/layout.js` | Layout of a view: units, backbone, force layout, packing (no DOM access) |
| `site/export.js` | TSV and GraphML export |
| `site/app.js` | User interface |
| `site/vendor/` | Third-party libraries (Cytoscape.js and the fCoSE layout, MIT license); see `VERSIONS.txt` |
| `site/data/` | Data bundle and download files, written by `scripts/build_data.py` |
| `scripts/` | Data build, UniProtKB download and file versions |
| `tests/` | Checks of the data model and the exports |
| `data/` | Input files of `scripts/build_data.py` |

The SVG export uses cytoscape-svg (GPL-3.0), which is not part of this repository.

## Citation

If you use MoDPA, please cite:

Massignani E, Tichshenko N, Velghe K, Martens L. MoDPA: Inferring Modification-dependent Protein
Associations from Uniformly Reprocessed Mass Spectrometry. Manuscript submitted.

## Contact

Please report problems and questions through the
[issue tracker](https://github.com/CompOmics/MoDPA-Network-Browser/issues).
MoDPA is developed by the [CompOmics](https://www.compomics.com/) group at VIB and Ghent University.
