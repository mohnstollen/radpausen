// Pfeilnavi – Firmware für Seeed XIAO ESP32-C3 oder CYD (ESP32-2432S028R) + u-blox-M10-GPS + Anzeige.
// Die Route liegt auf dem Gerät (LittleFS /route.bin). Unterwegs braucht es kein Handy.
//
// Bedienung (ein Taster):  kurz = Akkustand zeigen · 2× kurz = Ton an/aus · 2 s halten = aus · drücken im Aus = an
// CYD: Taster = BOOT-Taste oder irgendwo aufs Display tippen; einschalten mit BOOT.
// Aufbau und Ablauf: pfeilnavi/README.md, Bluetooth und Format: pfeilnavi/protokoll.md.
#include <Arduino.h>
#include <LittleFS.h>
#include <esp_idf_version.h>
#include <esp_sleep.h>

#include "anzeige.h"
#include "funk.h"
#include "gps.h"
#include "navi.h"
#include "pins.h"
#include "ton.h"

static pn::Route route;  // Felder ~110 KB auf dem Heap, vor Bluetooth angelegt (setup)
static pn::Navi navi;
static pn::Melder melder;  // wann piepen und blinken
static bool routeDa = false;

// Übersteht den Tiefschlaf: nach dem Einschalten geht es an derselben Stelle weiter
RTC_DATA_ATTR static uint32_t rtcRoute = 0;
RTC_DATA_ATTR static float rtcFortschritt = -1;

static const char* DATEI = "/route.bin";

/* ---------- Akku ---------- */
static int akkuMv() {
#if PIN_AKKU >= 0
  uint32_t s = 0;
  for (int i = 0; i < 8; i++) s += analogReadMilliVolts(PIN_AKKU);
  return s / 8 * 2;  // Teiler 1:2
#else
  return 0;  // nicht messbar (Powerbank): Anzeige „?“, nie „Akku leer“
#endif
}

/* ---------- Taster, Touch, LED ---------- */
static bool gedrueckt() {
#if PIN_TOUCH_IRQ >= 0
  if (digitalRead(PIN_TOUCH_IRQ) == LOW) return true;
#endif
  return digitalRead(PIN_TASTER) == LOW;
}

#if PIN_TOUCH_IRQ >= 0
// XPT2046 einmal ansprechen (Messbefehl mit PD = 00): danach meldet PENIRQ jede Berührung.
// Koordinaten braucht das Pfeilnavi nicht – der ganze Bildschirm ist ein Taster.
static void touchBereit() {
  pinMode(PIN_TOUCH_CS, OUTPUT);
  pinMode(PIN_TOUCH_CLK, OUTPUT);
  pinMode(PIN_TOUCH_MOSI, OUTPUT);
  pinMode(PIN_TOUCH_MISO, INPUT);
  pinMode(PIN_TOUCH_IRQ, INPUT);
  digitalWrite(PIN_TOUCH_CLK, LOW);
  digitalWrite(PIN_TOUCH_CS, LOW);
  const uint32_t befehl = 0xD0u << 16;  // 8 Bit Befehl, 16 Takte für die Antwort
  for (int i = 23; i >= 0; i--) {
    digitalWrite(PIN_TOUCH_MOSI, (befehl >> i) & 1);
    digitalWrite(PIN_TOUCH_CLK, HIGH);
    delayMicroseconds(2);
    digitalWrite(PIN_TOUCH_CLK, LOW);
    delayMicroseconds(2);
  }
  digitalWrite(PIN_TOUCH_CS, HIGH);
}
#endif

