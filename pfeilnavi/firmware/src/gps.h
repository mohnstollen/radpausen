// Pfeilnavi – GPS über UART, NMEA mit TinyGPSPlus. Geeignet: u-blox M10 (am besten), u-blox 8
// (BN-220/BN-180), NEO-6M, ATGM336H, Quectel L76/L86 – Unterschiede in pfeilnavi/README.md.
#pragma once
#include "navi.h"

namespace gps {
void beginnen();             // Baudrate suchen, Einstellungen senden
bool lesen(pn::Fix& f);      // true, wenn ein neuer Fix da ist (1× je Sekunde)
uint32_t letzterFix();       // millis() des letzten gültigen Fixes, 0 = noch keiner
void schlafen();             // Backup-Modus, Bahndaten bleiben → schneller Start
}
