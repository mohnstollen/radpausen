// Pfeilnavi – Prüfung des Navigationskerns auf dem Rechner (make -C pfeilnavi/pruefung).
// Fährt die Testrouten aus bauen.js mit leicht verrauschtem GPS ab und prüft die Pfeile.
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include <string>
#include <vector>

#include "navi.h"
#include "ubx.h"

using namespace pn;

static int fehler = 0;
#define PRUEFE(b, ...)                                   \
  do {                                                   \
    if (!(b)) {                                          \
      fehler++;                                          \
      printf("FEHLER %s:%d: ", __FILE__, __LINE__);      \
      printf(__VA_ARGS__);                               \
      printf("\n");                                      \
    }                                                    \
  } while (0)

static std::vector<uint8_t> lies(const std::string& datei) {
  std::vector<uint8_t> d;
  FILE* f = fopen(datei.c_str(), "rb");
  if (!f) { printf("fehlt: %s\n", datei.c_str()); exit(2); }
  int c;
  while ((c = fgetc(f)) != EOF) d.push_back((uint8_t)c);
  fclose(f);
  return d;
}

static Route R;  // groß: nicht auf den Stapel

// Fester Zufall, damit die Prüfung immer gleich läuft
static uint32_t saat = 1;
static float rausch(float a) { saat = saat * 1664525u + 1013904223u; return ((saat >> 8) / 16777216.f * 2 - 1) * a; }

static void punkt(float s, float& x, float& y) {
  int i = 0;
  while (i < R.n - 2 && R.s[i + 1] < s) i++;
  float l = R.s[i + 1] - R.s[i], u = l > 0 ? (s - R.s[i]) / l : 0;
  u = fminf(1, fmaxf(0, u));
  x = R.x[i] + (R.x[i + 1] - R.x[i]) * u;
  y = R.y[i] + (R.y[i + 1] - R.y[i]) * u;
}
static Fix fixBei(float x, float y, float kurs, float v, uint32_t t) {
  Fix f;
  f.gueltig = true;
  f.lat = (R.lat0 + y / R.ky) * 1e-5;
  f.lon = (R.lon0 + x / R.kx) * 1e-5;
  f.v = v;
  f.kurs = kurs < 0 ? kurs + 360 : kurs;
  f.t = t;
  return f;
}
static const char* name(Anzeige a) {
  static const char* n[] = {"KEINE_ROUTE", "WARTE_GPS", "FOLGEN", "ABZWEIG", "ABSEITS", "WENDEN", "ZIEL"};
  return n[(int)a];
}

struct Schritt { float s; Pfeil p; float fs; };  // gefahrene Meter, Pfeil, Fortschritt laut Navi

// Route abfahren: v m/s, 1 Hz, GPS-Rauschen ±rx m, Kurs aus den echten Positionen ±5°
static std::vector<Schritt> fahren(Navi& nv, float von, float bis, float v, float rx) {
  std::vector<Schritt> out;
  float px, py, alt_x, alt_y;
  punkt(von, alt_x, alt_y);
  float richt = v > 0 ? 1 : -1;
  for (float s = von + richt * fabsf(v), t = 0; richt > 0 ? s <= bis : s >= bis; s += v, t += 1000) {
    punkt(s, px, py);
    float kurs = atan2f(px - alt_x, py - alt_y) * 57.29578f + rausch(5);
    alt_x = px;
    alt_y = py;
    Pfeil p = nv.schritt(fixBei(px + rausch(rx), py + rausch(rx), kurs, fabsf(v), (uint32_t)t));
    out.push_back({s, p, nv.fortschritt()});
  }
  return out;
}

static void routeLaden(const std::string& ordner, const char* datei) {
  auto d = lies(ordner + "/" + datei);
  Fehler e = routeLesen(d.data(), d.size(), &R);
  PRUEFE(e == Fehler::OK, "%s: Fehler %d", datei, (int)e);
}

