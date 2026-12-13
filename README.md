# Radpausen

GPX-Strecke laden und sehen, was am Weg liegt: Bäcker, Supermärkte, Fast Food, Trinkwasser,
Friedhöfe (meist mit Wasserhahn), Schutzhütten, Picknickplätze, Bänke, Fahrradläden und
Reparaturstationen – mit Kilometer, Abstand zur Strecke und ob bei deiner Ankunft geöffnet ist.

Eine Web-App (PWA) ohne Build-Schritt: `index.html` mit Leaflet, offline-fähig, auf Android
installierbar. Dazu eine **Android-App** mit herunterladbaren **Offline-Karten** (siehe unten). Die
Ortsdaten kommen aus OpenStreetMap und werden monatlich von GitHub Actions aufbereitet; es gibt
keine Abfragen an Overpass oder kostenpflichtige Dienste.

## Benutzung

- **GPX öffnen:** über 📂, per Ziehen und Ablegen (Desktop) oder auf Android nach der Installation
  („Zum Startbildschirm hinzufügen“) über *Teilen → Radpausen* aus Komoot, bikerouter, Dateien …
- **Liste:** Orte nach Kilometer, „100 m links · an 10:20 · offen bis 18:00“. Antippen zeigt den Ort
  auf der Karte, mit Link zur Navigation.
- **Chips oben:** Kategorien ein-/ausblenden (Bänke sind anfangs aus – es gibt sehr viele).
- **Warnungen:** lange Abschnitte ohne Essen oder ohne Wasser (Schwellen in den Einstellungen).
- **Höhenprofil** unter der Zusammenfassung, wenn die Strecke Höhenangaben hat: Antippen oder
  Darüberfahren zeigt Kilometer und Höhe und markiert die Stelle auf der Karte; unterwegs zeigt eine
  blaue Linie die eigene Position.
- **⚙️ Einstellungen:** unterwegs mit dem Rad oder zu Fuß, Kategorien, Abstand zur Strecke
  (50–1000 m), Ø-Geschwindigkeit bzw. Gehtempo und Abfahrt (für die Ankunftszeiten), gespeicherte
  Touren, Export.
- **🥾 Zu Fuß (Wandern):** Gehzeit nach DIN 33466 statt festem Schnitt – 4 km/h in der Ebene,
  300 Hm/h bergauf, 500 Hm/h bergab, gerechnet wird die größere der Zeiten für Strecke und Höhe plus
  die Hälfte der kleineren (bis zu jedem Ort, also auch für die Ankunftszeiten). Ein anderes
  Gehtempo ändert alle drei Werte im selben Verhältnis. Fahrradläden und Reparaturstationen sind
  ausgeblendet, „Navigieren“ öffnet die Fußgänger-Navigation.
- **📍 Unterwegs:** verfolgt den eigenen Standort auf der Strecke; Ankunftszeiten rechnen dann ab jetzt,
  vorbeigefahrene Orte werden ausgegraut, oben steht der Abstand zum nächsten Ort je Kategorie.
- **Export:** Strecke plus angezeigte Orte als GPX-Wegpunkte, z. B. für den Radcomputer.

## Android-App mit Offline-Karten

Die App (`android/`) ist dieselbe Oberfläche wie die Web-App, eingepackt in eine WebView, plus
Vektorkarten zum Herunterladen – ähnlich wie bei OsmAnd:

- **Kleinteilige Regionen:** Bundesländer, in Bayern, Baden-Württemberg und Nordrhein-Westfalen die
  Regierungsbezirke (also z. B. nur Mittelfranken statt ganz Bayern). Die Einteilung kommt aus dem
  Geofabrik-Verzeichnis.
- **Erster Start:** Die App fragt nach dem Standort und bietet die Region dazu an („In deiner Nähe:
  Mittelfranken“ mit Größe und Download-Knopf). Ohne Standort öffnet sich die Liste aller Regionen.
- **⚙️ Einstellungen → Offline-Karten → Karten verwalten:** Vorschläge (Standort, aktuelle Strecke),
  installierte Karten mit Größe, Aktualisieren und Löschen, alle Regionen als Baum, freier Speicher,
  „Nur über WLAN“. Die Downloads laufen über den Android-Download-Manager weiter, auch wenn die App
  geschlossen ist, und werden per Prüfsumme kontrolliert.
