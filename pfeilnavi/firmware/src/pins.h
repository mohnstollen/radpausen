// Pfeilnavi – Belegung am Seeed XIAO ESP32-C3 (GPIO-Nummern; in Klammern die Beschriftung)
#pragma once

#define PIN_TASTER 3     // (D1) Taster gegen GND – weckt aus dem Tiefschlaf (nur GPIO 0–5 können das)
#define PIN_AKKU 4       // (D2) Akku über Spannungsteiler 2 × 220 kΩ (A0 ist Strapping-Pin, daher nicht D0)
#define PIN_CS 5         // (D3) Anzeige CS
#define PIN_DC 6         // (D4) nur rund: GC9A01 DC
#define PIN_LICHT 7      // (D5) nur rund: Hintergrundlicht (PWM)
#define PIN_GPS_TX 21    // (D6) → RX am GPS
#define PIN_GPS_RX 20    // (D7) ← TX am GPS
#define PIN_SCK 8        // (D8) Anzeige CLK
#define PIN_MOSI 10      // (D10) Anzeige DI / SDA
