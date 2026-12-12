#!/usr/bin/env python3
"""Kleine Test-Vektorkarte rund um die Teststrecke (kurz.gpx, Breite 49,5°, Länge 10,9–11,0°).

Die Objekte sind ausgedacht, Ebenen und Attribute folgen aber dem OpenMapTiles-Schema, wie es
Planetiler für die echten Offline-Karten erzeugt (water, landcover, transportation, place …).
So lassen sich der Kartenstil in karten.js und der PMTiles-Leser der Android-App ohne Netz testen.

Ausgabe (im Ordner dieses Skripts):
  karte/<z>/<x>/<y>.pbf     Kacheln unkomprimiert (für die Browser-Tests)
  karte.pmtiles             dieselben Kacheln gzip-komprimiert, nur Wurzelverzeichnis
  karte-blaetter.pmtiles    dasselbe mit Blattverzeichnissen (testet den Leser gründlicher)

Aufruf:  pip install pmtiles mapbox-vector-tile shapely
         python3 tests/fixtures/make_karte.py
"""
import gzip
import json
import math
import os
import shutil

import mapbox_vector_tile
import numpy as np
import shapely
from pmtiles.tile import Compression, TileType, serialize_header, zxy_to_tileid
from pmtiles.writer import Writer, build_roots_leaves
from shapely.geometry import LineString, Point, Polygon, box

HERE = os.path.dirname(os.path.abspath(__file__))
BBOX = (10.88, 49.48, 11.02, 49.52)  # W, S, E, N
ZOOMS = range(10, 15)
R = 6378137.0


def merc(lon, lat):
    return lon * np.pi / 180 * R, np.log(np.tan(np.pi / 4 + lat * np.pi / 360)) * R


def rect(w, s, e, n):
    return Polygon([(w, s), (e, s), (e, n), (w, n)])


def line(*pts):
    return LineString(pts)


# (Ebene, Geometrie in lon/lat, Attribute, ab Zoom)
FEATURES = [
    ('water', rect(10.955, 49.485, 10.965, 49.49), {'class': 'lake'}, 10),
    ('water_name', Point(10.96, 49.4875), {'class': 'lake', 'name': 'Testweiher', 'name_de': 'Testweiher'}, 12),
    ('waterway', line((10.88, 49.492), (10.95, 49.4925), (11.02, 49.492)), {'class': 'river', 'name': 'Testbach'}, 10),
    ('landcover', rect(10.97, 49.505, 11.0, 49.515), {'class': 'wood', 'subclass': 'forest'}, 10),
    ('landcover', rect(10.92, 49.503, 10.935, 49.51), {'class': 'grass', 'subclass': 'meadow'}, 11),
    ('landcover', rect(10.94, 49.482, 10.95, 49.488), {'class': 'farmland', 'subclass': 'farmland'}, 11),
    ('landuse', rect(10.905, 49.495, 10.925, 49.507), {'class': 'residential'}, 10),
    ('landuse', rect(10.945, 49.4972, 10.947, 49.4982), {'class': 'cemetery'}, 13),
    ('park', rect(10.98, 49.485, 11.01, 49.495), {'class': 'nature_reserve', 'name': 'Testauen'}, 10),
    ('building', rect(10.91, 49.498, 10.9104, 49.4983), {'render_height': 8}, 14),
    ('building', rect(10.912, 49.4985, 10.9126, 49.4989), {'render_height': 6}, 14),
    ('building', rect(10.915, 49.5012, 10.9155, 49.5016), {'render_height': 10}, 14),
    ('transportation', line((10.88, 49.497), (11.02, 49.497)), {'class': 'primary'}, 10),
    ('transportation_name', line((10.88, 49.497), (11.02, 49.497)),
     {'class': 'primary', 'name': 'Hauptstraße', 'name_de': 'Hauptstraße', 'ref': 'B 4', 'ref_length': 3}, 12),
    ('transportation', line((10.915, 49.495), (10.915, 49.507)), {'class': 'minor'}, 13),
    ('transportation_name', line((10.915, 49.495), (10.915, 49.507)),
     {'class': 'minor', 'name': 'Angerweg', 'name_de': 'Angerweg'}, 14),
    ('transportation', line((10.94, 49.505), (10.99, 49.505)), {'class': 'track', 'surface': 'unpaved'}, 13),
    ('transportation', line((10.9, 49.5), (11.0, 49.5)), {'class': 'path', 'subclass': 'cycleway', 'bicycle': 'designated'}, 13),
    ('transportation_name', line((10.9, 49.5), (11.0, 49.5)),
     {'class': 'path', 'subclass': 'cycleway', 'name': 'Talradweg', 'name_de': 'Talradweg'}, 14),
    ('transportation', line((10.93, 49.494), (10.95, 49.489)), {'class': 'path', 'subclass': 'footway'}, 14),
    ('transportation', line((10.88, 49.515), (11.02, 49.516)), {'class': 'rail', 'subclass': 'rail'}, 10),
    ('boundary', line((10.995, 49.48), (10.995, 49.52)), {'admin_level': 6}, 10),
    ('place', Point(10.915, 49.501), {'class': 'village', 'name': 'Testdorf', 'name_de': 'Testdorf', 'rank': 10}, 10),
    ('place', Point(10.98, 49.5025), {'class': 'hamlet', 'name': 'Kleinberg', 'name_de': 'Kleinberg', 'rank': 12}, 12),
    ('place', Point(10.95, 49.512), {'class': 'town', 'name': 'Teststadt', 'name_de': 'Teststadt', 'rank': 8}, 10),
    ('mountain_peak', Point(10.93, 49.513), {'class': 'peak', 'name': 'Testberg', 'ele': 350}, 12),
    # Markierte Routen wie von scripts/Routen.java (nicht OpenMapTiles, in die Kacheln eingefügt)
    ('wanderroute', line((10.9, 49.5), (10.95, 49.5)),
     {'rang': 1, 'ref': 'E8', 'name': 'E8', 'osmc': 'blue:white:blue_bar:E8:black'}, 10),
    ('wanderroute', line((10.9, 49.5), (10.95, 49.5), (10.99, 49.505)),
     {'rang': 4, 'ref': 'T1', 'name': 'Rundweg Testdorf', 'osmc': 'red:white:red_bar', 'farbe': 'red'}, 10),
    ('radroute', line((10.88, 49.497), (11.02, 49.497)), {'rang': 2, 'ref': 'D5', 'name': 'D-Route 5'}, 10),
    ('radroute', line((10.94, 49.505), (10.99, 49.505)), {'rang': 4, 'mtb': 1, 'name': 'Trail'}, 10),
]


