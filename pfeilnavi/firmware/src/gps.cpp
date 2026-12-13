// Pfeilnavi – GPS (siehe gps.h)
#include "gps.h"

#include <Arduino.h>
#include <TinyGPSPlus.h>

#include "pins.h"
#include "ubx.h"

namespace gps {

static TinyGPSPlus nmea;
static uint32_t letzter = 0;

// Lauscht kurz, ob NMEA-Sätze ankommen
static bool hoert(uint32_t baud) {
  Serial1.begin(baud, SERIAL_8N1, PIN_GPS_RX, PIN_GPS_TX);
  uint32_t t = millis();
  int dollar = 0;
  while (millis() - t < 1500) {
    if (Serial1.available() && Serial1.read() == '$' && ++dollar >= 2) return true;
    delay(1);
  }
  Serial1.end();
  return false;
}

// Alle Dialekte nacheinander; jeder Chip übergeht die fremden Befehle
static void nmeaSaetze(const char* const* liste) {
  char s[80];
  for (; *liste; liste++) {
    Serial1.write((const uint8_t*)s, ubx::satz(*liste, s));
    delay(20);
  }
}

static void einstellen() {
  uint8_t b[128];
  Serial1.write(b, ubx::gnss(true, b));         // falls beim Ausschalten angehalten (NEO-6M)
  delay(50);
  Serial1.write(b, ubx::alteEinstellungen(b));  // u-blox 6/7/8
  delay(50);
  Serial1.write(b, ubx::einstellungen(b));      // u-blox M9/M10 (zuletzt: Fahrrad-Modell gewinnt)
  delay(50);
  nmeaSaetze(ubx::NMEA_EINSTELLUNGEN);          // ATGM336H, Quectel/MediaTek
}

// Ein paar Sätze auf die serielle Konsole: daran sieht man den Chip ($GPRMC = nur GPS,
// $GNRMC = mehrere Systeme) und ob die Einstellungen greifen (danach nur noch RMC und GGA)
static void zeigen() {
  char z[90];
  size_t n = 0;
  int zeilen = 0;
  uint32_t t = millis();
  while (zeilen < 6 && millis() - t < 3000) {
    if (!Serial1.available()) { delay(1); continue; }
    char c = Serial1.read();
    nmea.encode(c);
    if (c == '\n' || n == sizeof z - 1) {
      z[n] = 0;
      if (n > 1 && z[0] == '$') { Serial.print("GPS: "); Serial.println(z); zeilen++; }
      n = 0;
    } else if (c != '\r') z[n++] = c;
  }
}

void beginnen() {
  // Aus dem Backup-Modus wecken: irgendetwas auf RX
  Serial1.begin(9600, SERIAL_8N1, PIN_GPS_RX, PIN_GPS_TX);
  Serial1.write(0xFF);
  Serial1.flush();
  delay(100);
  Serial1.end();
  // M10 ab Werk 9600 Bd; Drohnen-Module sind oft auf 115200 oder 38400 umgestellt
  for (uint32_t baud : {9600u, 38400u, 115200u, 57600u}) {
    if (hoert(baud)) {
      Serial.printf("GPS mit %u Bd\n", (unsigned)baud);
      einstellen();
      zeigen();
      return;
    }
  }
  Serial.println("GPS antwortet nicht – Verdrahtung prüfen (TX/RX gekreuzt?)");
  Serial1.begin(9600, SERIAL_8N1, PIN_GPS_RX, PIN_GPS_TX);
}

bool lesen(pn::Fix& f) {
  while (Serial1.available()) nmea.encode(Serial1.read());
  if (!nmea.location.isUpdated()) return false;
  f.gueltig = nmea.location.isValid() && nmea.location.age() < 2000;
  f.lat = nmea.location.lat();
  f.lon = nmea.location.lng();
  f.v = nmea.speed.isValid() ? nmea.speed.mps() : 0;
  f.kurs = nmea.course.isValid() ? nmea.course.deg() : -1;
  f.t = millis();
  if (f.gueltig) letzter = f.t;
  return true;
}

uint32_t letzterFix() { return letzter; }

void schlafen() {
  uint8_t b[32];
  Serial1.write(b, ubx::gnss(false, b));  // NEO-6M: kann nicht über UART geweckt werden → nur anhalten
  delay(50);
  Serial1.write(b, ubx::schlafen(b));     // u-blox 8/M10: Backup, wach bei Daten auf RX
  delay(20);
  nmeaSaetze(ubx::NMEA_SCHLAFEN);         // MediaTek: Standby
  Serial1.flush();
}

}  // namespace gps
