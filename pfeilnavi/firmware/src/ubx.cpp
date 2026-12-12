// Pfeilnavi – UBX-Nachrichten (siehe ubx.h)
#include "ubx.h"

#include <string.h>

namespace ubx {

size_t nachricht(uint8_t klasse, uint8_t id, const uint8_t* daten, uint16_t n, uint8_t* out) {
  out[0] = 0xB5;
  out[1] = 0x62;
  out[2] = klasse;
  out[3] = id;
  out[4] = n & 0xFF;
  out[5] = n >> 8;
  if (n) memcpy(out + 6, daten, n);
  uint8_t a = 0, b = 0;  // Fletcher-Prüfsumme über Klasse … Nutzdaten
  for (size_t i = 2; i < 6u + n; i++) {
    a += out[i];
    b += a;
  }
  out[6 + n] = a;
  out[7 + n] = b;
  return 8u + n;
}

static size_t schluessel(uint8_t* p, uint32_t k, uint32_t wert, int bytes) {
  for (int i = 0; i < 4; i++) p[i] = k >> (8 * i);
  for (int i = 0; i < bytes; i++) p[4 + i] = wert >> (8 * i);
  return 4 + bytes;
}

size_t einstellungen(uint8_t* out) {
  uint8_t d[64] = {0x00, 0x03, 0x00, 0x00};  // Version 0, Ebenen RAM + BBR
  size_t n = 4;
  n += schluessel(d + n, 0x30210001, 1000, 2);  // CFG-RATE-MEAS: 1000 ms
  n += schluessel(d + n, 0x20110021, 10, 1);    // CFG-NAVSPG-DYNMODEL: 10 = Fahrrad
  n += schluessel(d + n, 0x209100c5, 0, 1);     // CFG-MSGOUT-NMEA_ID_GSV_UART1 aus
  n += schluessel(d + n, 0x209100c0, 0, 1);     // … GSA aus
  n += schluessel(d + n, 0x209100ca, 0, 1);     // … GLL aus
  n += schluessel(d + n, 0x209100b1, 0, 1);     // … VTG aus
  return nachricht(0x06, 0x8A, d, (uint16_t)n, out);
}

size_t schlafen(uint8_t* out) {
  uint8_t d[16] = {0};  // Version 0, 3 reserviert
  // Dauer 0 = bis zum Wecken; Flags: backup (Bit 1) + force (Bit 2); Wecken: uartrx (Bit 3)
  d[8] = 0x06;
  d[12] = 0x08;
  return nachricht(0x02, 0x41, d, sizeof d, out);
}

}  // namespace ubx
