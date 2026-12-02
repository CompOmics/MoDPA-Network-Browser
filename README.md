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

- **Search** a protein (gene name or UniProt accession), a single site, several proteins at once,
  a modification or a Leiden cluster, and show the matching subnetwork with its first-shell partners.
- **Inspect** every site and association: score, q-value, sequence window, cluster, shared partners,
  and links to UniProt, AlphaFold DB, PhosphoSitePlus, Scop3P and STRING.
- **Switch** between a view with one node per PTM site and a view with one node per protein.
- **Read the data** behind each view in sortable tables, and browse all clusters and proteins.
- **Download** each view as tab-separated files, as GraphML for Cytoscape, or as a PNG or SVG image
  with a legend, and download the complete network.

## Data and license

The complete network is in [`site/data/downloads`](site/data/downloads):

| File | Content |
|---|---|
| `modpa-nodes.tsv` | One row per PTM event: protein, position, residue, modification, sequence window, cluster, degree |
| `modpa-edges.tsv` | One row per association: the two PTM events, cosine similarity, q-value, same-protein annotations |
| `README.txt` | Column descriptions, network version and license |

The network data are distributed under the
[Creative Commons Attribution 4.0 International license (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/).
The code in this repository is distributed under the [Apache License 2.0](LICENSE).
The data and the analysis code are archived on Zenodo: <https://doi.org/10.5281/zenodo.18310674>.

## Run the browser locally

The browser is a static site without a build step or a server component. Open `site/index.html`
in a web browser, or serve the folder:

```
python -m http.server 8000 --directory site
```

To deploy the browser, copy the content of `site/` to any web server. All paths are relative, so
the site works from a subfolder.

## Rebuild the data

`scripts/build_data.py` reads the association list, the Leiden cluster table and the human FASTA
from `data/`, and writes the data bundle of the browser (`site/data/modpa-data.js`) and the
download files. It requires Python with pandas and pyarrow.

```
python scripts/build_data.py
python scripts/build_data.py --edges EDGES.parquet --clusters NODES.parquet --fasta HUMAN.fasta.gz --version 2026-11-24
```

The edge table needs the columns `nodeA`, `nodeB`, `Score` and `qvalue`, and the cluster table the
columns `name`, `LeidenCluster` and `Gene`. Node names have the form
`accession|position|residue|Unimod ID`, for example `P04637|392|S|21`. The script checks every site
against the FASTA sequence, adds a sequence window to every site, and marks the pairs of sites that
fit on one tryptic peptide with at most two missed cleavages.

## Repository layout

| Path | Content |
|---|---|
| `site/index.html`, `site/style.css` | Page structure, the About and Data pages, and styles |
| `site/model.js` | Data model, search and subnetwork construction (no DOM access) |
| `site/export.js` | TSV and GraphML export |
| `site/app.js` | User interface |
| `site/vendor/` | Third-party libraries (Cytoscape.js and the fCoSE layout, MIT license); see `VERSIONS.txt` |
| `site/data/` | Data bundle and download files, written by `scripts/build_data.py` |
| `data/` | Input files of `scripts/build_data.py` |

The SVG export uses cytoscape-svg (GPL-3.0), which is not part of this repository. The page loads it
from a content delivery network when available; all other functions work without it.

## Citation

If you use MoDPA, please cite:

Massignani E, Tichshenko N, Velghe K, Martens L. MoDPA: Inferring Modification-dependent Protein
Associations from Uniformly Reprocessed Mass Spectrometry. Manuscript submitted.

## Contact

Please report problems and questions through the
[issue tracker](https://github.com/CompOmics/MoDPA-Network-Browser/issues).
MoDPA is developed by the [CompOmics](https://www.compomics.com/) group at VIB and Ghent University.
