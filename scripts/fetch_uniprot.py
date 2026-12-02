"""
Download the UniProtKB annotations that the browser shows next to the network.

Fetches three fields for every reviewed human entry of UniProtKB (Swiss-Prot): modified residues,
cross-links and binary interaction partners. The query does not depend on the network, so the file
serves any version of it. The result is written to data/uniprot_human_reviewed_<release>.tsv.gz;
scripts/build_data.py reads the most recent such file.

UniProtKB is distributed under CC BY 4.0. Run this script again to move to a newer release.

Usage:
    python scripts/fetch_uniprot.py
"""
import shutil
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
QUERY = "(organism_id:9606) AND (reviewed:true)"
FIELDS = "accession,ft_mod_res,ft_crosslnk,cc_interaction"


def main():
    url = "https://rest.uniprot.org/uniprotkb/stream?" + urllib.parse.urlencode(
        {"query": QUERY, "fields": FIELDS, "format": "tsv", "compressed": "true"})
    with urllib.request.urlopen(url, timeout=600) as response:
        release = response.headers.get("X-UniProt-Release")
        if not release:
            raise SystemExit("The response carries no X-UniProt-Release header.")
        out = ROOT / "data" / f"uniprot_human_reviewed_{release}.tsv.gz"
        with open(out, "wb") as fh:
            shutil.copyfileobj(response, fh)
    print(f"UniProtKB release {release} -> {out} ({out.stat().st_size / 1e6:.1f} MB)")


if __name__ == "__main__":
    main()
