#include "ton.h"

#include <Arduino.h>
#include <Preferences.h>

#include "pins.h"

namespace ton {

#if PIN_TON >= 0
struct Klang { uint16_t hz, ms; };  // hz = 0: Pause
static const Klang ANKUENDIGUNG[] = {{2000, 120}};
static const Klang JETZT[] = {{2600, 90}, {0, 70}, {2600, 90}, {0, 70}, {2600, 90}};
static const Klang ABSEITS[] = {{700, 450}};
static const Klang ZIEL[] = {{1300, 140}, {1700, 140}, {2200, 260}};

static const Klang* folge = nullptr;
static int laenge = 0, schritt = 0;
static uint32_t bis = 0;
static bool ein = true;

static void hz(uint16_t f) { ledcWriteTone(PIN_TON, f); }  // 0 = still (Pin LOW)

void beginnen() {
  Preferences p;
  p.begin("pfeilnavi", true);
  ein = p.getBool("ton", true);
  p.end();
  ledcAttach(PIN_TON, 2000, 8);
  hz(0);
}

void spielen(pn::Signal s) {
  if (!ein) return;
  switch (s) {
    case pn::Signal::ANKUENDIGUNG: folge = ANKUENDIGUNG; laenge = 1; break;
    case pn::Signal::JETZT: folge = JETZT; laenge = 5; break;
    case pn::Signal::ABSEITS: folge = ABSEITS; laenge = 1; break;
    case pn::Signal::ZIEL: folge = ZIEL; laenge = 3; break;
    default: return;
  }
  schritt = 0;
  hz(folge[0].hz);
  bis = millis() + folge[0].ms;
}

void weiter() {
  if (!folge || (int32_t)(millis() - bis) < 0) return;
  if (++schritt >= laenge) {
    hz(0);
    folge = nullptr;
    return;
  }
  hz(folge[schritt].hz);
  bis = millis() + folge[schritt].ms;
}

bool an() { return ein; }

void umschalten() {
  ein = !ein;
  Preferences p;
  p.begin("pfeilnavi", false);
  p.putBool("ton", ein);
  p.end();
  if (ein) spielen(pn::Signal::ANKUENDIGUNG);  // zur Probe
  else aus();
}

void aus() {
  hz(0);
  folge = nullptr;
}
#else
void beginnen() {}
void spielen(pn::Signal) {}
void weiter() {}
bool an() { return false; }
void umschalten() {}
void aus() {}
#endif

}  // namespace ton
