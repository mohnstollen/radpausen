// Pfeilnavi – Anzeige: ein Pfeil, sonst (fast) nichts.
// Variante „sharp“: Sharp Memory LCD 168×144 (schwarz auf hell, in der Sonne gut, ohne Licht).
// Variante „rund“: GC9A01 240×240 rund (leuchtet, nachts gut, in praller Sonne schwächer).
#pragma once
#include "navi.h"

namespace anzeige {
void beginnen();
void pfeil(const pn::Pfeil& p, int akku, bool blink);  // akku in %, < 0 = unbekannt
void meldung(const char* zeile1, const char* zeile2 = nullptr);
void fortschritt(float anteil);                       // Route wird empfangen
void akkuZeigen(int prozent);
void aus();
}