- **Strecke außerhalb der Karten:** Über der Liste erscheint „Offline-Karte fehlt für …“ mit
  Download-Knopf. Beim Herunterladen einer Region werden auch deren Ortsdaten gespeichert.
- **Karte:** Wo eine Offline-Karte liegt, zeichnet die App sie selbst (MapLibre GL, Radwege blau
  gestrichelt, Feldwege braun, Pfade rot gepunktet); außerhalb bleibt die OSM-Karte aus dem Netz.
- **Markierte Routen:** Mit dem Rad zeigt die Karte die ausgeschilderten Radrouten als violettes
  Band unter den Wegen (Fernrouten kräftiger, MTB-Routen orange) mit Nummer bzw. Namen; zu Fuß die
  Wanderwege als rotes Band mit ihrem **Wegzeichen** aus `osmc:symbol` (z. B. roter Balken auf Weiß,
  „E8“ auf blauem Balken), das die App selbst zeichnet. Fernwege ab mittlerem Zoom, lokale Wege erst
  näher heran. Abschaltbar unter ⚙️ Einstellungen → Offline-Karten.
- GPX aus anderen Apps öffnen (*Teilen → Radpausen* oder *Öffnen mit*), Export als Datei,
  Bildschirm bleibt bei 📍 Unterwegs an.
- **🚴 Cockpit (Fahrradcomputer):** *Losfahren* unter der Strecke öffnet eine Vollbildansicht zum
  Abfahren der Route (siehe unten).
- **An den BSC300 senden:** Knopf *🚲 An BSC300 senden* unter der Strecke – die App spricht selbst
  per Bluetooth mit dem Radcomputer (siehe unten).

**Installieren:** unter *Releases* die neueste `radpausen.apk` (Release „Radpausen 1.<Nr>“) laden und
öffnen. Ohne Signaturschlüssel (siehe unten) gibt es die APK nur als Artefakt `radpausen-apk` der
Workflow-Läufe – die Debug-APK daraus lässt sich installieren, aber nicht über eine Version aus
einem anderen Lauf hinweg aktualisieren.

**Updates:** Die App schaut einmal am Tag bei GitHub nach einer neuen Version und zeigt dann unten
„Radpausen 1.<Nr> ist da“. *Ansehen* zeigt die Änderungen, *Jetzt aktualisieren* lädt die APK
(geprüft per SHA-256) und übergibt sie dem Paketinstaller von Android – beim ersten Mal fragt
Android, ob Radpausen Apps installieren darf. Von Hand: ⚙️ Einstellungen → App → *Nach Updates
suchen*. Das klappt nur mit Releases, die mit demselben Schlüssel signiert sind.

### Routenplanung offline (mit BRouter)

