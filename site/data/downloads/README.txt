MoDPA: Modification-Dependent Protein Associations
Network version 2026-12-06 (files written 2026-12-07)

The MoDPA network links post-translational modification (PTM) events whose occupancy
profiles across public mass spectrometry experiments are similar. A node is a PTM event:
one modification on one residue of one protein. An edge joins two PTM events with a
significant positive association (q < 0.05).

5,138 PTM events on 1,731 proteins, 20,843 associations, 624 Leiden clusters.

Files (tab-separated, UTF-8, one header line)

modpa-nodes.tsv
  node_id                    Identifier of the PTM event: accession|position|residue|Unimod ID.
  uniprot_accession          UniProtKB accession of the modified protein.
  gene                       Gene name (the accession where no gene name exists).
  protein_name               Protein name from UniProtKB.
  position                   Position of the modified residue in the UniProtKB canonical sequence (1-based).
  residue                    Modified amino acid, one-letter code.
  modification               Name of the modification.
  unimod_id                  Unimod accession of the modification.
  sequence_window            The modified residue with 7 residues on each side; '_' pads the protein termini.
  leiden_cluster             Leiden cluster of the PTM event.
  degree                     Number of associations (edges) of the PTM event in the network.
  uniprot_annotation         Modified residue and cross-link annotations of this residue in UniProtKB, separated by ' | '; empty if none.
  uniprot_same_modification  true if UniProtKB annotates this residue with the same modification.

modpa-edges.tsv
  node_a                     Identifier of the first PTM event (see modpa-nodes.tsv).
  node_b                     Identifier of the second PTM event.
  gene_a                     Gene name of the first PTM event.
  site_a                     Residue and position of the first PTM event.
  modification_a             Modification of the first PTM event.
  gene_b                     Gene name of the second PTM event.
  site_b                     Residue and position of the second PTM event.
  modification_b             Modification of the second PTM event.
  cosine_similarity          Association score: cosine similarity of the two latent vectors.
  q_value                    Benjamini-Hochberg q-value of the association (all edges have q < 0.05).
  same_protein               true if both PTM events are on the same protein.
  residue_distance           Distance in residues between the two sites; empty for different proteins.
  same_tryptic_peptide       true if both sites fit on one tryptic peptide with at most 2 missed cleavages (cleavage after K or R, not before P). Such pairs can be quantified from the same spectra.
  known_interaction          true if UniProtKB lists the two proteins as binary interaction partners; empty for sites on the same protein.
  shared_enzyme              Enzymes that UniProtKB names for the modification of both sites, separated by ', '; empty if none.

Annotations
  The columns uniprot_annotation, uniprot_same_modification, known_interaction and
  shared_enzyme come from UniProtKB/Swiss-Prot release 2026_04 (https://www.uniprot.org,
  CC BY 4.0). They are not part of the MoDPA analysis. An annotation in parentheses, such
  as (by similarity), is not based on direct experimental evidence.

License
  The network data are distributed under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/).
  The code is distributed under the Apache License 2.0.

Archive and code
  Zenodo        https://doi.org/10.5281/zenodo.18310673
  Analysis code https://github.com/CompOmics/MoDPAv1.0
  Browser code  https://github.com/CompOmics/MoDPA-Network-Browser
