// Pfeilnavi – Navigationskern (siehe navi.h)
#include "navi.h"

#include <math.h>
#include <stdlib.h>
#include <string.h>

namespace pn {

static const float GRAD = 0.017453292519943295f;

static inline uint16_t u16(const uint8_t* p) { return p[0] | p[1] << 8; }
static inline int16_t i16(const uint8_t* p) { return (int16_t)u16(p); }
static inline uint32_t u32(const uint8_t* p) { return p[0] | p[1] << 8 | p[2] << 16 | (uint32_t)p[3] << 24; }
static inline float winkel(float w) {  // auf −180 … 180
  w = fmodf(w, 360.f);
  if (w > 180) w -= 360;
  if (w <= -180) w += 360;
  return w;
}
static inline float peilung(float dx, float dy) { return atan2f(dx, dy) / GRAD; }  // 0 = Norden

uint32_t crc32(const uint8_t* d, size_t n, uint32_t crc) {
  crc = ~crc;
  while (n--) {
    crc ^= *d++;
    for (int k = 0; k < 8; k++) crc = (crc >> 1) ^ (0xEDB88320u & (0u - (crc & 1)));
  }
  return ~crc;
}

bool Route::anlegen() {
  if (!x) x = (float*)malloc(sizeof(float) * MAX_PUNKTE);
  if (!y) y = (float*)malloc(sizeof(float) * MAX_PUNKTE);
  if (!s) s = (float*)malloc(sizeof(float) * MAX_PUNKTE);
  if (!h) h = (Hinweis*)malloc(sizeof(Hinweis) * MAX_HINWEISE);
  return x && y && s && h;
}

Fehler routeLesen(const uint8_t* d, size_t len, Route* r) {
  if (len < KOPF + 4) return Fehler::ZU_KURZ;
  if (memcmp(d, "PNV1", 4) != 0) return Fehler::KENNUNG;
  const uint16_t n = u16(d + 4), nh = u16(d + 6);
  if (n < 2 || n > MAX_PUNKTE || nh > MAX_HINWEISE) return Fehler::ZU_GROSS;
  if (len != KOPF + 4 * (size_t)(n - 1) + 6 * (size_t)nh + 4) return Fehler::ZU_KURZ;
  if (crc32(d, len - 4) != u32(d + len - 4)) return Fehler::PRUEFSUMME;
  const uint8_t* h = d + KOPF + 4 * (n - 1);
  for (int i = 0; i < nh; i++) {
    const uint8_t* q = h + 6 * i;
    if (u16(q) >= n || q[2] > ZIEL) return Fehler::INHALT;
    if (i && u16(q) < u16(q - 6)) return Fehler::INHALT;  // Hinweise der Reihe nach
  }
  if (!r) return Fehler::OK;
  if (!r->anlegen()) return Fehler::ZU_GROSS;

  r->n = n;
  r->nh = nh;
  r->lat0 = (int32_t)u32(d + 8);
  r->lon0 = (int32_t)u32(d + 12);
  memcpy(r->name, d + 16, 16);
  r->name[16] = 0;
  r->crc = u32(d + len - 4);
  r->ky = 1.11195f;  // Meter je 1e-5 Grad (Erdradius 6371 km)
  r->kx = r->ky * cosf(r->lat0 * 1e-5f * GRAD);
  int32_t la = 0, lo = 0;
  r->x[0] = r->y[0] = r->s[0] = 0;
  for (int i = 1; i < n; i++) {
    const uint8_t* p = d + KOPF + 4 * (i - 1);
    la += i16(p);
    lo += i16(p + 2);
    r->x[i] = lo * r->kx;
    r->y[i] = la * r->ky;
    r->s[i] = r->s[i - 1] + hypotf(r->x[i] - r->x[i - 1], r->y[i] - r->y[i - 1]);
  }
  for (int i = 0; i < nh; i++) {
    const uint8_t* q = h + 6 * i;
    Hinweis& z = r->h[i];
    z.idx = u16(q);
    z.art = q[2];
    z.nr = q[3];
    z.winkel = i16(q + 4);
    z.s = r->s[z.idx];
  }
  return Fehler::OK;
}

/* ---------- Navi ---------- */

void Navi::route(const Route* r, float start) {
  r_ = r;
  s_ = (r && start >= 0 && start <= r->laenge()) ? start : -1;
  kurs_ = -1;
  kursFrisch_ = false;
  abseitsN_ = wendenN_ = 0;
  naechster_ = 0;
  hatteFix_ = false;
  glatt_ = 0;
  letzter_ = Pfeil();
}

float Navi::richtung(int seg) const {
  return peilung(r_->x[seg + 1] - r_->x[seg], r_->y[seg + 1] - r_->y[seg]);
}

int Navi::segBei(float s) const {
  int a = 0, b = r_->n - 1;
  if (s <= 0) return 0;
  if (s >= r_->s[b]) return b - 1;
  while (b - a > 1) {
    int m = (a + b) >> 1;
    if (r_->s[m] <= s) a = m; else b = m;
  }
  return a;
}

void Navi::punktBei(float s, float& x, float& y) const {
  int i = segBei(s);
  float l = r_->s[i + 1] - r_->s[i], u = l > 0 ? (s - r_->s[i]) / l : 0;
  if (u < 0) u = 0;
  if (u > 1) u = 1;
  x = r_->x[i] + (r_->x[i + 1] - r_->x[i]) * u;
  y = r_->y[i] + (r_->y[i + 1] - r_->y[i]) * u;
}

// Nächster Punkt der Route zwischen den Metern von … bis. Abschnitte gegen die Fahrtrichtung
// bekommen einen Aufschlag – so gewinnt auf Hin- und Rückweg derselben Straße die richtige Seite.
// frueh: unter fast gleich guten Treffern (bis 15 m schlechter) den ersten nehmen – beim Start
// einer Runde, die mehrmals über dieselbe Stelle führt.
Navi::Treffer Navi::suche(float x, float y, float von, float bis, bool gegenStrafen, bool frueh) const {
  Treffer t;
  const int a = von <= 0 ? 0 : segBei(von);
  for (int lauf = 0; lauf < (frueh ? 2 : 1); lauf++) {
    const float grenze = t.d + 15;
    for (int i = a; i < r_->n - 1 && r_->s[i] <= bis; i++) {
      float ax = x - r_->x[i], ay = y - r_->y[i];
      float sx = r_->x[i + 1] - r_->x[i], sy = r_->y[i + 1] - r_->y[i], l2 = sx * sx + sy * sy;
      float u = l2 > 0 ? (ax * sx + ay * sy) / l2 : 0;
      if (u < 0) u = 0;
      if (u > 1) u = 1;
      float wert = hypotf(ax - u * sx, ay - u * sy);
      if (gegenStrafen && l2 > 0 && fabsf(winkel(kurs_ - richtung(i))) > 100) wert += p_.gegenStrafe;
      if (lauf ? wert <= grenze : wert < t.d) {
        t.d = wert;
        t.s = r_->s[i] + u * (r_->s[i + 1] - r_->s[i]);
        t.seg = i;
        if (lauf) break;
      }
    }
  }
  if (t.seg >= 0 && (gegenStrafen || frueh)) {  // echten Abstand zurückgeben
    float px, py;
    punktBei(t.s, px, py);
    t.d = hypotf(x - px, y - py);
  }
  return t;
}

Pfeil Navi::schritt(const Fix& f) {
  Pfeil a;
  if (!r_ || r_->n < 2) return letzter_ = a;  // KEINE_ROUTE
  if (!f.gueltig) {
    if (!hatteFix_) { a.art = Anzeige::WARTE_GPS; return letzter_ = a; }
    a = letzter_;  // Tunnel o. ä.: letzten Pfeil hohl weiter zeigen
    a.unsicher = true;
    return letzter_ = a;
  }
  hatteFix_ = true;

  // Fahrtrichtung: nur in Bewegung brauchbar, im Stand bleibt die letzte stehen
  kursFrisch_ = f.v >= p_.vKurs && f.kurs >= 0;
  if (kursFrisch_) kurs_ = f.kurs;
  const bool kursDa = kurs_ >= 0;

  const float x = (float)((f.lon * 1e5 - r_->lon0) * r_->kx);
  const float y = (float)((f.lat * 1e5 - r_->lat0) * r_->ky);
  const float L = r_->laenge();

  // Position auf der Route: erst nahe der letzten (Schleifen, Hin- und Rückweg), sonst überall
  Treffer t;
  if (s_ >= 0) t = suche(x, y, s_ - 30, s_ + fmaxf(300.f, f.v * 30), kursDa);
  if (t.d > p_.abseits) {
    Treffer g = suche(x, y, 0, L, kursDa, s_ < 0);
    // Sprung woandershin nur am Anfang oder wenn man dort schon eine Weile ist (Abkürzung)
    if (s_ < 0 || (g.d <= p_.abseits && abseitsN_ >= p_.abseitsFixe)) t = g;
  }
  if (t.d <= p_.abseits) {
    s_ = t.s;
    abseitsN_ = 0;
  } else {
    abseitsN_++;
    if (s_ < 0) s_ = t.s;
  }

  // Abseits: Pfeil zurück auf die Route, auf einen Punkt etwas voraus
  if (abseitsN_ >= p_.abseitsFixe) {
    Treffer n = suche(x, y, fmaxf(0, s_ - 200), L, false);
    float zx, zy;
    punktBei(fminf(L, n.s + p_.zurueck), zx, zy);
    a.art = Anzeige::ABSEITS;
    a.bis = n.d;
    a.winkel = kursDa ? winkel(peilung(zx - x, zy - y) - kurs_) : 0;
    a.unsicher = !kursFrisch_;
    wendenN_ = 0;
    return letzter_ = a;
  }

  // Ziel
  if (s_ >= L - p_.ziel) {
    a.art = Anzeige::ZIEL;
    a.hinweis = ZIEL;
    return letzter_ = a;
  }

  // Falsche Richtung auf der Route
  const int seg = segBei(s_);
  if (kursFrisch_ && fabsf(winkel(kurs_ - richtung(seg))) > 120) wendenN_++;
  else if (kursFrisch_) wendenN_ = 0;
  if (wendenN_ >= p_.wendenFixe) {
    a.art = Anzeige::WENDEN;
    a.hinweis = WENDE;
    a.winkel = 180;
    return letzter_ = a;
  }

  // Nächster Abzweig
  while (naechster_ < r_->nh && r_->h[naechster_].s < s_ - p_.nachlauf) naechster_++;
  while (naechster_ > 0 && r_->h[naechster_ - 1].s >= s_ - p_.nachlauf) naechster_--;  // zurückgesprungen
  const float vorlauf = fmaxf(p_.vorlaufMin, f.v * p_.vorlaufSek);
  for (uint16_t i = naechster_; i < r_->nh; i++) {
    const Hinweis& h = r_->h[i];
    float bis = h.s - s_;
    if (bis > vorlauf) break;
    if (h.art == GERADE || h.art == ZIEL) continue;
    a.art = Anzeige::ABZWEIG;
    a.hinweis = h.art;
    a.nr = h.nr;
    a.winkel = h.winkel;
    a.bis = bis > 0 ? bis : 0;
    a.vorlauf = vorlauf;
    a.idx = (int16_t)i;
    return letzter_ = a;
  }

  // Folgen: Pfeil auf einen Punkt etwas voraus, geglättet gegen GPS-Zittern
  float zx, zy;
  punktBei(fminf(L, s_ + p_.blick), zx, zy);
  float bezug = kursDa ? kurs_ : richtung(seg);
  float w = winkel(peilung(zx - x, zy - y) - bezug);
  glatt_ = letzter_.art == Anzeige::FOLGEN ? glatt_ + 0.5f * winkel(w - glatt_) : w;
  a.art = Anzeige::FOLGEN;
  a.winkel = glatt_;
  a.unsicher = !kursFrisch_;
  return letzter_ = a;
}

Signal Melder::schritt(const Pfeil& p) {
  const Anzeige vorher = vorher_;
  vorher_ = p.art;
  if (p.art == Anzeige::ABZWEIG && p.idx >= 0) {
    // GPS-Sprung zurück vor den Abzweig: nicht noch einmal melden (idx bleibt gemerkt)
    if (p.bis < jetzt_ && gemeldet_ != p.idx) {
      gemeldet_ = angekuendigt_ = p.idx;
      return Signal::JETZT;
    }
    if (angekuendigt_ != p.idx && gemeldet_ != p.idx) {
      angekuendigt_ = p.idx;
      return Signal::ANKUENDIGUNG;
    }
    return Signal::KEINS;
  }
  if ((p.art == Anzeige::ABSEITS || p.art == Anzeige::WENDEN) && p.art != vorher &&
      vorher != Anzeige::ABSEITS && vorher != Anzeige::WENDEN)
    return Signal::ABSEITS;
  if (p.art == Anzeige::ZIEL && vorher != Anzeige::ZIEL && vorher != Anzeige::KEINE_ROUTE) return Signal::ZIEL;
  return Signal::KEINS;
}

}  // namespace pn
