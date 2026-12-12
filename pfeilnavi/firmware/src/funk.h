// Pfeilnavi – Bluetooth LE: Route empfangen, Status melden (protokoll.md)
#pragma once
#include <stddef.h>
#include <stdint.h>

namespace funk {

struct Status {
  uint8_t akku = 0;         // %
  uint8_t fix = 0;          // 1 = GPS hat Fix
  uint8_t anzeige = 0;      // pn::Anzeige
  uint32_t route = 0;       // CRC der Route auf dem Gerät, 0 = keine
  uint32_t fortschritt = 0; // m
};

void beginnen(const char* name);
uint8_t* puffer();             // Puffer für eine ganze Routendatei (pn::max_bytes()), nullptr = kein RAM
float empfang();               // Anteil 0…1 während eines Empfangs, sonst < 0
bool fertig(size_t& n);        // true (einmal), wenn eine vollständige, geprüfte Route im Puffer liegt
void gespeichert(bool ok);     // Antwort an den Sender, nachdem fertig() true war
void status(const Status& s);  // aktualisieren, bei Verbindung melden
bool verbunden();

}  // namespace funk
