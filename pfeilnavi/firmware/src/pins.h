// Pfeilnavi – Belegung (GPIO-Nummern). PIN_… = -1: nicht vorhanden.
#pragma once

#if defined(BOARD_CYD)
// „Cheap Yellow Display“ ESP32-2432S028R: Anzeige, Touch, LED fest verdrahtet (witnessmenow/
// ESP32-Cheap-Yellow-Display, PINS.md). Das GPS kommt mit einem 4-poligen Kabel an CN1
// (GND, IO22, IO27, 3,3 V) – sonst ist nichts zu löten.
#define PIN_TASTER 0      // BOOT-Taste – weckt aus dem Tiefschlaf (ext0)
#define PIN_TOUCH_IRQ 36  // XPT2046 PENIRQ: LOW bei Berührung – der Touch wirkt wie der Taster
#define PIN_TOUCH_CLK 25
#define PIN_TOUCH_MOSI 32
#define PIN_TOUCH_MISO 39
#define PIN_TOUCH_CS 33
#ifndef PIN_AKKU
#define PIN_AKKU -1       // 35 (Stecker P3), wenn ein Spannungsteiler zum LiPo verdrahtet ist; -1 = Powerbank
#endif
#define PIN_CS 15         // Anzeige (HSPI)
#define PIN_DC 2
#define PIN_SCK 14
#define PIN_MOSI 13
#define PIN_MISO 12
#define PIN_LICHT 21      // Hintergrundlicht (PWM)
#define PIN_LDR 34        // Lichtsensor vorn
#define PIN_GPS_TX 22     // CN1 → RX am GPS
#define PIN_GPS_RX 27     // CN1 ← TX am GPS
#define PIN_LED_ROT 4     // RGB-LED, LOW = an
#define PIN_LED_GRUEN 16
#define PIN_LED_BLAU 17
#ifndef PIN_TON
#define PIN_TON 26        // Stecker „SPEAK“ (2-polig, 1,25 mm): Lautsprecher 8 Ω über den Verstärker der Platine
#endif

#else
// Seeed XIAO ESP32-C3 (in Klammern die Beschriftung)
#define PIN_TASTER 3      // (D1) Taster gegen GND – weckt aus dem Tiefschlaf (nur GPIO 0–5 können das)
#define PIN_TOUCH_IRQ -1
#ifndef PIN_AKKU
#define PIN_AKKU 4        // (D2) Akku über Spannungsteiler 2 × 220 kΩ (A0 ist Strapping-Pin, daher nicht D0)
#endif
#define PIN_CS 5          // (D3) Anzeige CS
#define PIN_DC 6          // (D4) nur rund: GC9A01 DC
#define PIN_LICHT 7       // (D5) nur rund: Hintergrundlicht (PWM)
#define PIN_GPS_TX 21     // (D6) → RX am GPS
#define PIN_GPS_RX 20     // (D7) ← TX am GPS
#define PIN_SCK 8         // (D8) Anzeige CLK
#define PIN_MOSI 10       // (D10) Anzeige DI / SDA
#define PIN_LED_ROT -1
#ifndef PIN_TON
#define PIN_TON -1        // frei wäre nur D0 (GPIO 2, Strapping-Pin): Piezo-Summer mit -DPIN_TON=2
#endif
#endif