// RGB-LED (CYD): rot abseits oder falsche Richtung, grün kurz bei der Ankündigung und blinkend
// auf den letzten Metern vor dem Abzweig – auch aus dem Augenwinkel sichtbar
static void led(bool rot, bool gruen) {
#if PIN_LED_ROT >= 0
  digitalWrite(PIN_LED_ROT, rot ? LOW : HIGH);
  digitalWrite(PIN_LED_GRUEN, gruen ? LOW : HIGH);
#else
  (void)rot;
  (void)gruen;
#endif
}
static int akkuProzent(int mv) {  // grobe Entladekurve einer LiPo-Zelle
  static const int tab[][2] = {{4180, 100}, {4060, 90}, {3980, 80}, {3920, 70}, {3870, 60}, {3830, 50},
                               {3790, 40}, {3750, 30}, {3710, 20}, {3650, 10}, {3500, 3}, {3300, 0}};
  if (mv < 1000) return -1;  // kein Teiler verdrahtet / USB ohne Akku
  if (mv >= tab[0][0]) return 100;
  for (int i = 1; i < 12; i++)
    if (mv >= tab[i][0])
      return tab[i][1] + (tab[i - 1][1] - tab[i][1]) * (mv - tab[i][0]) / (tab[i - 1][0] - tab[i][0]);
  return 0;
}

/* ---------- Route ---------- */
static bool routeLaden() {
  File f = LittleFS.open(DATEI, "r");
  if (!f) return false;
  size_t n = f.size();
  bool ok = n <= pn::max_bytes() && f.read(funk::puffer(), n) == n &&
            pn::routeLesen(funk::puffer(), n, &route) == pn::Fehler::OK;
  f.close();
  if (ok) {
    navi.route(&route, route.crc == rtcRoute ? rtcFortschritt : -1);
    Serial.printf("Route „%s“: %u Punkte, %u Hinweise, %.1f km\n", route.name, route.n, route.nh, route.laenge() / 1000);
  }
  return ok;
}

static void routeSpeichern(size_t n) {
  File f = LittleFS.open(DATEI, "w");
  bool ok = f && f.write(funk::puffer(), n) == n;
  if (f) f.close();
  routeDa = ok && routeLaden();
  if (routeDa) {
    navi.route(&route);  // neue Route: von vorn
    rtcRoute = route.crc;
    rtcFortschritt = -1;
  }
  funk::gespeichert(routeDa);
}

/* ---------- Aus ---------- */
static void ausschalten() {
  rtcFortschritt = navi.fortschritt();
  rtcRoute = routeDa ? route.crc : 0;
  anzeige::meldung("Aus");
  ton::aus();
  gps::schlafen();
  while (gedrueckt()) delay(10);  // loslassen abwarten, sonst gleich wieder an
  delay(300);
  anzeige::aus();
#if PIN_LED_ROT >= 0
  led(false, false);
#endif
#if CONFIG_IDF_TARGET_ESP32  // CYD: BOOT-Taste (GPIO 0, Pull-up auf der Platine)
  esp_sleep_enable_ext0_wakeup((gpio_num_t)PIN_TASTER, 0);
#elif ESP_IDF_VERSION_MAJOR >= 6  // Pull-up hält ESP-IDF im Schlaf selbst (ESP_SLEEP_GPIO_ENABLE_INTERNAL_RESISTORS)
  esp_sleep_enable_gpio_wakeup_on_hp_periph_powerdown(1ULL << PIN_TASTER, ESP_GPIO_WAKEUP_GPIO_LOW);
#else
  esp_deep_sleep_enable_gpio_wakeup(1ULL << PIN_TASTER, ESP_GPIO_WAKEUP_GPIO_LOW);
#endif
  esp_deep_sleep_start();
}

/* ---------- Start ---------- */
void setup() {
  setCpuFrequencyMhz(80);  // reicht dicke, spart Strom
  Serial.begin(115200);
  pinMode(PIN_TASTER, INPUT_PULLUP);
#if PIN_TOUCH_IRQ >= 0
  touchBereit();
#endif
#if PIN_LED_ROT >= 0
  for (int p : {PIN_LED_ROT, PIN_LED_GRUEN, PIN_LED_BLAU}) {
    pinMode(p, OUTPUT);
    digitalWrite(p, HIGH);  // aus
  }
#endif
  analogReadResolution(12);
  anzeige::beginnen();
  ton::beginnen();

  int mv = akkuMv();
  if (mv > 1000 && mv < 3350) {  // Akku leer: gar nicht erst starten
    anzeige::meldung("Akku leer", "bitte laden");
    delay(3000);
    ausschalten();
  }

  // Große Blöcke zuerst holen, solange der Heap noch frei ist (vor Bluetooth)
  if (!route.anlegen() || !funk::puffer()) {
    anzeige::meldung("Zu wenig RAM");
    Serial.printf("Zu wenig RAM, frei: %u\n", (unsigned)ESP.getFreeHeap());
    while (true) delay(1000);
  }
  if (!LittleFS.begin(true)) Serial.println("LittleFS geht nicht");
  routeDa = routeLaden();
  funk::beginnen("Pfeilnavi");
  gps::beginnen();
}

