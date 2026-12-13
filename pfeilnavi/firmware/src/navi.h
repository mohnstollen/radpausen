// Pfeilnavi – Navigationskern: Route lesen, Position auf der Route finden, Pfeil bestimmen.
// Reines C++ ohne Arduino-Abhängigkeit, damit es auf dem Rechner getestet werden kann
// (pfeilnavi/pruefung). Format der Route: pfeilnavi/protokoll.md.
#pragma once
#include <stddef.h>
#include <stdint.h>

namespace pn {

// Arten der Abbiegehinweise – Kürzel wie in cockpit.js (ART), Nummern wie im Routenformat
enum Art : uint8_t { GERADE = 0, LINKS, RECHTS, LEICHT_L, LEICHT_R, SCHARF_L, SCHARF_R, HALTEN_L, HALTEN_R, WENDE, KREISEL, ZIEL };

constexpr size_t MAX_PUNKTE = 8000;   // 12 Byte je Punkt im RAM → 96 KB
constexpr size_t MAX_HINWEISE = 1000;
constexpr size_t KOPF = 32;
constexpr size_t max_bytes() { return KOPF + 4 * (MAX_PUNKTE - 1) + 6 * MAX_HINWEISE + 4; }

struct Hinweis {
  uint16_t idx;    // Index des Routenpunkts, an dem abgebogen wird
  uint8_t art;     // Art
  uint8_t nr;      // Ausfahrt im Kreisverkehr (sonst 0)
  int16_t winkel;  // Grad, negativ = links
  float s;         // Meter ab Start (beim Laden berechnet)
};

// Route in lokalen Metern: x nach Osten, y nach Norden, Ursprung = erster Punkt.
// Eine feste Projektion für die ganze Route reicht: Position und Route werden gleich verzerrt,
// Winkel in der Nähe stimmen auf etwa 1°.
// Die Felder liegen auf dem Heap, in vier Blöcken zu höchstens 32 KB: Der klassische ESP32 (CYD)
// hat für statische Daten zu wenig Platz und keinen zusammenhängenden Block von 110 KB.
struct Route {
  uint16_t n = 0, nh = 0;
  int32_t lat0 = 0, lon0 = 0;  // 1e-5 Grad
  float kx = 0, ky = 0;        // Meter je 1e-5 Grad
  uint32_t crc = 0;            // Kennung der Route (CRC aus der Datei)
  char name[17] = {0};
  float *x = nullptr, *y = nullptr, *s = nullptr;  // je MAX_PUNKTE
  Hinweis* h = nullptr;                             // MAX_HINWEISE
  bool anlegen();  // Speicher holen (routeLesen tut es bei Bedarf selbst); false = zu wenig
  float laenge() const { return n ? s[n - 1] : 0; }
};

enum class Fehler : uint8_t { OK = 0, ZU_KURZ, KENNUNG, PRUEFSUMME, ZU_GROSS, INHALT };

uint32_t crc32(const uint8_t* d, size_t n, uint32_t crc = 0);
// Prüft die Bytes und füllt r (r == nullptr: nur prüfen).
Fehler routeLesen(const uint8_t* d, size_t len, Route* r);

struct Fix {
  bool gueltig = false;
  double lat = 0, lon = 0;
  float v = 0;      // m/s
  float kurs = -1;  // Grad, < 0 = unbekannt
  uint32_t t = 0;   // ms
};

enum class Anzeige : uint8_t { KEINE_ROUTE = 0, WARTE_GPS, FOLGEN, ABZWEIG, ABSEITS, WENDEN, ZIEL };

struct Pfeil {
  Anzeige art = Anzeige::KEINE_ROUTE;
  float winkel = 0;          // Grad, 0 = geradeaus, + = rechts
  bool unsicher = false;     // Richtung geschätzt (Stand, kein Fix) → Pfeil hohl zeichnen
  uint8_t hinweis = GERADE;  // bei ABZWEIG/ZIEL: Art
  uint8_t nr = 0;            // Ausfahrt im Kreisverkehr
  float bis = 0;             // ABZWEIG: Meter bis zum Abzweig, ABSEITS: Abstand zur Route
  float vorlauf = 0;         // ABZWEIG: ab dieser Entfernung wird er angezeigt
  int16_t idx = -1;          // ABZWEIG: Nummer des Hinweises (für Ton und Blinken)
};

struct Parameter {
  float vorlaufMin = 250;  // m: so früh wird ein Abzweig mindestens angekündigt (mit Entfernung) …
  float vorlaufSek = 30;   // … bzw. so viele Sekunden Fahrt vorher, wenn das mehr ist
  float nachlauf = 10;     // m: so lange nach dem Abzweig bleibt der Pfeil stehen
  float abseits = 40;      // m Abstand zur Route, ab dem man abseits ist
  int abseitsFixe = 3;     // … für so viele Fixe hintereinander
  float zurueck = 25;      // m: abseits zeigt der Pfeil auf diesen Punkt hinter dem nächsten Routenpunkt
  float blick = 40;        // m: beim Folgen zeigt der Pfeil auf diesen Punkt voraus
  float vKurs = 1.5f;      // m/s: darunter ist der GPS-Kurs unbrauchbar
  int wendenFixe = 5;      // so viele Fixe gegen die Richtung → „wenden“
  float ziel = 25;         // m vor dem Ende: Ziel
  float gegenStrafe = 15;  // m: Aufschlag für Abschnitte gegen die Fahrtrichtung (Hin- und Rückweg)
};

class Navi {
 public:
  explicit Navi(const Parameter& p = Parameter()) : p_(p) {}
  void route(const Route* r, float start = -1);  // start: bekannter Fortschritt (nach Neustart)
  Pfeil schritt(const Fix& f);
  float fortschritt() const { return s_; }        // m ab Start, < 0 = noch unbekannt
  const Pfeil& letzter() const { return letzter_; }

 private:
  struct Treffer { float d = 1e30f, s = 0; int seg = -1; };
  Treffer suche(float x, float y, float von, float bis, bool gegenStrafen, bool frueh = false) const;
  float richtung(int seg) const;  // Grad, 0 = Norden
  int segBei(float s) const;
  void punktBei(float s, float& x, float& y) const;

  Parameter p_;
  const Route* r_ = nullptr;
  float s_ = -1;
  float kurs_ = -1;
  bool kursFrisch_ = false;
  int abseitsN_ = 0, wendenN_ = 0;
  uint16_t naechster_ = 0;  // nächster Hinweis
  bool hatteFix_ = false;
  float glatt_ = 0;
  Pfeil letzter_;
};

// Wann piepen/blinken? Aus der Folge der Pfeile die Ereignisse, je Abzweig höchstens einmal:
// ANKUENDIGUNG beim ersten Erscheinen, JETZT unter `jetzt` Metern, ABSEITS beim Verlassen der Route.
enum class Signal : uint8_t { KEINS = 0, ANKUENDIGUNG, JETZT, ABSEITS, ZIEL };

class Melder {
 public:
  explicit Melder(float jetzt = 25) : jetzt_(jetzt) {}
  Signal schritt(const Pfeil& p);
  static bool jetztPhase(const Pfeil& p, float jetzt = 25) { return p.art == Anzeige::ABZWEIG && p.bis < jetzt; }

 private:
  float jetzt_;
  int16_t angekuendigt_ = -1, gemeldet_ = -1;
  Anzeige vorher_ = Anzeige::KEINE_ROUTE;
};

}  // namespace pn
