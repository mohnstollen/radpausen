# Pfeilnavi

Ein kleines Navi für den Lenker. Es zeigt nur einen Pfeil. Die Route liegt auf dem Gerät, unterwegs
braucht es kein Handy. Gebaut wird es aus ESP32, GPS, Akku, Anzeige und einem gedruckten Gehäuse – oder für den schnellen
Prototyp aus einem „Cheap Yellow Display“ (CYD) plus GPS, siehe [Variante CYD](#variante-cyd).
Die Route kommt einmal per Bluetooth aus dem Browser (`senden.html`), später auch aus Radpausen.

**Stand: Skizze.** Die Firmware kompiliert, ist aber noch nie auf echter Hardware gelaufen.
Navigationskern, Routenformat und Sendeseite sind auf dem Rechner getestet.

![Was die Anzeige zeigt](bilder/anzeige.png)

Von links oben nach rechts unten:
- **folgen:** Der Pfeil zeigt 40 m voraus.
- **stand:** Hohl, weil die Richtung unsicher ist.
- **Abzweige:** links, leicht rechts, scharf links, Kreisverkehr, Wenden. Der Abbiegepfeil erscheint ab 250 m vor dem Abzweig, bei schneller Fahrt früher (30 s Fahrzeit, bei 36 km/h also 300 m), und zeigt die Entfernung als Zahl: über 200 m in 50-m-Schritten, darunter in 10-m-Schritten, die letzten 25 m „jetzt“. Zwischen den Abzweigen steht der gerade Pfeil.
- **jetzt blinkt:** Bei der Ankündigung kehrt sich das Bild einmal um (CYD: grüne LED, Piepton). Auf den letzten 25 m blinkt es im Sekundentakt, das CYD piept dreimal.
- **wenden**
- **abseits:** Der Pfeil zeigt zurück zur Route und blinkt.
- **Ziel:** Rechts oben das Akku-Symbol, wenn er knapp wird.
- **GPS sucht, keine Route, Empfang, Akkustand.**

## Inhalt

| Pfad | Was |
|---|---|
| `firmware/` | PlatformIO-Projekt, Build-Ziele `sharp` und `rund` (XIAO ESP32-C3) sowie `cyd` und `cyd2usb` (Cheap Yellow Display). `navi.cpp` (Kern, reines C++), `gps.cpp`, `anzeige.cpp`, `funk.cpp` (Bluetooth), `main.cpp`, Belegung in `pins.h` |
| `sender.js` | Strecke aufbereiten (vereinfachen, Abzweige schätzen, Format `PNV1`) und per Web Bluetooth senden |
| `senden.html` | Seite zum Senden einer GPX-Datei (Chrome/Edge, auch am Handy) |
| `protokoll.md` | Routenformat, Bluetooth-Dienst, wie der Pfeil berechnet wird |
| `pruefung/` | Tests auf dem Rechner: `make` fährt Testrouten simuliert ab; `make vorschau` zeichnet alle Anzeigen als Bild |
| `gehaeuse/gehaeuse.scad` | Gehäuse zum Drucken (OpenSCAD, parametrisch) |

Browser-Test der Sendeseite mit nachgebildetem Gerät: `tests/pfeilnavi.spec.js`.

## Stückliste (BOM)

Die Preise stammen aus der Recherche am 12.12.2026 und sind ohne Gewähr. Lieferbarkeit und Preis
vor dem Kauf prüfen. Die Shops sind Beispiele.

### Elektronik

| # | Teil | Menge | ca. Preis | Bezugsquelle (Beispiele) | Hinweis |
|---|---|---|---|---|---|
| 1 | **Seeed XIAO ESP32-C3** | 1 | 7,90 € | [BerryBase](https://www.berrybase.de/en/seeed-xiao-esp32c3-tiny-mcu-board-with-wlan-and-ble), [Elektor](https://elektor.com/products/seeed-studio-xiao-esp32c3) (12,95 €) | Lädt den LiPo über USB-C, Antenne liegt bei. 21 × 17,8 mm |
| 2a | **Anzeige „sharp“: Adafruit SHARP Memory Display 1,3″ 168×144** (Art. 3502) | 1 | 25–39 € | [The Pi Hut](https://thepihut.com/products/adafruit-sharp-memory-display-breakout-1-3-168x144-monochrome-ada3502) (£24), [Robot Italy](https://robot-italy.com/en/products/3502-adafruit-sharp-memory-display-breakout-1-3-168x144-monochrome) (36,53 €), [Adafruit](https://www.adafruit.com/product/3502) ($25) | In der Sonne hervorragend lesbar, braucht kaum Strom, **ohne Licht**. In DE knapp: [BerryBase.ch](https://www.berrybase.ch/fr/adafruit-sharp-memory-display-breakout-1.3-168x144-monochrom) listet es, war aber nicht lieferbar. Beim Kauf auf die Nummer 3502 achten (das ältere 96×96 gibt es nicht mehr) |
| 2b | *oder* **Anzeige „rund“: GC9A01 1,28″ 240×240** | 1 | 10,99 € | [AZ-Delivery](https://az-delivery.de/en/products/1-28-zoll-rundes-tft-display) | Leuchtet, also nachts gut. In praller Sonne schwächer, Licht kostet 15–25 mA |
| 3 | **GPS: HGLRC M100 Mini** (u-blox M10, Keramikantenne, 15 × 15 mm) | 1 | 17,59 € | [Rotorama](https://rotorama.com/product/hglrc-m100-mini-gps), [studioSPORT](https://www.studiosport.fr/products/module-gps-m100-mini-hglrc) (19,90 €) | Drohnen-Modul. Versorgungsspannung am Datenblatt prüfen: Es muss mit 3,3 V laufen, denn der 5-V-Pin des XIAO ist im Akkubetrieb tot |
| 4 | **LiPo 3,7 V 1000 mAh** mit JST-PH | 1 | ca. 6 € | [exp-tech](https://exp-tech.de/en/products/37v-1000mah-lithium-polymer-akku-mit-jst-ph-anschluss) (5,11 € netto); kleiner: [BerryBase 500 mAh](https://www.berrybase.de/lp-503035-lithium-polymer-lipo-akku-3-7v-500mah-mit-2-pin-jst-stecker) | Mit Schutzschaltung. Maße messen und in `gehaeuse.scad` eintragen (`akku`). **Polarität des Steckers prüfen** – sie ist nicht genormt |
| 5 | Schiebeschalter (8,6 × 4,3 mm, z. B. SS12D00) | 1 | < 1 € | [BerryBase](https://www.berrybase.de/schiebeschalter-printmontage-on-on-2-stellig-8.6x4.3x4mm-gerade) | Trennt den Akku, wenn das Gerät länger liegt |
| 6 | Kurzhubtaster 6 × 6 mm | 1 | < 0,50 € | jeder Elektronikshop | An/Aus, Akkustand |
| 7 | Widerstände 220 kΩ | 2 | Cent | jeder Elektronikshop | Spannungsteiler zum Akku-Messen |
| 8 | Silikonlitze 0,14 mm² (26–28 AWG), Schrumpfschlauch, doppelseitiges Schaumklebeband | – | ca. 5 € | – | – |

### Mechanik und Druck

| # | Teil | Menge | ca. Preis | Bezugsquelle (Beispiele) | Hinweis |
|---|---|---|---|---|---|
| 9 | Gewindeeinsätze M2 (Loch 3,2 mm, ~4 mm lang) | 4 | Set 10–12 € | [ruthex M2 bei Galaxus](https://www.galaxus.de/en/s4/product/ruthex-gewindeeinsatz-m2-nuts-washers-42703729), [Prusa M2 kurz, 100 Stk.](https://www.prusa3d.com/de/produkt/gewindeeinsatze-m2-kurz-100-stuck/) | Lochmaß des Herstellers in `insert_d` eintragen |
| 10 | Zylinderkopfschrauben M2 × 16–18 (Edelstahl) | 4 | Cent | – | Länge am gedruckten Gehäuse nachmessen |
| 11 | Acrylglas 1,5 mm, 32 × 28 mm | 1 | Reststück | Baumarkt | Ritzen und brechen, einkleben (UV-Kleber oder klarer Dichtkleber). Gedrucktes „klares“ PETG ist zu trüb |
| 12 | O-Ringe ~3 mm Schnur oder starke Gummibänder | 2 | Cent | – | Für den gedruckten Lenkersattel |
| 13 | Filament: PETG oder ASA (Gehäuse), TPU 95A (Dichtung, Tasterkappe, USB-Stopfen) | – | vorhanden | – | ASA hält UV besser aus |
| *opt.* | Garmin-kompatible Out-Front-Halterung | 1 | 10–35 € | z. B. [SRAM Out-Front](https://www.mantel.com/at/sram-out-front-lenkerhalterung) (19,79 €), [Garmin MTB-Halterung](https://www.bike-discount.de/en/garmin-edge-mountain-bike-mount) (31,99 €) | Dafür eine Quarter-Turn-Platte unters Gehäuse drucken, z. B. [Printables 1277460](https://www.printables.com/model/1277460-garmin-quarter-turn-mount) (Lizenz prüfen) |

### GPS: Alternativen

Die Firmware spricht mehrere GPS-Chips an. Sie sendet beim Start die Befehle für alle
Chips, und jeder übergeht die fremden. Wichtig ist eine **Keramik-/Patchantenne**, die im
Gehäuse nach oben zeigt.

| Modul | Chip, Systeme | Größe | Strom | Schlafen im Aus | Bewertung |
|---|---|---|---|---|---|
| HGLRC M100 Mini (oben) | u-blox M10, GPS+Galileo+BeiDou+GLONASS | 15 × 15 mm, Antenne drauf | ~15–20 mA | ja (Backup, wacht über UART) | am besten, hat ein Fahrrad-Modell |
| **Beitian BN-220** / BN-180 | u-blox M8 (M8030), GPS+GLONASS(+Galileo) | 22 × 20 × 6 mm bzw. 18 × 18 mm, Antenne drauf | ~25 mA | ja | **beste Alternative**: Drohnen-Modul, bei Amazon (Readytosky, Beitian) um 13–17 €, 3–5,5 V. Passt mit `gps = [22.5, 20.5, 6.5]` ins Gehäuse. Fälschungen gibt es, also Bewertungen lesen |
| **Quectel L86-M33** | MediaTek MT3333, GPS+GLONASS | 18,4 × 18,4 × 6,5 mm, Antenne drauf | ~20–25 mA | ja (Standby, wacht über UART) | gut und bei [Reichelt](https://www.reichelt.de/de/de/shop/produkt/gps-modul_uart_22-148dbm_-165dbm_18_4x18_4x6_45mm-376518) für 14,75 € ab Lager. Aber ein **SMD-Modul** (LCC, Lötpads am Rand), 3,0–4,3 V: Litzen an VCC, V_BCKP (mit VCC verbinden), GND, TXD, RXD löten. Machbar, aber fummelig |
| ATGM336H | AT6558/AT6668, GPS+BeiDou | Platine ~13 × 16 mm, Antenne meist extern (IPEX, Patch 18–25 mm) | ~25 mA | **nein** (kein bekannter Schlafbefehl) | geht, günstig (Amazon, 2 Stück um 10 €). Im Aus läuft es weiter: am XIAO mit dem Schiebeschalter ausschalten, am CYD die Powerbank abziehen. Spannung der Platine prüfen: manche wollen 5 V (dann nur am CYD/USB) |
| GY-NEO6MV2 / GY-GPS6MV2 | u-blox NEO-6M, **nur GPS** | Platine 36 × 24 mm, Patch 25 × 25 mm am Kabel | ~40–45 mA | nur angehalten (NEO-6 wacht nicht über UART auf) | für einen **Probeaufbau mit dem CYD** in Ordnung, z. B. [roboter-bausatz.de](https://www.roboter-bausatz.de/p/neo-6m-gps-modul-neo6mv2-fuer-arduino) (7,88 €, laut Shop ohne Antenne – beim Kauf auf „mit Antenne“ achten) oder AZ-Delivery bei Amazon. Für das Lenker-Gerät zu groß und durstig. Nur GPS heißt: zwischen hohen Häusern öfter ungenau, erster Fix dauert länger. Viele Chips sind nachgemacht |

Was das für die Bedienung heißt: Mit den Modulen ohne echten Schlaf (NEO-6M, ATGM336H) braucht
das Gerät im „Aus“ 25–45 mA. Bei einem 1000-mAh-Akku ist er dann nach ein bis zwei Tagen leer,
der Schiebeschalter ist also Pflicht. Das Fahrrad-Modell kennt nur der M10. Bei den anderen nimmt
die Firmware das Modell „Auto“ (u-blox) oder lässt die Voreinstellung (ATGM336H, Quectel).

**Summe ohne Werkzeug:**
- Variante „sharp“: etwa 70–80 €.
- Variante „rund“: etwa 45–55 €.

Von den Sets (Einsätze, Litze) bleibt viel übrig.

**Welche Anzeige?** Wer bei Tag fährt, nimmt „sharp“: Das Display ist reflektiv wie Papier,
also in der Sonne perfekt, und hält lange durch. Wer auch im Dunkeln fährt, nimmt „rund“. Beide
Varianten nutzen dieselbe Firmware, nur ein anderes Build-Ziel (`pio run -e rund`).
Wer schon ein CYD hat, kann ohne Löten mit der [Variante CYD](#variante-cyd) anfangen.

## Verdrahtung

| XIAO ESP32-C3 | an |
|---|---|
| 3V3 | Anzeige VIN, GPS VCC |
| GND | Anzeige GND, GPS GND, Taster, Spannungsteiler unten |
| D6 (GPIO21, TX) | GPS RX |
| D7 (GPIO20, RX) | GPS TX |
| D8 (GPIO8, SCK) | Anzeige CLK (rund: SCL) |
| D10 (GPIO10, MOSI) | Anzeige DI (rund: SDA) |
| D3 (GPIO5) | Anzeige CS |
| D1 (GPIO3) | Taster gegen GND (weckt aus dem Tiefschlaf) |
| D2 (GPIO4) | Mitte des Spannungsteilers: BAT+ – 220 kΩ – D2 – 220 kΩ – GND |
| BAT+ / BAT− (Lötflächen unten) | LiPo, Schiebeschalter in BAT+ |
| nur rund: D4 (GPIO6) / D5 (GPIO7) | Anzeige DC / Hintergrundlicht; RST an 3V3 |

Die Belegung steht auch in `firmware/src/pins.h`. D0 und D9 bleiben frei, weil es Strapping-Pins sind.

## Gehäuse (3D-Druck)

![Gehäuse](bilder/gehaeuse.png)

`gehaeuse/gehaeuse.scad` ist parametrisch. Vor dem Druck die Bauteile nachmessen und die Maße oben
in der Datei eintragen.

- **Aufbau:** Zwei Hälften, außen etwa 60 × 42 × 25 mm, plus Lenkersattel.
- **Oberteil:** Fenster mit Tasche für die Acrylscheibe. Darunter liegt die Anzeige, gehalten von Rippen und Schaumklebeband. Das GPS sitzt rechts daneben mit der Antenne nach oben, unter nur 1 mm Kunststoff. Vier Bosse nehmen die M2-Einsätze auf.
- **Unterteil:** Der Akku liegt flach am Boden. Der XIAO sitzt auf Schienen darüber, mit USB-C an der Stirnseite. Dazu kommen das Loch für den Taster und der Schlitz für den Schiebeschalter. Geschraubt wird von unten mit versenkten Köpfen. Der Lenkersattel hat zwei Schlitze für O-Ringe.
- **Taster:** Den Taster auf ein Stück Lochraster löten und innen so gegen die Wand kleben, dass der Stößel der TPU-Kappe ihn trifft.
- **TPU-Teile:** Die Dichtung kommt in die Nut im Oberteil. Die Tasterkappe ist ein Pilz mit Stößel und Rastwulst. Dazu kommt ein Stopfen für die USB-Buchse, mit Lasche.

Spritzwasser hält das Gehäuse ab, wasserdicht ist es nicht. Für Regenfahrten den USB-Stopfen
drinlassen und die Fuge der Scheibe gut verkleben.

Exportieren:

```sh
cd pfeilnavi/gehaeuse
for t in oberteil unterteil dichtung tasterkappe stopfen; do openscad -D "teil=\"$t\"" -o $t.stl gehaeuse.scad; done
```

Statt des Sattels geht eine Garmin-Halterung: `halter_an = false` setzen und eine Quarter-Turn-Platte
(siehe Stückliste) unten ankleben oder im Slicer mit dem Unterteil vereinigen.

## Variante CYD

Das „Cheap Yellow Display“ (ESP32-2432S028R) bringt ESP32 und Anzeige auf einer Platine mit: 2,8″,
320 × 240 Pixel, resistiver Touch, Lichtsensor, RGB-LED und SD-Steckplatz. Dazu kommt nur das GPS. Für den Probeaufbau reicht auch ein NEO-6M- oder ATGM336H-Modul (siehe [GPS: Alternativen](#gps-alternativen)), denn Größe und Strom spielen am CYD mit Powerbank kaum eine Rolle.
Für einen ersten Prototyp ist das ideal. Für das kleine Endgerät bleibt die XIAO-Variante besser,
weil sie sparsamer ist, in der Sonne besser lesbar und kleiner.

![Anzeige auf dem CYD](bilder/anzeige-cyd.png)

**Anschluss:** Das GPS kommt mit einem 4-poligen Kabel (Molex PicoBlade 1,25 mm, liegt dem CYD
meist bei) an den Stecker **CN1**. Gelötet wird nichts.

| CN1 am CYD | GPS |
|---|---|
| GND | GND |
| IO22 | RX |
| IO27 | TX |
| 3,3 V | VCC (das Modul muss mit 3,3 V laufen, siehe Stückliste) |

**Bedienung:**
- **Taster:** Statt eines eigenen Tasters dient die **BOOT-Taste** – oder ein Tipp irgendwo auf den Bildschirm. Der Touch wird nur als „berührt“ ausgewertet (Leitung PENIRQ an IO36), Koordinaten braucht es nicht.
- **Einschalten aus dem Tiefschlaf:** mit BOOT.
- **RGB-LED:** leuchtet rot, solange man abseits oder in die falsche Richtung fährt. Grün blitzt sie bei der Ankündigung eines Abzweigs und blinkt auf den letzten 25 m davor.
- **Ton:** Das CYD hat einen Verstärker auf der Platine (Stecker **SPEAK**, 2-polig, 1,25 mm, an IO26). Dort einen kleinen Lautsprecher 8 Ω, 0,5–2 W anstecken (z. B. „Lautsprecher 8 Ω 1 W mit JST-1,25-Stecker“, 2–5 €, gibt es oft im Set mit dem CYD). Er piept einmal bei der Ankündigung, dreimal hoch auf den letzten 25 m („jetzt“), tief beim Verlassen der Route und mit einem Dreiklang am Ziel. **Zweimal kurz tippen** schaltet den Ton aus und wieder an (bleibt gespeichert). Für den Lautsprecher im Gehäuse ein paar Löcher vorsehen; bei Regen hilft ein Stück Gore-Tex- oder Lautsprecher-Vlies dahinter.

**Strom:** Das CYD will 5 V. Ein LiPo direkt an VIN reicht nicht: Der Regler auf der Platine
braucht etwa 1 V mehr, als er ausgibt. Es gibt drei Wege:
1. **Powerbank am USB:** am einfachsten. Akkustand zeigt das Gerät dann „?“, und „Akku leer“ kommt nie.
2. **LiPo mit Lade- und Boost-Modul auf 5 V** an VIN (Stecker P1), etwa ein IP5306- oder TP4056+MT3608-Modul, dazu ein Schalter in der Akkuleitung. Zum Messen einen Spannungsteiler 2 × 220 kΩ vom LiPo-Plus an **IO35** (Stecker P3) legen und in `platformio.ini` bei `[env:cyd]` `-DPIN_AKKU=35` ergänzen.
3. **LiPo über einen 3,3-V-Regler mit wenig Spannungsverlust** (z. B. MCP1700) an 3,3 V: für Bastler.

Im Tiefschlaf ziehen USB-Chip und Regler weiter Strom. Für längere Pausen deshalb wirklich
ausschalten (Schalter bzw. Powerbank abziehen).

**Verbrauch, geschätzt:** etwa 100–150 mA, je nach Helligkeit. Mit 2000 mAh hält das etwa 13–20 h.
`-DLICHT_AUTO` dimmt nach dem Lichtsensor. Die Schwelle `LDR_DUNKEL` am Gerät prüfen:
`pio device monitor` zeigt den Sensorwert alle 10 s.

**Bauen:**

```sh
cd pfeilnavi/firmware
pio run -e cyd -t upload       # CYD mit einer USB-Buchse (ILI9341)
pio run -e cyd2usb -t upload   # Variante mit zwei USB-Buchsen (ST7789) – ungetestet
```

Steht das Bild auf dem Kopf, `-DCYD_DREHUNG=3` ergänzen.

**Sonne:** Das TFT des Original-CYD verblasst in praller Sonne. Gelb auf Schwarz bei voller
Helligkeit ist meist noch erkennbar. Bitte draußen ausprobieren, bevor du ein Gehäuse baust.
Eine matte Schutzfolie hilft gegen Spiegelungen.

**Zusätzlich zum CYD brauchst du:**
- das GPS (Stückliste Nr. 3)
- das Kabel für CN1
- eine Powerbank oder einen LiPo mit Lade- und Boost-Modul und Schalter
- ein Gehäuse mit Lenkerhalter

`gehaeuse.scad` passt nicht auf das CYD. Fertige CYD-Gehäuse gibt es viele zum Drucken (Suche
„CYD case“ bei Printables oder MakerWorld). Das GPS gehört mit der Antenne nach oben neben oder
über die Platine, nicht hinter den Akku.

## Firmware

```sh
pip install platformio
cd pfeilnavi/firmware
pio run -e sharp -t upload     # oder -e rund
pio device monitor             # Ausgaben über USB
```

**Bedienung:**
- **Taster kurz:** zeigt den Akkustand.
- **Taster zweimal kurz:** Ton an/aus (CYD; XIAO nur mit Summer, siehe `PIN_TON` in `pins.h`).
- **Taster 2 s halten:** schaltet aus (Tiefschlaf). Das GPS geht dabei in den Backup-Modus und findet beim nächsten Einschalten nach wenigen Sekunden wieder einen Fix.
- **Taster im Aus drücken:** schaltet ein. Das Gerät macht an derselben Stelle der Route weiter.
- **Schiebeschalter:** trennt den Akku ganz.

**Neue Route:** Das Gerät einschalten, dann `senden.html` öffnen, die GPX-Datei wählen und senden. Web Bluetooth braucht https oder localhost, zum Beispiel `python3 -m http.server` im Repo und dann `http://localhost:8000/pfeilnavi/senden.html`. Auf der Radpausen-Seite ist die Seite noch nicht veröffentlicht (`pages.yml` kopiert sie nicht).
Die neue Route ersetzt die alte, und die Navigation beginnt von vorn.

Der Ablauf im Einzelnen und alle Schwellen stehen in `protokoll.md`.

**Grobe Schätzung des Stromverbrauchs** (noch nicht gemessen):

| Bauteil | Strom |
|---|---|
| GPS | ~15–20 mA |
| ESP32-C3 bei 80 MHz mit Bluetooth | ~20–25 mA |
| Anzeige „sharp“ | praktisch nichts |
| Anzeige „rund“ | +15–25 mA |

Mit 1000 mAh hält das etwa 20 h (sharp) bzw. 12–15 h (rund).

## Prüfen ohne Hardware

```sh
cd pfeilnavi/firmware && pio run -e sharp -e rund -e cyd -e cyd2usb   # kompiliert alle Varianten
make -C pfeilnavi/pruefung                           # Navigationskern gegen Testrouten
make -C pfeilnavi/pruefung vorschau                  # alle Anzeigen → pruefung/build/vorschau.png und vorschau-cyd.png
npx playwright test tests/pfeilnavi.spec.js          # Sendeseite mit nachgebildetem Gerät
```

`pruefung/bauen.js` baut die Testrouten mit `sender.js`, also mit denselben Bytes, die später
übertragen werden:
- die Hakenrunde aus `tests/fixtures/haken.gpx`
- eine Strecke hin und zurück auf derselben Straße
- eine kurvige Acht, zweimal herum, die sich selbst kreuzt
- eine Stadtrunde mit 18 Ecken
- eine Strecke mit Kreisverkehr in Kurzform

`navi_test.cpp` fährt die Routen mit verrauschtem GPS (±3–4 m) ab und prüft:
- ob Abzweige rechtzeitig kommen
- ob Abseits und Wenden erkannt werden
- ob der Fortschritt stimmt, auch an der Kreuzung und auf dem Rückweg
- einen Neustart mitten auf der Strecke
- den hohlen Pfeil im Stand

## Offen / nächste Schritte

- **CYD:**
  - ob PENIRQ des Touch ohne weitere Einstellung meldet
  - die Richtung des Lichtsensors
  - Lautstärke des Lautsprechers (Frequenzen in `ton.cpp`; leiser über einen Widerstand in der Lautsprecherleitung)
  - ob der Heap nach dem Bluetooth-Start reicht (Route und Puffer, etwa 150 KB, werden vorher geholt)
- **Auf echter Hardware ausprobieren:**
  - Baudrate des GPS (die Firmware sucht sie selbst)
  - ob das Fahrrad-Modell des M10 angenommen wird
  - andere GPS-Chips: ob die Befehle für NEO-6M, ATGM336H und Quectel greifen (`pio device monitor` zeigt, welche Sätze ankommen)
  - MTU bei Chrome auf Android
  - Stromverbrauch messen
- **Strom sparen:** automatischen Light-Sleep (`esp_pm`) zusammen mit NimBLE einschalten und den Energiesparmodus des GPS nutzen. Damit sollten deutlich mehr als 20 h drin sein.
- **Aus Radpausen senden:**
  - **PWA in Chrome:** kann Web Bluetooth. Ein Knopf an der Strecke könnte `sender.js` direkt nutzen, mit den Abbiegehinweisen aus der Routenplanung (`bauen({hinweise: route.h})`).
  - **Android-App:** Die WebView kann kein Web Bluetooth, deshalb müsste das Senden nach Kotlin wandern, wie `Bsc300Sender.kt`. Die Bytes kämen dann aus `kern/` und würden gegen `sender.js` geprüft.
- **CI:** `make -C pfeilnavi/pruefung` und `pio run` könnten in einen Workflow.
