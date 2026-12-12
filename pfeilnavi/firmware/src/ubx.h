// Pfeilnavi – UBX-Nachrichten für u-blox M10 (Einstellungen, Schlafen). Reines C++, getestet in
// pfeilnavi/pruefung. Schlüssel aus der u-blox-M10-Schnittstellenbeschreibung (UBX-21035062).
#pragma once
#include <stddef.h>
#include <stdint.h>

namespace ubx {

// Baut eine UBX-Nachricht (B5 62 Klasse Id Länge Nutzdaten CK_A CK_B) nach out, gibt die Länge zurück.
size_t nachricht(uint8_t klasse, uint8_t id, const uint8_t* daten, uint16_t n, uint8_t* out);

// CFG-VALSET (RAM + BBR) mit den Einstellungen für das Pfeilnavi:
// 1 Hz, Fahrrad-Modell, nur RMC und GGA über UART1.
size_t einstellungen(uint8_t* out);

// RXM-PMREQ: Empfänger in den Backup-Modus, aufwachen bei Daten auf UART-RX.
// Danach findet er nach wenigen Sekunden wieder einen Fix (Bahndaten bleiben erhalten).
size_t schlafen(uint8_t* out);

}  // namespace ubx