Die App plant Radrouten offline über die App [BRouter](https://github.com/abrensch/brouter)
(F-Droid oder Play Store), die als Dienst im Hintergrund rechnet. Radpausen bringt keine eigene
Routing-Engine und keine Routing-Daten mit.

1. **BRouter installieren** und einmal öffnen: Speicherort wählen, dann im *Download Manager* die
   Routing-Kacheln laden (5°×5°, für Mittelfranken `E10_N45`, ca. 200 MB).
2. In Radpausen **🧭** (oben) oder „Route planen“ antippen, auf der Karte Start und Ziel setzen.
   **Zwischenziele:** auf die blaue Route tippen – der Punkt kommt an dieser Stelle dazu, nicht ans
   Ende; Tippen neben die Route verlängert sie (neues Ziel). Punkte lassen sich verschieben und per
   Antippen entfernen, ↶ macht den letzten Schritt rückgängig, ⇅ kehrt die Richtung um;
   „📍 Start hier“ setzt den Start auf den Standort. **↻ Rundtour** macht den Start zum Ziel (nochmal
   antippen hebt es auf); weitere Punkte kommen dann vor das Ziel. Unter der Länge steht das
   Höhenprofil der Route.
3. **Profil:** Rennrad (`fastbike`), Trekking, Gravel, MTB – jeweils mit eigenen Schaltern unter
   *Optionen*, z. B. „Ausgeschilderten Radrouten folgen“, „Wenig Verkehr“, „Wenig Höhenmeter“,
   „Städte umfahren“, „Unbefestigte Wege bevorzugen“, „Keine Fähren“. Die Schalter setzen Variablen
   des BRouter-Profils (`extraParams`), Profil und Schalter merkt sich die App.
   **Zu Fuß** (Umschalter über den Profilen, wie in den Einstellungen): Wandern und Bergwandern,
   beide mit BRouters `hiking-mountain`. *Wandern* erlaubt Wege bis zur Schwierigkeit T2
   (`sac_scale` = Bergwandern), Schalter „Anspruchsvolle Bergwege erlauben (T3)“, „Markierten
   Wanderwegen folgen“, „Naturwege statt Asphalt und Straßen“, „Bei Nässe“ u. a.; *Bergwandern*
   bevorzugt Bergwege (T2) bis T3, auf Wunsch bis T4 (Alpinwandern). Neben der Länge steht die
   Gehzeit. Die Planung merkt sich das zuletzt gewählte Profil je Modus; das Öffnen oder Bearbeiten
   einer Wanderroute schaltet auf „zu Fuß“.
   **Eigene Profile** (unter *Optionen*): „⭐ Als eigenes Profil speichern“ legt das aktuelle Profil
   mit seinen Schaltern unter eigenem Namen ab (z. B. „Feierabend“ = Rennrad + wenig Verkehr).
   „📄 Profildatei laden“ übernimmt eine BRouter-Profildatei (`.brf`), z. B. ein angepasstes Profil
   aus brouter.de; sie geht bei jeder Berechnung als `remoteProfile` an BRouter. Schalter dafür liest
   die App aus den kommentierten Variablen der Datei (`# %name% | Beschreibung | boolean`).
4. **Übernehmen** macht die Route zur aktuellen Strecke mit Orten entlang der Route, Export als GPX
   usw. wie bei einer geladenen Strecke, und speichert sie im Tab **Routen**.
5. **Ort als Zwischenziel:** Bei einer geplanten Route hat das Popup jedes Orts (Bäcker,
   Wasserstelle …) „➕ Als Zwischenziel“ – die Planung öffnet sich mit dem Ort an der passenden
   Stelle, BRouter führt die Route dort vorbei.
6. **Tab „Routen“:** alle übernommenen Routen mit Länge, Höhenmetern, Profil und Datum. Antippen
   öffnet eine Route als Strecke, „✏️ Bearbeiten“ in der Planung, „📝 Name & Notiz“ benennt sie und
   speichert einen eigenen Kommentar (steht auch in der Zusammenfassung), 🗑 löscht sie. Die Routen
   liegen im Speicher der App (nicht in der Liste der zuletzt geöffneten Touren, die nur zwölf hält).

Grenzen: Gibt es eine Routing-Kachel nicht, meldet die App, welche in BRouter fehlt. Ältere
BRouter-Versionen kennen manche Schalter oder das Gravel- bzw. Wanderprofil nicht (dann wirken die Schalter
nicht bzw. die App meldet das fehlende Profil). „Ort als Zwischenziel“ gibt es nur für in der App
geplante Routen, nicht für geladene GPX-Dateien. Im Browser gibt es die Planung nicht.

### Cockpit: Strecke abfahren

*🚴 Losfahren (Cockpit)* unter der geöffneten oder geplanten Strecke – ein Fahrradcomputer, falls der
eigene leer ist. Der Bildschirm bleibt an.

- **Nächster Abzweig** mit Pfeil und Entfernung (danach folgende, wenn sie dicht dahinter liegen).
  Routen aus der Planung bringen die Abbiegehinweise von BRouter mit (auch Kreisverkehr mit Ausfahrt);
  bei anderen GPX-Dateien werden Abzweige aus dem Verlauf geschätzt (Richtungswechsel ab 35°) – dann
  steht das unten auf der Karte. Routen, die vor dieser Version geplant wurden, einmal neu übernehmen.
- **Karte** nah (Zoom 16, mit +/− änderbar), in Fahrtrichtung gedreht, eigene Position im unteren
  Drittel; 🧭 schaltet auf Norden oben. Offline-Karte, wo eine geladen ist, sonst OSM.
- **Von der Strecke abgekommen** (ab etwa 50 m): rote Leiste mit Pfeil und Entfernung zurück, kurzes
  Vibrieren.
- **Werte:** Tempo und Ø ohne Pausen, Restweg und gefahrene km, Ankunft und Restzeit, noch zu fahrende
  Höhenmeter und aktuelle Steigung, Fahr- und Pausenzeit, Uhrzeit und Akku.
- **Ankunft** nach Streckenprofil: Strecke ÷ Ø-Geschwindigkeit (Einstellungen) plus 10 min je 100 Hm
  bergauf; nach den ersten Kilometern passt sich die Schätzung an das eigene Tempo an (ohne Pausen).
- **Höhenvorschau** der nächsten 5 km, **nächste Pausenorte** je Art mit „offen“/„zu“ bei Ankunft,
  **Sonnenuntergang** mit Warnung, wenn die Ankunft danach liegt.
- **Probefahrt:** spielt die Strecke im Zeitraffer ab (×10, Tippen auf das Schild: ×30, ×1) – zum
  Ausprobieren zu Hause. Zählt nicht zur Fahrt.
- Die Fahrt (Zeit, km, Pausen) bleibt beim Schließen erhalten; *Fahrt neu* setzt sie zurück. Beendet
  Android die App im Hintergrund, öffnet sich das Cockpit beim nächsten Start wieder. Bei
  ausgeschaltetem Bildschirm gibt es keine Positionen (das kommt mit den Ansagen).

### Offline-Karten bauen

`.github/workflows/karten.yml` („Offline-Karten“, monatlich und per *Run workflow*):
[Planetiler](https://github.com/onthegomap/planetiler) baut aus dem Geofabrik-Auszug eine Vektorkarte
im OpenMapTiles-Schema (Zoom 0–14, ohne Hausnummern und POIs). Ein zweiter Lauf mit dem eigenen
Profil `scripts/Routen.java` (`java -cp planetiler.jar scripts/Routen.java --osm-path=… --output=…`)
sammelt die Wege der Routen-Relationen `route=hiking|foot` und `route=bicycle|mtb` in die Ebenen
`wanderroute` und `radroute` (Rang aus `network`, Nummer, Name, Wegzeichen); `scripts/build_karten.py
--routen` fügt sie in die Kacheln der Karte ein (Vektorkacheln lassen sich einfach aneinanderhängen).
`build_karten.py` schneidet dann mit `pmtiles extract` je Region eine PMTiles-Datei heraus und schreibt `karten.json` (Größe,
Prüfsumme, vereinfachter Umriss). Alles landet in einem Release `karten-<Datum>`; die zwei neuesten
bleiben. Danach baut der Workflow die Seite neu, die `karten.json` des neuesten Kartenstands
mitveröffentlicht – dort sucht die App nach Karten und Updates.

Auf anderen Branches macht der Workflow bei Änderungen am Kartenbau oder -stil einen Probelauf mit
Bremen und prüft den Kartenstil mit echten Kacheln (`tests/karte-echt.spec.js`, Bildschirmfotos im
Artefakt `karten-probe`). Weitere Länder: `EXTRACTS` in `karten.yml` ergänzen.

### Signaturschlüssel (einmalig, für Releases mit Updates)

```bash
keytool -genkeypair -v -keystore radpausen.jks -alias radpausen -keyalg RSA -keysize 4096 -validity 20000
```

```bash
base64 -w0 radpausen.jks | gh secret set ANDROID_KEYSTORE
```

```bash
gh secret set ANDROID_KEYSTORE_PASSWORD
```

```bash
gh secret set ANDROID_KEY_ALIAS --body radpausen
```

Ist das Schlüssel-Passwort ein anderes als das des Keystores, zusätzlich `ANDROID_KEY_PASSWORD`.
Den Keystore gut aufheben: Ohne ihn lassen sich installierte Apps nicht mehr aktualisieren. Danach
veröffentlicht „Tests, Ortsdaten und Seite“ auf dem Standard-Branch jede geänderte App als Release.

### Lokal bauen

```bash
cd android && ./gradlew :kern:test :app:assembleDebug
```

Braucht JDK 17+ und das Android SDK (`ANDROID_HOME` oder `android/local.properties`). `kern/` (der
PMTiles-Leser) ist reines Kotlin und lässt sich auch ohne SDK testen: `./gradlew :kern:test`.

## An den iGPSPORT BSC300 senden

`bsc300.html` lädt eine GPX-Strecke per Web Bluetooth direkt auf den Radcomputer – ohne die
Hersteller-App, ohne Konto, ohne Server. Erreichbar über *⚙️ Einstellungen → Export* oder direkt
unter `…/bsc300.html`. Braucht Chrome (Android oder Desktop); in Brave vorher
`brave://flags/#brave-web-bluetooth-api` einschalten, unter Linux zusätzlich
`chrome://flags/#enable-experimental-web-platform-features`. Die Hersteller-App darf dabei nicht
mit dem Gerät verbunden sein. Das Protokoll steht in [docs/bsc300-protokoll.md](docs/bsc300-protokoll.md).

Wegpunkte aus der GPX-Datei lassen sich versuchsweise mitsenden; ob der BSC300 sie anzeigt, ist offen.

**In der Android-App** geht es ohne Browser: *🚲 An BSC300 senden* unter der geöffneten oder
geplanten Strecke (oder *⚙️ Einstellungen → Export*). Die WebView kann kein Web Bluetooth, deshalb
sendet die App selbst (`Bsc300Sender.kt`, Bytes aus `kern/Bsc300.kt`, dieselben wie `bsc300.html`).
Beim ersten Mal fragt Android nach „Geräte in der Nähe“ (bis Android 11: Standort). Die App sucht
nach Geräten, deren Name mit „BSC“ oder „iGS“ beginnt, und merkt sich das Gerät nach dem ersten
erfolgreichen Senden. Optional gehen die angezeigten Orte als Wegpunkte mit (Versuch). Den Dialog
kann man während der Übertragung schließen; das Ergebnis erscheint trotzdem.

## Offline

- Die App selbst cacht der Service Worker.
- Ortsdaten liegen als Kacheln von 0,1° × 0,1° (ca. 11 × 7 km) unter `data/t/`. Beim Öffnen einer
  Strecke lädt die App nur die Kacheln entlang der Strecke und speichert sie; danach geht es ohne Netz.
- Kartenkacheln, die man sich angesehen hat, bleiben im Cache (bis 3.000 Stück). Ein gezieltes
  Vorladen der Karte entlang der Strecke gibt es in der Web-App nicht – die Kachelserver von
  OpenStreetMap erlauben das nicht. Ganze Regionen offline gibt es in der Android-App.

## Ortsdaten

`.github/workflows/pages.yml` lädt den Geofabrik-Auszug (Standard: Deutschland), filtert ihn mit
`osmium tags-filter` und baut mit `scripts/build_data.py` die Kacheln. Welche OSM-Tags in welche
Kategorie fallen, steht in `classify()` in diesem Skript. Jede Kachel nennt ihr Bundesland, damit
Feiertage in Öffnungszeiten (`PH off`) richtig ausgewertet werden.

Weitere Länder: in der Workflow-Variable `EXTRACTS` ergänzen, z. B. `europe/germany europe/austria`.

## Einrichten (einmalig)

1. *Settings → Pages → Build and deployment → Source:* **GitHub Actions**.
2. Workflow „Tests, Ortsdaten und Seite“ laufen lassen (läuft auch bei jedem Push auf den
   Standard-Branch und monatlich). Danach ist die App unter `https://<user>.github.io/radpausen/` erreichbar.

## Entwicklung

```bash
npm ci
npx playwright test
```

Die Tests laufen gegen `tests/fixtures/data`, gebaut aus `tests/fixtures/sample.osm`:

```bash
pip install -r scripts/requirements.txt
python3 scripts/build_data.py tests/fixtures/sample.osm tests/fixtures/data --version 2026-11-01
```

`tests/fixtures/make_karte.py` baut die kleine Test-Vektorkarte (ausgedachte Objekte im
OpenMapTiles-Schema) für die Tests der Android-Teile, `tests/fixtures/karten.json` ist ein
Kartenverzeichnis dazu. Tests des Kartenbaus: `python3 -m unittest discover -s tests -p 'test_*.py'`.

`scripts/vendor.sh` erzeugt `vendor/` neu (Leaflet, MapLibre GL, opening_hours.js),
`scripts/make_icons.py` die Symbole (auch die der Android-App).

## Daten und Lizenzen

- Orte und Karte: © [OpenStreetMap-Mitwirkende](https://www.openstreetmap.org/copyright), ODbL
- Routenplanung: [BRouter](https://github.com/abrensch/brouter) als eigene App (MIT), Radpausen nutzt
  nur dessen Dienst-Schnittstelle (AIDL)
- Offline-Karten: Schema © [OpenMapTiles](https://openmaptiles.org) (BSD-3/CC-BY), gebaut mit Planetiler
- [Leaflet](https://leafletjs.com) (BSD-2-Clause), [MapLibre GL JS](https://maplibre.org) (BSD-3-Clause)
  mit maplibre-gl-leaflet (ISC), [opening_hours.js](https://github.com/opening-hours/opening_hours.js)
  (LGPL-3.0, gebündelt mit suncalc und i18next) – Lizenztexte in `vendor/`
