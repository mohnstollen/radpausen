#!/usr/bin/env python3
"""Offline-Karten für die Android-App: eine große Vektorkarte → je Region eine PMTiles-Datei.

Ablauf im Workflow (.github/workflows/karten.yml):
  1. Planetiler baut aus dem OSM-Auszug (Standard: Deutschland) eine Vektorkarte im
     OpenMapTiles-Schema, Zoom 0–14 (karte.pmtiles).
  2. Dieses Skript nimmt die Regionen aus dem Geofabrik-Verzeichnis (index-v1.json): alle Blätter
     unterhalb der gewählten Auszüge. Für Deutschland sind das die Bundesländer, in Bayern,
     Baden-Württemberg und Nordrhein-Westfalen die Regierungsbezirke (Mittelfranken, Oberbayern …) –
     dieselbe Einteilung wie bei OsmAnd.
  3. `pmtiles extract` schneidet je Region alle Kacheln heraus, die sie berühren. Weil alle Regionen
     aus derselben Karte stammen, sind Kacheln im Grenzgebiet in beiden Regionen gleich; die App
     nimmt einfach die erste Region, die eine Kachel hat.
  4. karten.json listet die Regionen mit Größe, Prüfsumme und vereinfachtem Umriss (für den
     Standort-Vorschlag, den Hinweis an der Strecke und den Download-Dialog in karten.js).

Aufruf:
  python3 build_karten.py --index index-v1.json --auszug europe/germany --karte karte.pmtiles \\
      --pmtiles ./pmtiles --aus karten/ --version 2026-12-02 \\
      --url https://github.com/<user>/radpausen/releases/download/karten-2026-12-02/
"""
import argparse
import hashlib
import json
import math
import os
import subprocess
import sys
from collections import defaultdict
from urllib.parse import urlparse

from shapely.geometry import MultiPolygon, Polygon, mapping, shape

# Geofabrik nennt Länder englisch, Bundesländer und Bezirke deutsch
NAMEN = {
    'Germany': 'Deutschland', 'Austria': 'Österreich', 'Switzerland': 'Schweiz', 'Liechtenstein': 'Liechtenstein',
    'Netherlands': 'Niederlande', 'Belgium': 'Belgien', 'Luxembourg': 'Luxemburg', 'France': 'Frankreich',
    'Denmark': 'Dänemark', 'Poland': 'Polen', 'Czech Republic': 'Tschechien', 'Italy': 'Italien',
    'Europe': 'Europa',
}
# Umriss für die App: auf etwa 1 km vereinfacht, Koordinaten auf etwa 100 m gerundet
VEREINFACHEN = 0.01
STELLEN = 3


def auszug_pfad(url):
    """Download-Adresse → Name des Auszugs wie in der Workflow-Variable EXTRACTS.

    https://download.geofabrik.de/europe/germany/bremen/bremen-latest.osm.pbf → europe/germany/bremen
    (ältere Form ohne eigenen Ordner: …/europe/germany/bremen-latest.osm.pbf)
    """
    teile = urlparse(url).path.strip('/').removesuffix('-latest.osm.pbf').split('/')
    if len(teile) >= 2 and teile[-1] == teile[-2]:
        teile.pop()
    return '/'.join(teile)


def regionen(index, auszuege):
    """Blatt-Regionen unter den Auszügen (z. B. "europe/germany") aus dem Geofabrik-Verzeichnis.

    Rückgabe: [{id, name, pfad: [Namen der Ebenen darüber], geom: shapely-Geometrie}], sortiert nach Pfad.
    """
    feats = {f['properties']['id']: f for f in index['features']}
    kinder = defaultdict(list)
    for f in index['features']:
        if f['properties'].get('parent'):
            kinder[f['properties']['parent']].append(f['properties']['id'])

    def finden(auszug):
        # Die IDs sind nicht immer der letzte Pfadteil – die Download-Adresse ist eindeutig
        for gid, f in feats.items():
            if auszug_pfad(f['properties'].get('urls', {}).get('pbf', '')) == auszug.strip('/'):
                return gid
        raise SystemExit(f'Auszug {auszug} nicht im Geofabrik-Verzeichnis gefunden')

    def name(gid):
        n = feats[gid]['properties']['name']
        return NAMEN.get(n, n)

    out = []

    def gehen(gid, pfad):
        if kinder[gid]:
            for k in kinder[gid]:
                gehen(k, pfad + [name(gid)])
            return
        url = feats[gid]['properties'].get('urls', {}).get('pbf', '')
        rid = os.path.basename(url).removesuffix('-latest.osm.pbf') or gid.replace('/', '-')
        geom = feats[gid].get('geometry')
        if not geom:
            print(f'{gid}: kein Umriss, übersprungen', file=sys.stderr)
            return
        out.append({'id': rid, 'name': name(gid), 'pfad': pfad, 'geom': shape(geom)})

    for a in auszuege:
        gid = finden(a)
        # Ein Auszug ohne Unterteilung ist selbst die einzige Region (Pfad leer)
        gehen(gid, [])
    ids = [r['id'] for r in out]
    doppelt = {i for i in ids if ids.count(i) > 1}
    if doppelt:
        raise SystemExit(f'Regionen doppelt: {sorted(doppelt)}')
    return sorted(out, key=lambda r: (r['pfad'], r['name']))


