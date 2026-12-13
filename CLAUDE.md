# CLAUDE.md

Radpausen: PWA, die zu einer GPX-Radstrecke Orte aus OpenStreetMap anzeigt (Bäcker, Supermarkt,
Fast Food, Wasser, Friedhof, Schutzhütte, Picknick, Bank, Fahrradladen, Reparaturstation).
Schwester-App von mohnstollen/spritpreise, gleicher Stil: eine `index.html` ohne Build, deutsche
Oberfläche und Kommentare.

## Aufbau

- `index.html` – die ganze App (Leaflet-Karte, Liste, Einstellungen-Dialog). Kategorien in `CAT`,
  Kürzel identisch mit `scripts/build_data.py`. Modus `S.modus` (`rad` | `wandern`, „zu Fuß“):
  `modusSetzen()`; zu Fuß Gehzeit nach DIN 33466 (`zeitKurve`/`dauer`), ohne Kategorien mit `rad:1`
  (`kats()`, `katAn()`).
- `bsc300.html` – eigene Seite: GPX per Web Bluetooth an den iGPSPORT BSC300 senden. Kernfunktionen
  (CNX-Datei, Prüfsumme, Nachricht) im Skript `#core`, Protokoll in `docs/bsc300-protokoll.md`.
- `sw.js` – App-Cache, Cache angesehener OSM-Kacheln, Web Share Target (`POST ./share`).
- `data/` – wird nur im Workflow erzeugt (nicht eingecheckt): `meta.json` + `t/<y>_<x>.json`,
  Kachel = floor(lat·10)_floor(lon·10). Zeile: `[kat, lat, lon, name, opening_hours, zusatz]`,
  hintere leere Felder fehlen; je Kachel `cc`/`st` (Land/Bundesland für Feiertage).
- `scripts/build_data.py` – pyosmium, OSM → Kacheln. Kategorie-Regeln in `classify()`.
  Bei Änderungen `tests/fixtures/data` neu bauen (siehe README), CI vergleicht per `diff -r`.
- `vendor/` – Leaflet, MapLibre GL (+ maplibre-gl-leaflet) und gebündeltes opening_hours.js
  (`scripts/vendor.sh`), offline nutzbar.

## Android-App und Offline-Karten

- `android/` – Gradle-Projekt (Kotlin, ohne Compose). `app/`: WebView lädt die Web-App aus den
  Assets (Task `webApp` kopiert index.html, karten.js, routing.js, geraet.js, cockpit.js, vendor/ bei jedem Build) über
  `https://appassets.androidplatform.net/`; Brücke `RadpausenAndroid` in `Bruecke.kt`
  (index.html prüft `window.RadpausenAndroid` → `APP`); `Karten.kt` lädt Regionen per
  DownloadManager nach `getExternalFilesDir("karten")`, prüft SHA-256; `/karte/{z}/{x}/{y}.pbf`
  liefert Kacheln aus den PMTiles. `kern/`: reines Kotlin (PMTiles-Leser, Sammlung), JUnit-Tests
  gegen `tests/fixtures/karte*`.
- `karten.js` – nur in der App: Download-Dialog, Vorschlag beim ersten Start, Hinweis an der
  Strecke, MapLibre-Stil (OpenMapTiles-Schema).
- `routing.js` – nur in der App: Routenplanung (Panel `#plan`, Profile `PROFILE` mit Schaltern =
  BRouter-Variablen, `fest` = immer gesetzte Variablen, `m:'wandern'` = Profil zu Fuß
  (`hiking-mountain`), Umschalter `#pmodus`, zuletzt gewähltes Profil je Modus in `rp.routing.wahl`, eigene Profile in `rp.routing.eigene`: Basis + Schalter oder `.brf`-Text →
  `remoteProfile`), Tab „Routen“ (`#routen`, Ablage `rp.routen`: Punkte, Profil, Notiz, Strecke),
  Rundtour, „Als Zwischenziel“ im Orts-Popup (Haken `rpPopupAktion` in index.html). `Routing.kt`
  bindet den BRouter-Dienst (`btools.routingapp`, AIDL in `app/src/main/aidl/`), rechnet im
  Hintergrund, meldet per `rpRouteFertig(id)`; Prüfung der Aufträge in `kern/Routenauftrag.kt`.
  Tests mit nachgebildetem Dienst in `tests/routing.spec.js`.
