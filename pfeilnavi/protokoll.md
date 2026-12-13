# Pfeilnavi – Routenformat und Bluetooth

Alle Zahlen sind little-endian. Erzeugt werden die Bytes in `sender.js` (`bauen()`), gelesen in
`firmware/src/navi.cpp` (`routeLesen()`). Geprüft wird beides zusammen in `pruefung/` (make).

## Routendatei `PNV1`

Auf dem Gerät liegt sie als `/route.bin` im LittleFS. Über Bluetooth kommt sie unverändert an.

| Versatz | Typ | Inhalt |
|---|---|---|
| 0 | char[4] | `PNV1` |
| 4 | u16 | n = Anzahl Punkte (2 … 8000) |
| 6 | u16 | m = Anzahl Hinweise (0 … 1000) |
| 8 | i32 | Breite des ersten Punkts in 1e-5 Grad |
| 12 | i32 | Länge des ersten Punkts in 1e-5 Grad |
| 16 | char[16] | Name, UTF-8, mit 0 aufgefüllt |
| 32 | (n−1) × {i16 dLat, i16 dLon} | weitere Punkte als Differenz zum vorigen, 1e-5 Grad |
| … | m × {u16 Index, u8 Art, u8 Ausfahrt, i16 Winkel} | Abbiegehinweise, der Reihe nach |
| Ende−4 | u32 | CRC-32 (IEEE, wie zlib) über alles davor |

- **Auflösung und Abstände:** 1e-5 Grad sind etwa 1,1 m. Ein Abschnitt darf höchstens 32 000 Einheiten lang sein (etwa 35 km); `bauen()` teilt längere Abschnitte.
- **Punkte:** Die Strecke wird mit Douglas-Peucker vereinfacht (3 m Toleranz, bei Bedarf gröber), bis sie in 8000 Punkte passt. Das sind 96 KB RAM auf dem Gerät. Eine Tour von 200 km braucht meist 3000–6000 Punkte.
- **Index eines Hinweises:** Der Abzweig ist ein Punkt der Route. `bauen()` fügt ihn vor dem Vereinfachen ein und schützt ihn. So passen Gerät und Sender auch dann zusammen, wenn sie Entfernungen leicht unterschiedlich rechnen.
- **Arten:** 0 geradeaus, 1 links, 2 rechts, 3 leicht links, 4 leicht rechts, 5 scharf links, 6 scharf rechts, 7 links halten, 8 rechts halten, 9 wenden, 10 Kreisverkehr (Ausfahrt im Feld daneben), 11 Ziel. Die Kürzel entsprechen `ART` in `cockpit.js`.
- **Winkel:** in Grad, negativ = links.
- **Woher die Hinweise kommen:** entweder in Kurzform aus der Routenplanung der App (`h` in `rp.routen`, von BRouter) oder aus dem Verlauf geschätzt, wie `hinweiseGeometrie()` im Cockpit (35° auf 30 m).

Größe: 32 + 4·(n−1) + 6·m + 4 Byte. Höchstens 38 KB.

## Bluetooth-Dienst

Das Gerät meldet sich als „Pfeilnavi“ mit dem Dienst `5c3a0001-9d5e-4b8a-a1f0-7e2c6b1d0f00`.

| Merkmal | UUID | Eigenschaften | Inhalt |
|---|---|---|---|
| Steuerung | `5c3a0002-…` | write, notify | Befehle hin, Antworten zurück |
| Daten | `5c3a0003-…` | write without response | `[u32 Versatz][Bytes]` |
| Status | `5c3a0004-…` | read, notify | 16 Byte, siehe unten |

(Der Rest der UUID ist bei allen gleich: `-9d5e-4b8a-a1f0-7e2c6b1d0f00`.)

### Ablauf beim Senden