def umriss(geom):
    """Vereinfachter Umriss als MultiPolygon-Koordinaten [[[ [lon, lat], … ], Löcher …], …]."""
    g = geom.simplify(VEREINFACHEN, preserve_topology=True)
    teile = list(g.geoms) if isinstance(g, MultiPolygon) else [g] if isinstance(g, Polygon) else []
    r = lambda c: [round(c[0], STELLEN), round(c[1], STELLEN)]  # noqa: E731
    return [[[r(c) for c in ring.coords] for ring in [p.exterior, *p.interiors]] for p in teile if not p.is_empty]


def grenzen(geom):
    w, s, e, n = geom.bounds
    f = 10 ** STELLEN
    return [math.floor(w * f) / f, math.floor(s * f) / f, math.ceil(e * f) / f, math.ceil(n * f) / f]


def sha256(pfad):
    h = hashlib.sha256()
    with open(pfad, 'rb') as f:
        for b in iter(lambda: f.read(1 << 20), b''):
            h.update(b)
    return h.hexdigest()


def pmtiles_extract(pmtiles, karte, region_json, ziel):
    subprocess.run([pmtiles, 'extract', karte, ziel, f'--region={region_json}'], check=True)


def bauen(regs, karte, aus, url, version, extract):
    """Je Region extract(karte, region.geojson, ziel) aufrufen und das Verzeichnis zurückgeben."""
    os.makedirs(aus, exist_ok=True)
    eintraege = []
    for r in regs:
        datei = r['id'] + '.pmtiles'
        rjson = os.path.join(aus, r['id'] + '.geojson')
        with open(rjson, 'w') as f:
            json.dump({'type': 'Feature', 'properties': {}, 'geometry': mapping(r['geom'])}, f)
        ziel = os.path.join(aus, datei)
        extract(karte, rjson, ziel)
        os.remove(rjson)
        groesse = os.path.getsize(ziel)
        print(f'{"/".join(r["pfad"] + [r["name"]])}: {groesse / 2**20:.0f} MB', file=sys.stderr)
        eintraege.append({
            'id': r['id'], 'name': r['name'], 'pfad': r['pfad'], 'datei': datei,
            'bytes': groesse, 'sha256': sha256(ziel),
            'bbox': grenzen(r['geom']), 'poly': umriss(r['geom']),
        })
    return {'v': version, 'url': url, 'maxzoom': 14,
            'quelle': '© OpenMapTiles © OpenStreetMap-Mitwirkende, ODbL', 'regionen': eintraege}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--index', required=True, help='Geofabrik index-v1.json')
    ap.add_argument('--auszug', action='append', required=True, help='z. B. europe/germany (mehrfach möglich)')
    ap.add_argument('--karte', required=True, help='Vektorkarte aller Auszüge (PMTiles)')
    ap.add_argument('--pmtiles', default='pmtiles', help='Programm pmtiles (go-pmtiles)')
    ap.add_argument('--aus', required=True, help='Ausgabeordner: <id>.pmtiles und karten.json')
    ap.add_argument('--url', required=True, help='Adresse, unter der die Dateien liegen (mit / am Ende)')
    ap.add_argument('--version', required=True, help='Datenstand, z. B. 2026-12-02')
    a = ap.parse_args()
    with open(a.index) as f:
        regs = regionen(json.load(f), [x for s in a.auszug for x in s.split()])
    k = bauen(regs, a.karte, a.aus, a.url, a.version,
              lambda karte, rj, ziel: pmtiles_extract(a.pmtiles, karte, rj, ziel))
    with open(os.path.join(a.aus, 'karten.json'), 'w') as f:
        json.dump(k, f, ensure_ascii=False, separators=(',', ':'))
    print(f'{len(k["regionen"])} Regionen, zusammen {sum(r["bytes"] for r in k["regionen"]) / 2**30:.1f} GB', file=sys.stderr)


if __name__ == '__main__':
    main()
