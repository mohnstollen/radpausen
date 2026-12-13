// Pfeilnavi – Anzeige ohne Gerät ansehen: zeichnet alle Pfeilarten mit anzeige.cpp in Bilder
// (PBM), vorschau.py setzt sie zu einem PNG zusammen. Aufruf: make -C pfeilnavi/pruefung vorschau
#include <Adafruit_GFX.h>
#include "anzeige.h"
uint32_t jetzt = 0;
uint32_t millis() { return jetzt; }
namespace anzeige { const uint8_t* vorschauPuffer(int& b, int& h); }
static void speichern(const char* ordner, const char* name) {
  int b, h;
  const uint8_t* p = anzeige::vorschauPuffer(b, h);
  char d[256];
  snprintf(d, sizeof d, "%s/%s.pbm", ordner, name);
  FILE* f = fopen(d, "wb");
  fprintf(f, "P4\n%d %d\n", b, h);
  for (int i = 0; i < (b + 7) / 8 * h; i++) fputc(p[i] ^ 0xFF, f);  // PBM: 1 = schwarz
  fclose(f);
}
int main(int argc, char** argv) {
  const char* o = argc > 1 ? argv[1] : ".";
  using namespace pn;
  anzeige::beginnen();
  Pfeil p;
  auto z = [&](const char* n, Anzeige a, float w, uint8_t hw = GERADE, bool uns = false, int nr = 0, float bis = 0, bool inv = false) {
    p = Pfeil(); p.art = a; p.winkel = w; p.hinweis = hw; p.unsicher = uns; p.nr = nr; p.bis = bis; p.vorlauf = 100;
    anzeige::pfeil(p, n[0] == '9' ? 9 : 80, inv); speichern(o, n);
  };
  z("1_folgen", Anzeige::FOLGEN, -12);
  z("2_stand", Anzeige::FOLGEN, 20, GERADE, true);
  z("3_links", Anzeige::ABZWEIG, -90, LINKS, false, 0, 183);
  z("4_leicht_rechts", Anzeige::ABZWEIG, 40, LEICHT_R, false, 0, 1240);
  z("5_scharf_links", Anzeige::ABZWEIG, -140, SCHARF_L, false, 0, 10);
  z("5a_jetzt_blinkt", Anzeige::ABZWEIG, -140, SCHARF_L, false, 0, 10, true);
  z("6_kreisel", Anzeige::ABZWEIG, 90, KREISEL, false, 2, 62);
  z("7_wenden", Anzeige::ABZWEIG, 180, WENDE, false, 0, 430);
  z("8_abseits", Anzeige::ABSEITS, 150);
  z("9_ziel_akku", Anzeige::ZIEL, 0, ZIEL);
  jetzt = 1000; z("a_sucht", Anzeige::WARTE_GPS, 0);
  z("b_keine_route", Anzeige::KEINE_ROUTE, 0);
  anzeige::fortschritt(0.6f); speichern(o, "c_empfang");
  anzeige::akkuZeigen(64); speichern(o, "d_akku");
  return 0;
}
