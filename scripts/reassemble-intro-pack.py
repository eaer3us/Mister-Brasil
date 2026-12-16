#!/usr/bin/env python3
"""Remonta packs divididos em partes (upload via conector tem limite).

Roda no prepare do npm ci, antes do passo que extrai a intro como
arquivo real e antes do cap sync. Sem partes, nao faz nada.
"""
import glob, os
assets = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "www", "assets")
for part1 in sorted(glob.glob(os.path.join(assets, "*.part1"))):
    base = part1[:-len(".part1")]
    partes = sorted(glob.glob(base + ".part*"))
    with open(base, "w", encoding="utf-8") as out:
        for parte in partes:
            out.write(open(parte, encoding="utf-8").read())
    for parte in partes:
        os.remove(parte)
    print("pack remontado:", os.path.basename(base), os.path.getsize(base), "bytes")
