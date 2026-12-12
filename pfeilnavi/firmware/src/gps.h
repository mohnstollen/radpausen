// Pfeilnavi – GPS (u-blox M10 über UART, NMEA mit TinyGPSPlus)
#pragma once
#include "navi.h"

namespace gps {
void beginnen();             // Baudrate suchen, Einstellungen senden
bool lesen(pn::Fix& f);      // true, wenn ein neuer Fix da ist (1× je Sekunde)
uint32_t letzterFix();       // millis() des letzten gültigen Fixes, 0 = noch keiner
void schlafen();             // Backup-Modus, Bahndaten bleiben → schneller Start
}