/* ---------- Schleife ---------- */
void loop() {
  static uint32_t zuletzt = 0, tasterAb = 0, akkuBis = 0, statusZeit = 0, tippZeit = 0, tonBis = 0, gruenBis = 0;
  static int akku = -1;
  static bool blink = false;
  const uint32_t jetzt = millis();
  ton::weiter();

  // Taster: kurz = Akku, zweimal kurz = Ton an/aus, lang = aus
  bool unten = gedrueckt();
  if (unten && !tasterAb) tasterAb = jetzt;
  if (unten && tasterAb && jetzt - tasterAb > 2000) ausschalten();
  if (!unten && tasterAb) {
    if (jetzt - tasterAb > 50) {
      if (tippZeit && jetzt - tippZeit < 600) {
        ton::umschalten();
        tonBis = jetzt + 1500;
        akkuBis = tippZeit = 0;
#if PIN_TON >= 0
        anzeige::meldung(ton::an() ? "Ton an" : "Ton aus");
#else
        anzeige::meldung("kein Ton", "nicht verbaut");
#endif
      } else {
        akkuBis = jetzt + 3000;
        tippZeit = jetzt;
      }
    }
    tasterAb = 0;
  }

  // Neue Route per Bluetooth
  size_t n;
  if (funk::fertig(n)) routeSpeichern(n);
  float e = funk::empfang();
  if (e >= 0) {
    if (jetzt - zuletzt > 200) { anzeige::fortschritt(e); zuletzt = jetzt; }
    return;
  }

  // GPS → Navi: bei jedem Fix, ohne Fix einmal je Sekunde (zeigt „sucht“ bzw. hohlen Pfeil)
  pn::Fix f;
  bool neu = gps::lesen(f);
  if (!neu && jetzt - zuletzt < 1000) { delay(10); return; }
  if (!neu) f.gueltig = false;
  zuletzt = jetzt;
  blink = !blink;

  pn::Pfeil p = routeDa ? navi.schritt(f) : pn::Pfeil();
  rtcFortschritt = navi.fortschritt();
  if (jetzt - statusZeit > 10000 || akku < 0) {
    akku = akkuProzent(akkuMv());
    statusZeit = jetzt;
    if (akku == 0) {
      anzeige::meldung("Akku leer");
      delay(2000);
      ausschalten();
    }
  }
  // Ton und Blinken: Ankündigung 1× (Bild einmal umgekehrt), auf den letzten Metern blinkt es
  pn::Signal sig = melder.schritt(p);
  ton::spielen(sig);
  if (sig == pn::Signal::ANKUENDIGUNG) gruenBis = jetzt + 400;
  const bool kurz = pn::Melder::jetztPhase(p);
  const bool rot = p.art == pn::Anzeige::ABSEITS || p.art == pn::Anzeige::WENDEN;
  led(rot, (kurz && blink) || gruenBis > jetzt);
  const bool invers = sig == pn::Signal::ANKUENDIGUNG || ((kurz || p.art == pn::Anzeige::ABSEITS) && blink);
  if (tonBis > jetzt) {
    // „Ton an/aus“ noch stehen lassen
  } else if (akkuBis > jetzt) anzeige::akkuZeigen(akku);
  else anzeige::pfeil(p, akku, invers);

  funk::Status s;
  s.akku = akku < 0 ? 0 : akku;
  s.fix = gps::letzterFix() && jetzt - gps::letzterFix() < 3000;
  s.anzeige = (uint8_t)p.art;
  s.route = routeDa ? route.crc : 0;
  s.fortschritt = navi.fortschritt() > 0 ? (uint32_t)navi.fortschritt() : 0;
  funk::status(s);
}
