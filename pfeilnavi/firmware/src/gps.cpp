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
      uint8_t b[64];
      Serial1.write(b, ubx::einstellungen(b));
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
  Serial1.write(b, ubx::schlafen(b));
  Serial1.flush();
}

}  // namespace gps
