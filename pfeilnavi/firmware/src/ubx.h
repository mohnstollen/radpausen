// Pfeilnavi – Befehle an das GPS. Reines C++, getestet in pfeilnavi/pruefung.
// u-blox M10: CFG-VALSET (Schlüssel aus UBX-21035062). u-blox 6/7/8 (NEO-6M, BN-220 …): alte
// CFG-Nachrichten. Andere Chips: NMEA-Sätze – CASIC (ATGM336H, $PCAS) und MediaTek (Quectel
// L76/L86, $PMTK). Gesendet wird alles; jeder Chip übergeht, was er nicht kennt.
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

// Für u-blox 6/7/8 (kennen kein VALSET): CFG-MSG GSV/GSA/GLL/VTG aus, CFG-NAV5 Modell „Auto“
// (ein Fahrrad-Modell gibt es erst ab M9/M10). Vor `einstellungen` senden, damit beim M10 das
// Fahrrad-Modell gilt. Gibt die Länge zurück (mehrere Nachrichten hintereinander, ≤ 96 Byte).
size_t alteEinstellungen(uint8_t* out);

// CFG-RST: GNSS anhalten (beim Ausschalten, auch für Chips ohne Backup über UART wie den NEO-6M)
// bzw. wieder starten (beim Einschalten).
size_t gnss(bool an, uint8_t* out);

// NMEA-Satz mit Prüfsumme: "PMTK220,1000" → "$PMTK220,1000*1F\r\n". Gibt die Länge zurück.
size_t satz(const char* inhalt, char* out);

// Einstellungen und Schlafen für Nicht-u-blox-Chips, als Sätze nacheinander (nullptr am Ende)
extern const char* const NMEA_EINSTELLUNGEN[];
extern const char* const NMEA_SCHLAFEN[];

}  // namespace ubx
