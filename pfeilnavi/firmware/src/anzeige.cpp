// Pfeilnavi – Anzeige (siehe anzeige.h). Gezeichnet wird mit Adafruit_GFX; die Formen ähneln den
// Pfeilen im Cockpit der App (cockpit.js, pfeil()).
#include "anzeige.h"

#include <Adafruit_GFX.h>
#include <Arduino.h>
#include <SPI.h>
#include <math.h>

#include "pins.h"

#if defined(ANZEIGE_VORSCHAU)  // auf dem Rechner (pruefung/vorschau): nur in den Puffer, wie Sharp
static GFXcanvas1 bild(168, 144);
static Adafruit_GFX& g = bild;
static const int B = 168, H = 144;
static const uint16_t VG = 0, HG = 1;
static void zeigen() {}
namespace anzeige { const uint8_t* vorschauPuffer(int& b, int& h) { b = B; h = H; return bild.getBuffer(); } }
#elif defined(ANZEIGE_RUND)
#include <Adafruit_GC9A01A.h>
static Adafruit_GC9A01A tft(&SPI, PIN_CS, PIN_DC, -1);
static GFXcanvas1 bild(240, 240);  // erst in den Puffer, dann am Stück senden (kein Flackern)
static Adafruit_GFX& g = bild;
static const int B = 240, H = 240;
static const uint16_t VG = 1, HG = 0;
static void zeigen() { tft.drawBitmap(0, 0, bild.getBuffer(), B, H, 0xFFE0 /* gelb */, 0x0000); }
#else
#include <Adafruit_SharpMem.h>
static Adafruit_SharpMem lcd(&SPI, PIN_CS, 168, 144, 2000000);
static Adafruit_GFX& g = lcd;
static const int B = 168, H = 144;
static const uint16_t VG = 0 /* schwarz */, HG = 1;
static void zeigen() { lcd.refresh(); }  // auch ohne Änderung ≥ 1×/s: hält das LCD gesund (VCOM)
#endif

namespace anzeige {

static const float GRAD = 0.0174533f;
static uint16_t vg = VG, hg = HG;

static void loeschen() { g.fillScreen(hg); }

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
  const float cx = B / 2, cy = H / 2, r = H * 0.42f, d = H * 0.11f, k = d * 1.9f, rand = 4;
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
  const float cx = B / 2, cy = H * (scharf ? 0.32f : 0.55f), r = H * 0.36f, d = H * 0.11f;
  const float l = r * (scharf ? 0.95f : 0.85f);
  float ex = cx + sinf(w * GRAD) * l, ey = cy - cosf(w * GRAD) * l;
  linie(cx, H - d, cx, cy, d, vg);
  linie(cx, cy, ex, ey, d, vg);
  spitze(ex, ey, w, d * 1.7f, vg);
}

static void wenden() {
  const float cx = B / 2, d = H * 0.11f, rr = B * 0.16f, oben = H * 0.38f;
  linie(cx + rr, H - d, cx + rr, oben, d, vg);
  for (int a = 0; a < 180; a += 10) {  // Bogen oben
    float a0 = a * GRAD, a1 = (a + 10) * GRAD;
    linie(cx + cosf(a0) * rr, oben - sinf(a0) * rr, cx + cosf(a1) * rr, oben - sinf(a1) * rr, d, vg);
  }
  linie(cx - rr, oben, cx - rr, H * 0.62f, d, vg);
  spitze(cx - rr, H * 0.62f + d, 180, d * 1.7f, vg);
}