- `geraet.js` – nur in der App: Knopf „An BSC300 senden“ unter `#sum`, Dialog `#bscdlg`, Fortschritt
  per `rpBsc300({phase,text,anteil})`. Brücke `bsc300()`, `bsc300Senden(json)`, `bsc300Abbrechen()`;
  `Bsc300Sender.kt` (BLE-Ablauf, Rechte in MainActivity), Bytes in `kern/Bsc300.kt` (JUnit-Vektoren
  aus `bsc300.html` – bei Protokolländerungen beide anpassen). Tests in `tests/geraet.spec.js`.
- `cockpit.js` – nur in der App: Fahrradcomputer (`#ck`, Vollbild, eigene MapLibre-Karte mit Stil aus
  karten.js `rpKartenStil()`/`rpMapLibre()`). Abbiegehinweise: BRouter liefert sie mit
  `turnInstructionFormat=osmand` (Routing.kt), `rpHinweiseAusGpx()` → `h` in rp.routen (Kurzform
  `[lat·1e5, lon·1e5, Art, Winkel, Ausfahrt]`), sonst Schätzung aus dem Verlauf. Positionen über
  `rpCockpit.position({lat,lon,v,kurs,gen,t})` (GPS oder Probefahrt), Fahrt in `rp.fahrt`, Brücke
  `akku()`, `vibrieren("an,aus,…")`. Tests in `tests/cockpit.spec.js` (Strecke `fixtures/haken.gpx`).
- Höhenprofil: `hoehenprofil()` in index.html (Strecke in `#sum`, Planung in `#pprofil`).
- `scripts/build_karten.py` – Regionen = Blätter im Geofabrik-Verzeichnis, `pmtiles extract` je
  Region, schreibt `karten.json`; `--routen`: Kacheln aus `scripts/Routen.java` (Planetiler-Profil,
  Ebenen `wanderroute`/`radroute`: rang, ref, name, osmc, mtb) per Byte-Verkettung einfügen
  (`routen_einfuegen`). In karten.js Bänder je Modus, Wegzeichen per `styleimagemissing` →
  `osmcBild()`, Schalter `rp.kroute`; Modus-Haken `rpModusGeaendert` wird verkettet. Workflow `.github/workflows/karten.yml` (Planetiler, Release
  `karten-<Datum>`); `pages.yml` übernimmt `karten.json` auf die Seite und baut die APK.
- Testdaten: `tests/fixtures/make_karte.py` (→ `karte/`, `karte.pmtiles`, `karte-blaetter.pmtiles`),
  `tests/fixtures/karten.json`; Browser-Tests mit nachgebildeter Brücke in `tests/android.spec.js`.

## Pfeilnavi (eigenes Gerät)

- `pfeilnavi/` – Lenker-Navi aus XIAO ESP32-C3 + u-blox M10 + Sharp-Memory-LCD (oder rundes GC9A01), oder CYD
  (ESP32-2432S028R, GPS an CN1), zeigt nur einen Pfeil, Route liegt auf dem Gerät. `firmware/` (PlatformIO,
  `pio run -e sharp|rund|cyd|cyd2usb`, Belegung in `pins.h`, Route-Felder auf dem Heap): Kern `navi.cpp`
  reines C++ (Route `PNV1` lesen, Position auf der Route, Pfeil), `funk.cpp` BLE (NimBLE 2.x), `gps.cpp` (Befehle für u-blox M10/6/8, ATGM336H `$PCAS`, MediaTek `$PMTK` in `ubx.cpp`),
  `anzeige.cpp` (Adafruit_GFX), `ton.cpp` (Töne nach `pn::Melder`, CYD-Lautsprecher IO26). `sender.js` baut die Bytes (Douglas-Peucker, Abzweige wie
  `hinweiseGeometrie()` oder aus Kurzform `h`) und sendet per Web Bluetooth; Seite `senden.html`.
  Format/Ablauf in `pfeilnavi/protokoll.md` – Änderungen immer in sender.js und navi.cpp zugleich.
  Gehäuse `gehaeuse/gehaeuse.scad`.

## Tests

`npx playwright test` (Playwright 1.63, Chromium), ohne Netz: Daten aus `tests/fixtures/data`
über `tests/server.js`, Kartenkacheln nachgebildet, Uhr fest (Montag 9.11.2026).
`python3 -m unittest discover -s tests -p 'test_*.py'` (Kartenbau), `cd android && ./gradlew :kern:test`,
`make -C pfeilnavi/pruefung` (Navigationskern des Pfeilnavi, g++ + node; `make … vorschau` zeichnet die Anzeigen).
