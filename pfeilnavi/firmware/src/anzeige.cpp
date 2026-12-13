// Pfeilnavi – Anzeige (siehe anzeige.h). Gezeichnet wird mit Adafruit_GFX; die Formen ähneln den
// Pfeilen im Cockpit der App (cockpit.js, pfeil()).
#include "anzeige.h"

#include <Adafruit_GFX.h>
#include <Arduino.h>
#include <SPI.h>
#include <math.h>

#include "pins.h"

#if defined(ANZEIGE_VORSCHAU)  // auf dem Rechner (pruefung/vorschau): nur in den Puffer
#ifndef VORSCHAU_B
#define VORSCHAU_B 168
#define VORSCHAU_H 144
#endif
static GFXcanvas1 bild(VORSCHAU_B, VORSCHAU_H);
static Adafruit_GFX& g = bild;
static const int B = VORSCHAU_B, H = VORSCHAU_H;
static const uint16_t VG = 0, HG = 1;
static void zeigen() {}
namespace anzeige { const uint8_t* vorschauPuffer(int& b, int& h) { b = B; h = H; return bild.getBuffer(); } }
#else
#if defined(ANZEIGE_RUND) || defined(BOARD_CYD)
// Farbige Anzeigen: erst in einen 1-Bit-Puffer zeichnen, dann zeilenweise am Stück senden (kein Flackern)
#if defined(BOARD_CYD)
static const int B = 320, H = 240;  // quer
static SPIClass hspi(HSPI);
#if defined(CYD_ST7789)              // Variante mit zwei USB-Buchsen
#include <Adafruit_ST7789.h>
static Adafruit_ST7789 tft(&hspi, PIN_CS, PIN_DC, -1);
#else
#include <Adafruit_ILI9341.h>
static Adafruit_ILI9341 tft(&hspi, PIN_DC, PIN_CS, -1);
#endif
#else
#include <Adafruit_GC9A01A.h>
static const int B = 240, H = 240;
static Adafruit_GC9A01A tft(&SPI, PIN_CS, PIN_DC, -1);
#endif
static GFXcanvas1 bild(B, H);
static Adafruit_GFX& g = bild;
static const uint16_t VG = 1, HG = 0;
static void zeigen() {
  static uint16_t zeile[B];
  const uint8_t* p = bild.getBuffer();
  const int bpz = (B + 7) / 8;
  tft.startWrite();
  tft.setAddrWindow(0, 0, B, H);
  for (int y = 0; y < H; y++) {
    for (int x = 0; x < B; x++) zeile[x] = (p[y * bpz + (x >> 3)] & (0x80 >> (x & 7))) ? 0xFFE0 /* gelb */ : 0x0000;
    tft.writePixels(zeile, B);
  }
  tft.endWrite();
}
#else
#include <Adafruit_SharpMem.h>
static Adafruit_SharpMem lcd(&SPI, PIN_CS, 168, 144, 2000000);
static Adafruit_GFX& g = lcd;
static const int B = 168, H = 144;
static const uint16_t VG = 0 /* schwarz */, HG = 1;
static void zeigen() { lcd.refresh(); }  // auch ohne Änderung ≥ 1×/s: hält das LCD gesund (VCOM)
#endif
#endif
static const int TS = H >= 200 ? 2 : 1;  // Schriftgröße mit der Anzeige mitwachsen lassen
// Entfernung zum Abzweig: große, gut lesbare Schrift unten im Bild
#include <Fonts/FreeSansBold18pt7b.h>
#include <Fonts/FreeSansBold24pt7b.h>
static const bool QUER = B > H * 1.2f;       // Querformat (CYD): Entfernung rechts neben dem Pfeil
static const GFXfont* ZAHL = H >= 200 && !QUER ? &FreeSansBold24pt7b : &FreeSansBold18pt7b;
static const int BAND = H >= 200 ? 46 : 32;  // Höhe des Streifens für die Entfernung
static int HA = H;                            // Höhe, die der Pfeil nutzen darf
static int CXA = B / 2;                       // waagerechte Mitte des Pfeils