int main(int argc, char** argv) {
  std::string ordner = argc > 1 ? argv[1] : ".";

  /* ---------- UBX ---------- */
  {
    uint8_t b[64];
    size_t n = ubx::nachricht(0x0A, 0x04, nullptr, 0, b);  // MON-VER abfragen, bekannte Bytes
    const uint8_t soll[] = {0xB5, 0x62, 0x0A, 0x04, 0x00, 0x00, 0x0E, 0x34};
    PRUEFE(n == 8 && !memcmp(b, soll, 8), "UBX-Prüfsumme");
    n = ubx::einstellungen(b);
    PRUEFE(n == 8 + 4 + 6 + 5 * 5 && b[2] == 0x06 && b[3] == 0x8A, "CFG-VALSET Länge %zu", n);
    n = ubx::schlafen(b);
    PRUEFE(n == 24 && b[2] == 0x02 && b[3] == 0x41 && b[6 + 8] == 0x06 && b[6 + 12] == 0x08, "PMREQ");
    // Ältere u-blox (NEO-6M, BN-220): bekannte Bytefolgen aus Foren/u-center
    uint8_t c[128];
    n = ubx::alteEinstellungen(c);
    const uint8_t gsvAus[] = {0xB5, 0x62, 0x06, 0x01, 0x03, 0x00, 0xF0, 0x03, 0x00, 0xFD, 0x15};
    PRUEFE(n == 4 * 11 + 44 && !memcmp(c, gsvAus, 11) && c[44 + 3] == 0x24 && c[44 + 8] == 4, "alte UBX-Einstellungen (%zu Byte)", n);
    const uint8_t stopp[] = {0xB5, 0x62, 0x06, 0x04, 0x04, 0x00, 0x00, 0x00, 0x08, 0x00, 0x16, 0x74};
    const uint8_t start[] = {0xB5, 0x62, 0x06, 0x04, 0x04, 0x00, 0x00, 0x00, 0x09, 0x00, 0x17, 0x76};
    PRUEFE(ubx::gnss(false, c) == 12 && !memcmp(c, stopp, 12), "CFG-RST GNSS anhalten");
    PRUEFE(ubx::gnss(true, c) == 12 && !memcmp(c, start, 12), "CFG-RST GNSS starten");
    // NMEA-Befehle: Prüfsummen wie in den Datenblättern (Adafruit PMTK, CASIC-Beispiele)
    char s[96];
    const char* soll2[][2] = {{"PMTK220,1000", "$PMTK220,1000*1F\r\n"},
                              {"PMTK314,0,1,0,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0", "$PMTK314,0,1,0,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0*28\r\n"},
                              {"PMTK161,0", "$PMTK161,0*28\r\n"},
                              {"PCAS03,1,0,0,0,1,0,0,0,0,0,,,0,0", "$PCAS03,1,0,0,0,1,0,0,0,0,0,,,0,0*02\r\n"}};
    for (auto& z : soll2) {
      ubx::satz(z[0], s);
      PRUEFE(!strcmp(s, z[1]), "Satz %s", s);
    }
    int saetze = 0;
    for (auto l : {ubx::NMEA_EINSTELLUNGEN, ubx::NMEA_SCHLAFEN})
      for (; *l; l++) {
        saetze++;
        PRUEFE(ubx::satz(*l, s) < sizeof s, "zu lang: %s", *l);
      }
    PRUEFE(saetze == 5, "%d NMEA-Befehle", saetze);
  }

  /* ---------- Format ---------- */
  {
    auto d = lies(ordner + "/haken.bin");
    PRUEFE(routeLesen(d.data(), d.size(), nullptr) == Fehler::OK, "haken.bin lesbar");
    auto k = d;
    k[40] ^= 1;
    PRUEFE(routeLesen(k.data(), k.size(), nullptr) == Fehler::PRUEFSUMME, "Prüfsumme erkennt Fehler");
    PRUEFE(routeLesen(d.data(), d.size() - 1, nullptr) == Fehler::ZU_KURZ, "Länge");
    k = d;
    k[0] = 'X';
    PRUEFE(routeLesen(k.data(), k.size(), nullptr) == Fehler::KENNUNG, "Kennung");
  }

  /* ---------- Hakenrunde: Osten, links nach Norden, rechts nach Osten ---------- */
  routeLaden(ordner, "haken.bin");
  printf("haken: %d Punkte, %d Hinweise, %.0f m, Name „%s“\n", R.n, R.nh, R.laenge(), R.name);
  PRUEFE(!strcmp(R.name, "Hakenrunde"), "Name");
  PRUEFE(R.nh == 3 && R.h[0].art == LINKS && R.h[1].art == RECHTS && R.h[2].art == ZIEL, "Hinweise geschätzt");
  PRUEFE(fabsf(R.h[0].s - 1000) < 15 && fabsf(R.h[1].s - 2011) < 15, "Abzweige bei %.0f und %.0f m", R.h[0].s, R.h[1].s);
  {
    Navi nv;
    nv.route(&R);
    Fix leer;
    PRUEFE(nv.schritt(leer).art == Anzeige::WARTE_GPS, "ohne Fix: warten");
    auto w = fahren(nv, 0, R.laenge(), 5, 3);
    bool links = false, rechts = false, ziel = false;
    float smax = 0;
    for (auto& x : w) {
      PRUEFE(x.p.art != Anzeige::ABSEITS && x.p.art != Anzeige::WENDEN, "bei %.0f m: %s", x.s, name(x.p.art));
      if (x.p.art == Anzeige::ABZWEIG) {
        // Ankündigung ab 250 m, mit Entfernung, die zum echten Abstand passt
        const Hinweis& h = R.h[x.p.hinweis == LINKS ? 0 : 1];
        if (x.p.hinweis == LINKS && !links) { links = true; PRUEFE(x.s < h.s - 235, "links erst %.0f m vorher angekündigt", h.s - x.s); }
        if (x.p.hinweis == RECHTS && !rechts) { rechts = true; PRUEFE(x.s < h.s - 235, "rechts erst %.0f m vorher angekündigt", h.s - x.s); }
        PRUEFE(x.s > h.s - 260 && x.s < h.s + 15, "Abzweig zu früh/spät bei %.0f", x.s);
        PRUEFE(fabsf(x.p.bis - fmaxf(0, h.s - x.s)) < 12, "Entfernung %.0f statt %.0f", x.p.bis, h.s - x.s);
      }
      if (x.p.art == Anzeige::FOLGEN && (fabsf(x.s - R.h[0].s) > 100 && fabsf(x.s - R.h[1].s) > 100))
        PRUEFE(fabsf(x.p.winkel) < 15, "geradeaus bei %.0f m: %.0f°", x.s, x.p.winkel);
      if (x.p.art == Anzeige::ZIEL) ziel = true;
      PRUEFE(x.fs > smax - 15 && fabsf(x.fs - x.s) < 15, "Fortschritt %.0f bei %.0f m", x.fs, x.s);
      smax = fmaxf(smax, x.fs);
    }
    PRUEFE(links && rechts && ziel, "links %d rechts %d Ziel %d", links, rechts, ziel);
    // Ton/Blinken: je Abzweig einmal ankündigen und einmal „jetzt“, am Ende Ziel
    Melder m;
    int n[5] = {0};
    float jetztBei[2] = {-1, -1};
    for (auto& x : w) {
      Signal s = m.schritt(x.p);
      n[(int)s]++;
      if (s == Signal::JETZT && x.p.idx < 2) jetztBei[x.p.idx] = R.h[x.p.idx].s - x.s;
    }
    PRUEFE(n[1] == 2 && n[2] == 2 && n[3] == 0 && n[4] == 1, "Signale: %d Ankündigung, %d jetzt, %d abseits, %d Ziel", n[1], n[2], n[3], n[4]);
    for (float b : jetztBei) PRUEFE(b > 10 && b < 35, "„jetzt“ %.0f m vor dem Abzweig", b);
  }

  /* ---------- Schnell (36 km/h): Ankündigung 30 s vorher, also 300 m ---------- */
  {
    Navi nv;
    nv.route(&R);
    auto w = fahren(nv, 0, R.h[0].s, 10, 3);
    float erst = -1;
    for (auto& x : w) if (x.p.art == Anzeige::ABZWEIG && erst < 0) erst = R.h[0].s - x.s;
    PRUEFE(erst > 285 && erst < 315, "bei 36 km/h %.0f m vorher angekündigt", erst);
  }

  /* ---------- Abseits: bei 500 m nach Süden abbiegen ---------- */
  {
    Navi nv;
    nv.route(&R);
    fahren(nv, 0, 500, 5, 2);
    float x, y;
    punkt(500, x, y);
    Pfeil p;
    int n = 0;
    for (int i = 1; i <= 15; i++) {
      p = nv.schritt(fixBei(x, y - i * 6, 180, 6, 1000 * i));
      if (p.art != Anzeige::ABSEITS) n = i;
    }
    PRUEFE(p.art == Anzeige::ABSEITS, "abseits erkannt: %s", name(p.art));
    {
      Melder m;  // ein Abseits-Ton beim Verlassen, nicht bei jedem Fix
      int a = 0;
      Pfeil q;
      for (int i = 0; i < 6; i++) { q.art = i < 2 ? Anzeige::FOLGEN : i == 4 ? Anzeige::WENDEN : Anzeige::ABSEITS; a += m.schritt(q) == Signal::ABSEITS; }
      PRUEFE(a == 1, "%d Abseits-Signale statt 1", a);
    }
    PRUEFE(n <= 10, "abseits erst nach %d Fixen", n);
    PRUEFE(fabsf(p.winkel) > 135, "Pfeil zurück zur Route: %.0f°", p.winkel);  // Route liegt hinter uns
    // zurück auf die Route → wieder folgen
    for (int i = 0; i < 4; i++) p = nv.schritt(fixBei(x + 20 + i * 5, y, 90, 5, 20000 + 1000 * i));
    PRUEFE(p.art == Anzeige::FOLGEN, "wieder auf der Route: %s", name(p.art));
  }

  /* ---------- Falsche Richtung ---------- */
  {
    Navi nv;
    nv.route(&R);
    fahren(nv, 0, 400, 5, 2);
    auto w = fahren(nv, 400, 300, -5, 2);
    PRUEFE(w.back().p.art == Anzeige::WENDEN, "wenden erkannt: %s", name(w.back().p.art));
  }

  /* ---------- Neustart mitten auf der Strecke (kein Fortschritt bekannt) ---------- */
  {
    Navi nv;
    nv.route(&R);
    auto w = fahren(nv, 1500, 1600, 5, 3);
    PRUEFE(fabsf(nv.fortschritt() - 1600) < 15, "Fortschritt nach Neustart %.0f", nv.fortschritt());
    PRUEFE(w.back().p.art == Anzeige::FOLGEN, "folgen nach Neustart: %s", name(w.back().p.art));
  }

  /* ---------- Stand: Pfeil hohl, Richtung bleibt ---------- */
  {
    Navi nv;
    nv.route(&R);
    fahren(nv, 0, 300, 5, 1);
    float x, y;
    punkt(300, x, y);
    Pfeil p = nv.schritt(fixBei(x + rausch(3), y + rausch(3), 270, 0.2f, 99000));  // Kurs im Stand Unsinn
    PRUEFE(p.unsicher && p.art == Anzeige::FOLGEN && fabsf(p.winkel) < 30, "Stand: %s %.0f° unsicher %d", name(p.art), p.winkel, p.unsicher);
  }

  /* ---------- Hin und zurück auf derselben Straße ---------- */
  routeLaden(ordner, "hinzurueck.bin");
  printf("hinzurueck: %d Punkte, %d Hinweise, %.0f m\n", R.n, R.nh, R.laenge());
  PRUEFE(R.nh == 2 && R.h[0].art == WENDE, "Wendehinweis");
  {
    Navi nv;
    nv.route(&R);
    auto w = fahren(nv, 0, R.laenge(), 5, 3);
    bool wende = false;
    for (auto& x : w) {
      PRUEFE(x.p.art != Anzeige::WENDEN && x.p.art != Anzeige::ABSEITS, "bei %.0f m: %s", x.s, name(x.p.art));
      if (x.p.art == Anzeige::ABZWEIG && x.p.hinweis == WENDE) wende = true;
      if (x.s > R.laenge() / 2 + 100 && x.s < R.laenge() - 50)
        PRUEFE(fabsf(x.fs - x.s) < 15, "Rückweg: Fortschritt %.0f statt %.0f", x.fs, x.s);
    }
    PRUEFE(wende, "Wendepfeil am Umkehrpunkt");
  }

  /* ---------- Kurvige Acht (Kreuzung, zwei Runden) und Stadt (viele Ecken, Straßen mehrfach) ---------- */
  for (const char* datei : {"acht.bin", "stadt.bin"}) {
    routeLaden(ordner, datei);
    printf("%s: %d Punkte, %d Hinweise, %.0f m\n", datei, R.n, R.nh, R.laenge());
    Navi nv;
    nv.route(&R);
    auto w = fahren(nv, 0, R.laenge(), 7, 4);
    int abzweig = 0, schlecht = 0, jetzt = 0, an = 0, abbiegen = 0;
    Melder m;
    for (int i = 0; i < R.nh; i++) if (R.h[i].art != GERADE && R.h[i].art != ZIEL) abbiegen++;
    for (auto& x : w) {
      PRUEFE(x.p.art != Anzeige::ABSEITS && x.p.art != Anzeige::WENDEN, "%s bei %.0f m: %s", datei, x.s, name(x.p.art));
      if (x.s < R.laenge() - 30) PRUEFE(fabsf(x.fs - x.s) < 20, "%s: Fortschritt %.0f statt %.0f", datei, x.fs, x.s);
      if (x.p.art == Anzeige::ABZWEIG) abzweig++;
      Signal s = m.schritt(x.p);
      if (s == Signal::JETZT) jetzt++;
      if (s == Signal::ANKUENDIGUNG) an++;
      if (x.p.art == Anzeige::FOLGEN && fabsf(x.p.winkel) > 60) schlecht++;
    }
    PRUEFE(jetzt == abbiegen && an >= abbiegen - 2 && an <= abbiegen, "%s: %d Abzweige, %d× jetzt, %d Ankündigungen", datei, abbiegen, jetzt, an);
    PRUEFE(schlecht < (int)w.size() / 50, "%s: %d wilde Folge-Pfeile", datei, schlecht);
    PRUEFE(w.back().p.art == Anzeige::ZIEL, "%s: Ziel", datei);
    if (!strcmp(datei, "stadt.bin")) {
      int ecken = 0;
      for (int i = 0; i < R.nh; i++) if (R.h[i].art == LINKS || R.h[i].art == RECHTS) ecken++;
      PRUEFE(ecken >= 15 && abzweig > ecken * 5, "Stadt: %d Ecken, %d Abzweig-Pfeile", ecken, abzweig);
    }
  }

  /* ---------- Hinweise in Kurzform (Kreisverkehr) ---------- */
  routeLaden(ordner, "kurzform.bin");
  PRUEFE(R.nh == 2 && R.h[0].art == KREISEL && R.h[0].nr == 2 && fabsf(R.h[0].s - 1000) < 5, "Kreisverkehr aus Kurzform");

  printf(fehler ? "%d Fehler\n" : "alles in Ordnung\n", fehler);
  return fehler ? 1 : 0;
}
