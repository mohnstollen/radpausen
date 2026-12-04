"""Tests für scripts/build_karten.py (Regionen aus dem Geofabrik-Verzeichnis, Kartenverzeichnis).

Aufruf:  python3 -m unittest discover -s tests -p 'test_*.py'
"""
import json
import math
import os
import shutil
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'scripts'))
import build_karten  # noqa: E402

FX = os.path.join(os.path.dirname(__file__), 'fixtures')
GF = 'https://download.geofabrik.de/'


def feat(gid, name, parent, pfad, geom):
    # Geofabrik legt jeden Auszug in einen eigenen Ordner: europe/germany/bremen/bremen-latest.osm.pbf
    return {'type': 'Feature', 'geometry': geom,
            'properties': {'id': gid, 'name': name, 'parent': parent,
                           'urls': {'pbf': f'{GF}{pfad}/{pfad.split("/")[-1]}-latest.osm.pbf'}}}


def rect(w, s, e, n):
    return {'type': 'Polygon', 'coordinates': [[[w, s], [e, s], [e, n], [w, n], [w, s]]]}


def kreis(lon, lat, r, n=400):
    pts = [[lon + r * math.cos(2 * math.pi * i / n), lat + r * math.sin(2 * math.pi * i / n)] for i in range(n)]
    return {'type': 'MultiPolygon', 'coordinates': [[pts + [pts[0]]]]}


INDEX = {'type': 'FeatureCollection', 'features': [
    feat('europe', 'Europe', None, 'europe', rect(-30, 30, 50, 75)),
    feat('germany', 'Germany', 'europe', 'europe/germany', rect(5.8, 47.2, 15.1, 55.1)),
    feat('austria', 'Austria', 'europe', 'europe/austria', rect(9.5, 46.3, 17.2, 49.1)),
    feat('bayern', 'Bayern', 'germany', 'europe/germany/bayern', rect(8.9, 47.2, 13.9, 50.6)),
    feat('mittelfranken', 'Mittelfranken', 'bayern', 'europe/germany/bayern/mittelfranken', kreis(10.8, 49.4, 0.6)),
    feat('oberfranken', 'Oberfranken', 'bayern', 'europe/germany/bayern/oberfranken', rect(10.4, 49.8, 12.1, 50.6)),
    feat('baden-wuerttemberg', 'Baden-Württemberg', 'germany', 'europe/germany/baden-wuerttemberg', rect(7.5, 47.5, 10.5, 49.8)),
    feat('freiburg-regbez', 'Regierungsbezirk Freiburg', 'baden-wuerttemberg',
         'europe/germany/baden-wuerttemberg/freiburg-regbez', rect(7.5, 47.5, 8.9, 48.7)),
    feat('berlin', 'Berlin', 'germany', 'europe/germany/berlin', rect(13.1, 52.3, 13.8, 52.7)),
]}


class Regionen(unittest.TestCase):
    def test_blaetter_unter_deutschland(self):
        r = build_karten.regionen(INDEX, ['europe/germany'])
        self.assertEqual([(x['id'], x['name'], x['pfad']) for x in r], [
            ('berlin', 'Berlin', ['Deutschland']),
            ('freiburg-regbez', 'Regierungsbezirk Freiburg', ['Deutschland', 'Baden-Württemberg']),
            ('mittelfranken', 'Mittelfranken', ['Deutschland', 'Bayern']),
            ('oberfranken', 'Oberfranken', ['Deutschland', 'Bayern']),
        ])

    def test_mehrere_auszuege_und_auszug_ohne_unterteilung(self):
        r = build_karten.regionen(INDEX, ['europe/germany/berlin', 'europe/austria'])
        self.assertEqual([(x['id'], x['name'], x['pfad']) for x in r], [('berlin', 'Berlin', []), ('austria', 'Österreich', [])])

    def test_auszug_pfad(self):
        self.assertEqual(build_karten.auszug_pfad(f'{GF}europe/germany/bremen/bremen-latest.osm.pbf'), 'europe/germany/bremen')
        self.assertEqual(build_karten.auszug_pfad(f'{GF}europe/germany/bremen-latest.osm.pbf'), 'europe/germany/bremen')
        self.assertEqual(build_karten.auszug_pfad(f'{GF}europe/europe-latest.osm.pbf'), 'europe')
        # Die ID kommt weiter aus dem Dateinamen
        idx = {'type': 'FeatureCollection', 'features': [
            {'type': 'Feature', 'geometry': rect(0, 0, 1, 1), 'properties': {
                'id': 'us/alaska', 'name': 'Alaska', 'parent': None,
                'urls': {'pbf': f'{GF}north-america/us/alaska-latest.osm.pbf'}}}]}
        self.assertEqual([r['id'] for r in build_karten.regionen(idx, ['north-america/us/alaska'])], ['alaska'])

    def test_unbekannter_auszug(self):
        with self.assertRaises(SystemExit):
            build_karten.regionen(INDEX, ['europe/atlantis'])


class Verzeichnis(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp()

    def tearDown(self):
        shutil.rmtree(self.tmp)

    def test_karten_json(self):
        aufrufe = []

        def extract(karte, region, ziel):
            with open(region) as f:
                aufrufe.append((karte, json.load(f)['geometry']['type'], os.path.basename(ziel)))
            shutil.copy(os.path.join(FX, 'karte.pmtiles'), ziel)

        regs = build_karten.regionen(INDEX, ['europe/germany/bayern'])
        k = build_karten.bauen(regs, 'deutschland.pmtiles', self.tmp, 'https://example.org/k/', '2026-12-02', extract)
        self.assertEqual(aufrufe, [('deutschland.pmtiles', 'MultiPolygon', 'mittelfranken.pmtiles'),
                                   ('deutschland.pmtiles', 'Polygon', 'oberfranken.pmtiles')])
        self.assertEqual(sorted(os.listdir(self.tmp)), ['mittelfranken.pmtiles', 'oberfranken.pmtiles'])
        self.assertEqual((k['v'], k['url'], k['maxzoom']), ('2026-12-02', 'https://example.org/k/', 14))
        m = k['regionen'][0]
        self.assertEqual((m['id'], m['name'], m['pfad'], m['datei']), ('mittelfranken', 'Mittelfranken', ['Bayern'], 'mittelfranken.pmtiles'))
        self.assertEqual(m['bytes'], os.path.getsize(os.path.join(FX, 'karte.pmtiles')))
        self.assertEqual(m['sha256'], build_karten.sha256(os.path.join(FX, 'karte.pmtiles')))
        self.assertEqual(m['bbox'], [10.2, 48.8, 11.4, 50.0])
        # Umriss vereinfacht: aus 400 Punkten werden deutlich weniger, gerundet auf drei Stellen
        ring = m['poly'][0][0]
        self.assertLess(len(ring), 100)
        self.assertGreater(len(ring), 20)
        self.assertTrue(all(round(c, 3) == c for p in ring for c in p))
        self.assertEqual(k['regionen'][1]['poly'], [[[[10.4, 49.8], [12.1, 49.8], [12.1, 50.6], [10.4, 50.6], [10.4, 49.8]]]])


if __name__ == '__main__':
    unittest.main()
