#!/usr/bin/env python3
"""Change le numéro de version partout et ajoute une ligne au journal.
Usage :  python3 tools/bump_version.py 1.0.1 "Description courte du changement"
"""
import re, sys, datetime, pathlib
root = pathlib.Path(__file__).resolve().parent.parent
if len(sys.argv) < 2 or not re.fullmatch(r"\d+\.\d+\.\d+", sys.argv[1]):
    sys.exit("Usage : bump_version.py X.Y.Z \"description\"")
v, note = sys.argv[1], (sys.argv[2] if len(sys.argv) > 2 else "Mise à jour")
p = root / "js/version.js"
p.write_text(re.sub(r'WGP_VERSION="[^"]*"', f'WGP_VERSION="{v}"', p.read_text(encoding="utf-8")), encoding="utf-8")
p = root / "index.html"
p.write_text(re.sub(r'(\.(?:js|css))\?v=[\d.]+', r'\1?v=' + v, p.read_text(encoding="utf-8")), encoding="utf-8")
p = root / "CHANGELOG.md"
txt = p.read_text(encoding="utf-8")
p.write_text(txt.replace("\n## ", f"\n## {v} · {datetime.date.today()}\n- {note}\n\n## ", 1), encoding="utf-8")
print("Version", v, "appliquée. Publiez ensuite le dossier sur le serveur.")