def tile_bounds(z, x, y):
    n = 2 ** z
    w = x / n * 360 - 180
    e = (x + 1) / n * 360 - 180
    nlat = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * y / n))))
    slat = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * (y + 1) / n))))
    return w, slat, e, nlat


def tiles(z):
    n = 2 ** z
    x0 = int((BBOX[0] + 180) / 360 * n)
    x1 = int((BBOX[2] + 180) / 360 * n)

    def ty(lat):
        return int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n)
    for x in range(x0, x1 + 1):
        for y in range(ty(BBOX[3]), ty(BBOX[1]) + 1):
            yield x, y


def make_tile(z, x, y):
    w, s, e, n = tile_bounds(z, x, y)
    mw, ms = merc(w, s)
    me, mn = merc(e, n)
    buf = (me - mw) / 16
    clip = box(mw - buf, ms - buf, me + buf, mn + buf)
    layers = {}
    for name, geom, props, minz in FEATURES:
        if z < minz:
            continue
        g = shapely.transform(geom, lambda c: np.column_stack(merc(c[:, 0], c[:, 1]))).intersection(clip)
        if g.is_empty:
            continue
        layers.setdefault(name, []).append({'geometry': g.wkt, 'properties': props})
    if not layers:
        return None
    return mapbox_vector_tile.encode(
        [{'name': k, 'features': v} for k, v in layers.items()],
        default_options={'quantize_bounds': (mw, ms, me, mn), 'extents': 4096})


def header(min_zoom, max_zoom):
    e7 = lambda v: int(round(v * 1e7))  # noqa: E731
    return {
        'tile_compression': Compression.GZIP, 'tile_type': TileType.MVT,
        'min_zoom': min_zoom, 'max_zoom': max_zoom,
        'min_lon_e7': e7(BBOX[0]), 'min_lat_e7': e7(BBOX[1]), 'max_lon_e7': e7(BBOX[2]), 'max_lat_e7': e7(BBOX[3]),
        'center_zoom': 13, 'center_lon_e7': e7(10.95), 'center_lat_e7': e7(49.5),
    }


def main():
    out = os.path.join(HERE, 'karte')
    shutil.rmtree(out, ignore_errors=True)
    found = []
    for z in ZOOMS:
        for x, y in tiles(z):
            data = make_tile(z, x, y)
            if data is None:
                continue
            os.makedirs(os.path.join(out, str(z), str(x)), exist_ok=True)
            with open(os.path.join(out, str(z), str(x), f'{y}.pbf'), 'wb') as f:
                f.write(data)
            found.append((zxy_to_tileid(z, x, y), gzip.compress(data, mtime=0)))
    found.sort()
    meta = {'name': 'Radpausen-Testkarte', 'attribution': '© OpenMapTiles © OpenStreetMap-Mitwirkende',
            'vector_layers': [{'id': k, 'fields': {}} for k in sorted({f[0] for f in FEATURES})]}

    with open(os.path.join(HERE, 'karte.pmtiles'), 'wb') as f:
        w = Writer(f)
        for tid, data in found:
            w.write_tile(tid, data)
        w.finalize(header(min(ZOOMS), max(ZOOMS)), meta)

    # Gleiche Kacheln, aber Wurzelverzeichnis → Blattverzeichnisse mit je 4 Einträgen
    from pmtiles.tile import Entry
    entries, blob, offset = [], b'', 0
    for tid, data in found:
        entries.append(Entry(tid, offset, len(data), 1))
        blob += data
        offset += len(data)
    root, leaves, _ = build_roots_leaves(entries, 4)
    md = gzip.compress(json.dumps(meta).encode(), mtime=0)
    h = header(min(ZOOMS), max(ZOOMS))
    h.update({
        'addressed_tiles_count': len(entries), 'tile_entries_count': len(entries), 'tile_contents_count': len(entries),
        'clustered': True, 'internal_compression': Compression.GZIP,
        'root_offset': 127, 'root_length': len(root),
        'metadata_offset': 127 + len(root), 'metadata_length': len(md),
        'leaf_directory_offset': 127 + len(root) + len(md), 'leaf_directory_length': len(leaves),
        'tile_data_offset': 127 + len(root) + len(md) + len(leaves), 'tile_data_length': len(blob),
    })
    with open(os.path.join(HERE, 'karte-blaetter.pmtiles'), 'wb') as f:
        f.write(serialize_header(h) + root + md + leaves + blob)
    print(f'{len(found)} Kacheln, Zoom {min(ZOOMS)}–{max(ZOOMS)}')


if __name__ == '__main__':
    main()
