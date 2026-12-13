// Pfeilnavi – Töne am Abzweig (CYD: Lautsprecher an „SPEAK“, GPIO 26 über den Verstärker auf der
// Platine; XIAO: wahlweise Piezo-Summer an PIN_TON). Läuft nebenher, blockiert die Schleife nicht.
#pragma once
#include "navi.h"

namespace ton {
void beginnen();
void spielen(pn::Signal s);  // Ankündigung: 1× kurz · jetzt: 3× hoch · abseits: tief, lang · Ziel: Dreiklang
void weiter();               // in jeder Schleife aufrufen
bool an();                   // Ton ein/aus (bleibt gespeichert)
void umschalten();
void aus();                  // vor dem Tiefschlaf
}