1. **Status lesen:** Das Feld `mtu` bestimmt die Blockgröße: min(240, mtu − 3 − 4).
2. **Beginn:** `01 [u32 Länge] [u32 CRC]` an Steuerung. Antwort: `81 00000000`.
3. **Daten:** Blöcke an Daten senden. Ist Bit 31 im Versatz gesetzt, will der Sender eine Quittung. `sender.js` setzt es bei jedem 16. und beim letzten Block. Die Antwort `81 [u32 empfangen]` dient als einfache Flusskontrolle.
4. **Ende:** `02` an Steuerung. Das Gerät prüft Länge, Kennung, Prüfsumme und Inhalt. Dann speichert es die Route und lädt sie. Antwort: `81 [u32 Länge]` oder `82 [Code]`.

Fehlercodes in `82 [Code]`: 1 zu kurz, 2 Kennung, 3 Prüfsumme, 4 zu groß, 5 Inhalt, 6 Lücke in den Daten (falscher Versatz), 7 Speichern fehlgeschlagen.

Eine neue Route ersetzt die alte, und das Gerät beginnt sie von vorn.

### Status (16 Byte)

| Versatz | Typ | Inhalt |
|---|---|---|
| 0 | u8 | Version (1) |
| 1 | u8 | Akku in % |
| 2 | u8 | 1 = GPS hat Fix |
| 3 | u8 | Anzeige: 0 keine Route, 1 GPS sucht, 2 folgen, 3 Abzweig, 4 abseits, 5 wenden, 6 Ziel |
| 4 | u32 | CRC der Route auf dem Gerät (0 = keine) – damit der Sender sieht, ob sie schon drauf ist |
| 8 | u32 | Fortschritt in m |
| 12 | u16 | ausgehandelte MTU |
| 14 | 2 Byte | frei |

## Navigation (navi.cpp)

Einmal je GPS-Fix (1 Hz):

1. **Position auf der Route:** Gesucht wird nur von 30 m hinter bis 300 m vor dem letzten Fortschritt. So bleiben Schleifen, Kreuzungen und Hin- und Rückweg auf derselben Straße richtig. Abschnitte gegen die Fahrtrichtung bekommen 15 m Aufschlag. Ganz am Anfang wird überall gesucht; von fast gleich guten Treffern gewinnt der erste.
2. **Abseits:** Liegt man 3 Fixe lang mehr als 40 m von der Route entfernt, ist man abseits. Der Pfeil zeigt dann auf einen Punkt 25 m hinter dem nächsten Routenpunkt und blinkt. Ist man woanders wieder auf der Route (Abkürzung), springt der Fortschritt dorthin.
3. **Wenden:** 5 Fixe lang mehr als 120° gegen die Route ergeben das Wendesymbol.
4. **Abzweig:** Der Abbiegepfeil erscheint ab max(250 m, 30 s Fahrt) vor dem Abzweig (`vorlaufMin`, `vorlaufSek`) und bleibt 10 m danach stehen. Daneben (quer) bzw. darunter steht die Entfernung `bis`: unter 200 m auf 10 m gerundet, bis 1 km auf 50 m, darüber „1,2 km“, unter 25 m „jetzt“. Liegen zwei Abzweige enger als der Vorlauf, folgt der zweite direkt nach dem ersten.
5. **Folgen:** Sonst zeigt ein gerader Pfeil auf den Punkt 40 m voraus, bezogen auf die Fahrtrichtung, geglättet.
6. **Fahrtrichtung:** Sie kommt vom GPS und ist erst ab 1,5 m/s brauchbar. Im Stand bleibt die letzte Richtung, und der Pfeil wird hohl gezeichnet. Ohne Fix (Tunnel) bleibt der letzte Pfeil ebenfalls hohl.
7. **Ziel:** 25 m vor dem Ende erscheint die Zielflagge.
8. **Ton und Blinken (`Melder`):** Aus der Folge der Pfeile entstehen Ereignisse, je Abzweig (`Pfeil.idx`) höchstens einmal: `ANKUENDIGUNG` beim ersten Abbiegepfeil, `JETZT` unter 25 m, `ABSEITS` beim Wechsel zu Abseits oder Wenden, `ZIEL` beim Erreichen. Springt die Position zurück, wird nicht erneut gemeldet. `main.cpp` macht daraus Töne (`ton.cpp`), LED und ein umgekehrtes Bild (einmal bei der Ankündigung, blinkend unter 25 m und abseits).

Alle Schwellen stehen in `pn::Parameter` (navi.h).