namespace anzeige {

static const float GRAD = 0.0174533f;
static uint16_t vg = VG, hg = HG;

static void loeschen() { g.fillScreen(hg); }

// Text waagrecht zentriert, y = Mitte der Zeile
static void text(const char* s, int x, int y, int groesse) {
  int16_t bx, by;
  uint16_t w, h;
  g.setTextSize(groesse);
  g.setTextColor(vg);
  g.getTextBounds(s, 0, 0, &bx, &by, &w, &h);
  g.setCursor(x - w / 2, y - h / 2);
  g.print(s);
}

// Dicke Linie mit runden Enden
static void linie(float x0, float y0, float x1, float y1, float d, uint16_t f) {
  float dx = x1 - x0, dy = y1 - y0, l = sqrtf(dx * dx + dy * dy);
  if (l < 0.5f) { g.fillCircle(x0, y0, d / 2, f); return; }
  float nx = -dy / l * d / 2, ny = dx / l * d / 2;
  g.fillTriangle(x0 + nx, y0 + ny, x1 + nx, y1 + ny, x1 - nx, y1 - ny, f);
  g.fillTriangle(x0 + nx, y0 + ny, x0 - nx, y0 - ny, x1 - nx, y1 - ny, f);
  g.fillCircle(x0, y0, d / 2, f);
  g.fillCircle(x1, y1, d / 2, f);
}

// Pfeilspitze bei (x, y) in Richtung w (Grad, 0 = oben), Größe k; innen > 0: um so viele Pixel
// nach innen versetzt (für den hohlen Pfeil) – Dreieck um seinen Inkreismittelpunkt verkleinert
static void spitze(float x, float y, float w, float k, uint16_t f, float innen = 0) {
  float dx = sinf(w * GRAD), dy = -cosf(w * GRAD);
  float px[3] = {x + dx * k, x - dx * k * 0.2f + dy * k, x - dx * k * 0.2f - dy * k};
  float py[3] = {y + dy * k, y - dy * k * 0.2f - dx * k, y - dy * k * 0.2f + dx * k};
  if (innen > 0) {
    const float ri = 0.468f * k, ix = x + dx * 0.268f * k, iy = y + dy * 0.268f * k, s = fmaxf(0, (ri - innen) / ri);
    for (int i = 0; i < 3; i++) {
      px[i] = ix + (px[i] - ix) * s;
      py[i] = iy + (py[i] - iy) * s;
    }
  }
  g.fillTriangle(px[0], py[0], px[1], py[1], px[2], py[2], f);
}

// Gerader Pfeil durch die Mitte, gedreht um w; hohl = Richtung unsicher (Stand, kein Fix)
static void gerade(float w, bool hohl) {
  const float cx = B / 2, cy = H / 2, r = H * 0.42f, d = H * 0.11f, k = d * 1.9f, rand = 4 * TS;
  float dx = sinf(w * GRAD), dy = -cosf(w * GRAD);
  float sx = cx + dx * (r - d * 1.6f), sy = cy + dy * (r - d * 1.6f);
  float kx = cx + dx * (r - d * 1.8f), ky = cy + dy * (r - d * 1.8f);
  linie(cx - dx * r, cy - dy * r, sx, sy, d, vg);
  spitze(kx, ky, w, k, vg);
  if (hohl) {  // innen wieder ausmalen: bleibt ein Umriss
    linie(cx - dx * r, cy - dy * r, sx, sy, d - 2 * rand, hg);
    spitze(kx, ky, w, k, hg, rand);
  }
}

// Abbiegepfeil: Stiel von unten bis zur Mitte, dann im Winkel w weiter (wie cockpit.js)
static void abzweig(float w) {
  if (w > 150) w = 150;
  if (w < -150) w = -150;
  const bool scharf = fabsf(w) > 110;  // Knick höher, sonst läuft der Arm in den Stiel
  const float cx = CXA, cy = HA * (scharf ? 0.32f : 0.55f), r = HA * 0.36f, d = HA * 0.11f;
  const float l = r * (scharf ? 0.95f : 0.85f);
  float ex = cx + sinf(w * GRAD) * l, ey = cy - cosf(w * GRAD) * l;
  linie(cx, HA - d, cx, cy, d, vg);
  linie(cx, cy, ex, ey, d, vg);
  spitze(ex, ey, w, d * 1.7f, vg);
}

static void wenden() {
  const float cx = CXA, d = HA * 0.11f, rr = fminf(B * 0.16f, HA * 0.22f), oben = HA * 0.38f;
  linie(cx + rr, HA - d, cx + rr, oben, d, vg);
  for (int a = 0; a < 180; a += 10) {  // Bogen oben
    float a0 = a * GRAD, a1 = (a + 10) * GRAD;
    linie(cx + cosf(a0) * rr, oben - sinf(a0) * rr, cx + cosf(a1) * rr, oben - sinf(a1) * rr, d, vg);
  }
  linie(cx - rr, oben, cx - rr, HA * 0.62f, d, vg);
  spitze(cx - rr, HA * 0.62f + d, 180, d * 1.7f, vg);
}

static void kreisel(float w, int nr) {
  const float cx = CXA, cy = HA * 0.45f, rr = HA * 0.17f, d = HA * 0.09f;
  g.fillCircle(cx, cy, rr + d / 2, vg);
  g.fillCircle(cx, cy, rr - d / 2, hg);
  linie(cx, HA - d, cx, cy + rr, d, vg);
  float sx = cx + sinf(w * GRAD) * rr, sy = cy - cosf(w * GRAD) * rr;
  float ex = cx + sinf(w * GRAD) * rr * 2.1f, ey = cy - cosf(w * GRAD) * rr * 2.1f;
  linie(sx, sy, ex, ey, d, vg);
  spitze(ex, ey, w, d * 1.8f, vg);
  if (nr > 0) {
    char t[4];
    snprintf(t, sizeof t, "%d", nr);
    text(t, cx, cy, max(1, (int)((rr - d / 2) * 1.5f / 8)));  // Ziffer passt in den Ring
  }
}

static void ziel() {
  const float x = B * 0.36f, d = H * 0.06f;
  linie(x, H * 0.85f, x, H * 0.15f, d, vg);
  const int f = H / 14, x0 = x + d / 2, y0 = H * 0.15f;
  for (int i = 0; i < 4; i++)
    for (int j = 0; j < 3; j++)
      g.fillRect(x0 + i * f, y0 + j * f, f, f, (i + j) % 2 ? hg : vg);
  g.drawRect(x0, y0, 4 * f, 3 * f, vg);
}

// Entfernung bis zum Abzweig, unten in großer Schrift. Gerundet, damit die Zahl nicht flattert:
// unter 200 m auf 10 m, darunter … bis 1 km auf 50 m, sonst „1,2 km“; die letzten Meter „jetzt“.
static void entfernungText(float bis, char* s, size_t n) {
  int m = (int)(bis + 0.5f);
  if (m < 25) snprintf(s, n, "jetzt");
  else if (m < 200) snprintf(s, n, "%d m", (m + 5) / 10 * 10);
  else if (m < 1000) snprintf(s, n, "%d m", (m + 25) / 50 * 50);
  else snprintf(s, n, "%d,%d km", m / 1000, (m % 1000 + 50) / 100 % 10);
}

// Abbiegepfeil mit Entfernung. Hochkant: Zahl unten, Pfeil darüber. Quer: Zahl rechtsbündig
// neben dem Pfeil, der Pfeil nimmt die Breite links davon (er ist etwa 1,1× so breit wie hoch).
static void abbiegen(const pn::Pfeil& p) {
  char s[16];
  entfernungText(p.bis, s, sizeof s);
  int16_t x1, y1;
  uint16_t w, h;
  g.setFont(ZAHL);
  g.setTextSize(1);
  g.setTextColor(vg);
  g.getTextBounds(s, 0, 0, &x1, &y1, &w, &h);
  if (QUER) {
    const int frei = B - (int)w - 10;
    HA = min(H, (int)(frei / 1.1f));
    CXA = frei / 2;
    g.setCursor(B - 6 - (int)w - x1, H / 2 - (int)h / 2 - y1);
  } else {
    HA = H - BAND;
    g.setCursor(B / 2 - (int)w / 2 - x1, H - 4 - (h + y1));
  }
  g.print(s);
  g.setFont(nullptr);
  if (p.hinweis == pn::WENDE) wenden();
  else if (p.hinweis == pn::KREISEL) kreisel(p.winkel, p.nr);
  else abzweig(p.winkel);
  HA = H;
  CXA = B / 2;
}

static void akkuKlein(int p) {
  if (p < 0 || p >= 15) return;  // nur, wenn er knapp wird
  int x = B - 26 * TS, y = 4;
#if defined(ANZEIGE_RUND)
  x = B / 2 - 10 * TS;  // rund: oben in der Mitte, sonst abgeschnitten
#endif
  g.drawRect(x, y, 18 * TS, 9 * TS, vg);
  g.fillRect(x + 18 * TS, y + 3 * TS, 2 * TS, 3 * TS, vg);
  g.fillRect(x + 2 * TS, y + 2 * TS, max(1, 14 * TS * p / 100), 5 * TS, vg);
}

// Hintergrundlicht (rund, CYD). CYD: mit LICHT_AUTO nach dem Lichtsensor – hell am Tag, gedimmt
// in der Dämmerung. Die Richtung des Sensors (Wert steigt bei Dunkelheit) bitte am Gerät prüfen:
// pio device monitor zeigt den Wert alle 10 s.
#ifndef CYD_DREHUNG
#define CYD_DREHUNG 1
#endif
#ifndef LDR_DUNKEL
#define LDR_DUNKEL 1500
#endif
void licht(bool an) {
#if defined(ANZEIGE_RUND) || defined(BOARD_CYD)
  static int stufe = -1;
  int soll = an ? 255 : 0;
#if defined(BOARD_CYD) && defined(LICHT_AUTO)
  static uint32_t zuletzt = 0;
  int ldr = analogRead(PIN_LDR);
  if (millis() - zuletzt > 10000) { Serial.printf("Lichtsensor: %d\n", ldr); zuletzt = millis(); }
  if (an && ldr > LDR_DUNKEL) soll = 60;
#endif
  if (soll != stufe) {
    pinMode(PIN_LICHT, OUTPUT);
    analogWrite(PIN_LICHT, soll);
    stufe = soll;
  }
#else
  (void)an;
#endif
}

void beginnen() {
#if defined(ANZEIGE_VORSCHAU)
#elif defined(BOARD_CYD)
  hspi.begin(PIN_SCK, PIN_MISO, PIN_MOSI, PIN_CS);
#if defined(CYD_ST7789)
  tft.init(240, 320);
  tft.setSPISpeed(40000000);
#else
  tft.begin(40000000);
#endif
  tft.setRotation(CYD_DREHUNG);  // quer; 3 = um 180° gedreht (USB-Buchse auf der anderen Seite)
  tft.fillScreen(0);
  licht(true);
#elif defined(ANZEIGE_RUND)
  SPI.begin(PIN_SCK, -1, PIN_MOSI, -1);
  tft.begin(40000000);
  tft.fillScreen(0);
  licht(true);
#else
  SPI.begin(PIN_SCK, -1, PIN_MOSI, -1);
  lcd.begin();
  lcd.clearDisplay();
#endif
  g.setTextWrap(false);
}

void pfeil(const pn::Pfeil& p, int akku, bool blink) {
  using pn::Anzeige;
  // Abseits blinkt (Farben tauschen), sonst normal
  bool tausch = p.art == Anzeige::ABSEITS && blink;
  vg = tausch ? HG : VG;
  hg = tausch ? VG : HG;
  loeschen();
  switch (p.art) {
    case Anzeige::FOLGEN:
    case Anzeige::ABSEITS:
      gerade(p.winkel, p.unsicher);
      break;
    case Anzeige::ABZWEIG:
      abbiegen(p);
      break;
    case Anzeige::WENDEN:
      wenden();
      break;
    case Anzeige::ZIEL:
      ziel();
      break;
    case Anzeige::WARTE_GPS: {
      // drei Punkte, einer davon dick: „sucht“
      int k = (millis() / 1000) % 3;
      for (int i = 0; i < 3; i++) g.fillCircle(B / 2 + (i - 1) * 24 * TS, H / 2, (i == k ? 8 : 4) * TS, vg);
      break;
    }
    case Anzeige::KEINE_ROUTE:
      vg = VG;
      hg = HG;
      meldung("Keine Route", "per Bluetooth");
      return;
  }
  akkuKlein(akku);
  licht(true);
  zeigen();
  vg = VG;
  hg = HG;
}

void meldung(const char* z1, const char* z2) {
  vg = VG;
  hg = HG;
  loeschen();
  text(z1, B / 2, H / 2 - (z2 ? 10 * TS : 0), 2 * TS);
  if (z2) text(z2, B / 2, H / 2 + 12 * TS, TS);
  zeigen();
}

void fortschritt(float a) {
  loeschen();
  text("Empfang", B / 2, H / 2 - 16 * TS, 2 * TS);
  int b = B * 0.7f, x = (B - b) / 2, h = 14 * TS;
  g.drawRect(x, H / 2, b, h, vg);
  g.fillRect(x + 2, H / 2 + 2, (int)((b - 4) * fminf(1, fmaxf(0, a))), h - 4, vg);
  zeigen();
}

void akkuZeigen(int p) {
  loeschen();
  int b = B / 2, h = H / 4, x = (B - b) / 2, y = (H - h) / 2;
  g.drawRect(x, y, b, h, vg);
  g.drawRect(x + 1, y + 1, b - 2, h - 2, vg);
  g.fillRect(x + b, y + h / 3, 6 * TS, h / 3, vg);
  if (p >= 0) g.fillRect(x + 4, y + 4, (b - 8) * min(100, p) / 100, h - 8, vg);
  char t[12];
  if (p >= 0) snprintf(t, sizeof t, "%d %%", p);
  else snprintf(t, sizeof t, "?");  // nicht messbar (Powerbank)
  text(t, B / 2, y + h + 14 * TS, 2 * TS);
  zeigen();
}

void aus() {
  loeschen();
  zeigen();
  licht(false);
}

}  // namespace anzeige