static void kreisel(float w, int nr) {
  const float cx = B / 2, cy = H * 0.45f, rr = H * 0.17f, d = H * 0.09f;
  g.fillCircle(cx, cy, rr + d / 2, vg);
  g.fillCircle(cx, cy, rr - d / 2, hg);
  linie(cx, H - d, cx, cy + rr, d, vg);
  float sx = cx + sinf(w * GRAD) * rr, sy = cy - cosf(w * GRAD) * rr;
  float ex = cx + sinf(w * GRAD) * rr * 2.1f, ey = cy - cosf(w * GRAD) * rr * 2.1f;
  linie(sx, sy, ex, ey, d, vg);
  spitze(ex, ey, w, d * 1.8f, vg);
  if (nr > 0) {
    char t[4];
    snprintf(t, sizeof t, "%d", nr);
    g.setTextSize(3);
    g.setTextColor(vg);
    g.setCursor(cx - 8, cy - 10);
    g.print(t);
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

// Balken unten: wie nah der Abzweig ist (voll = jetzt)
static void naehe(float bis, float vorlauf) {
  if (vorlauf <= 0) return;
  float a = 1 - fminf(1, bis / vorlauf);
  int b = B * 0.6f, x = (B - b) / 2, y = H - 6;
  g.drawRect(x, y, b, 5, vg);
  g.fillRect(x, y, (int)(b * a), 5, vg);
}

static void akkuKlein(int p) {
  if (p < 0 || p >= 15) return;  // nur, wenn er knapp wird
  int x = B - 26, y = 4;
#if defined(ANZEIGE_RUND)
  x = B / 2 - 10;  // rund: oben in der Mitte, sonst abgeschnitten
#endif
  g.drawRect(x, y, 18, 9, vg);
  g.fillRect(x + 18, y + 3, 2, 3, vg);
  g.fillRect(x + 2, y + 2, max(1, 14 * p / 100), 5, vg);
}

void beginnen() {
#if defined(ANZEIGE_VORSCHAU)
#elif defined(ANZEIGE_RUND)
  SPI.begin(PIN_SCK, -1, PIN_MOSI, -1);
  tft.begin(40000000);
  tft.fillScreen(0);
  pinMode(PIN_LICHT, OUTPUT);
  analogWrite(PIN_LICHT, 200);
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
      if (p.hinweis == pn::WENDE) wenden();
      else if (p.hinweis == pn::KREISEL) kreisel(p.winkel, p.nr);
      else abzweig(p.winkel);
      naehe(p.bis, p.vorlauf);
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
      for (int i = 0; i < 3; i++) g.fillCircle(B / 2 + (i - 1) * 24, H / 2, i == k ? 8 : 4, vg);
      break;
    }
    case Anzeige::KEINE_ROUTE:
      vg = VG;
      hg = HG;
      meldung("Keine Route", "per Bluetooth");
      return;
  }
  akkuKlein(akku);
  zeigen();
  vg = VG;
  hg = HG;
}

void meldung(const char* z1, const char* z2) {
  vg = VG;
  hg = HG;
  loeschen();
  g.setTextColor(vg);
  g.setTextSize(2);
  int16_t x, y;
  uint16_t w, h;
  g.getTextBounds(z1, 0, 0, &x, &y, &w, &h);
  g.setCursor((B - w) / 2, H / 2 - (z2 ? 18 : 8));
  g.print(z1);
  if (z2) {
    g.setTextSize(1);
    g.getTextBounds(z2, 0, 0, &x, &y, &w, &h);
    g.setCursor((B - w) / 2, H / 2 + 10);
    g.print(z2);
  }
  zeigen();
}

void fortschritt(float a) {
  loeschen();
  g.setTextColor(vg);
  g.setTextSize(2);
  g.setCursor(B / 2 - 42, H / 2 - 24);
  g.print("Empfang");
  int b = B * 0.7f, x = (B - b) / 2;
  g.drawRect(x, H / 2, b, 14, vg);
  g.fillRect(x + 2, H / 2 + 2, (int)((b - 4) * fminf(1, fmaxf(0, a))), 10, vg);
  zeigen();
}

void akkuZeigen(int p) {
  loeschen();
  int b = B / 2, h = H / 4, x = (B - b) / 2, y = (H - h) / 2;
  g.drawRect(x, y, b, h, vg);
  g.drawRect(x + 1, y + 1, b - 2, h - 2, vg);
  g.fillRect(x + b, y + h / 3, 6, h / 3, vg);
  g.fillRect(x + 4, y + 4, (b - 8) * max(0, min(100, p)) / 100, h - 8, vg);
  char t[8];
  snprintf(t, sizeof t, "%d %%", p);
  g.setTextColor(vg);
  g.setTextSize(2);
  g.setCursor(B / 2 - 24, y + h + 10);
  g.print(t);
  zeigen();
}

void aus() {
  loeschen();
  zeigen();
#if defined(ANZEIGE_RUND)
  analogWrite(PIN_LICHT, 0);
#endif
}

}  // namespace anzeige
