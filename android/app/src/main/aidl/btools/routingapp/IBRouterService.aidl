// Schnittstelle des Routing-Dienstes der App BRouter (Paket btools.routingapp), übernommen aus
// github.com/abrensch/brouter: brouter-routing-app/src/main/aidl/btools/routingapp/IBRouterService.aidl
// (MIT-Lizenz). Paket, Name und Methode müssen genau so heißen, sonst passt die Binder-Schnittstelle nicht.
package btools.routingapp;

import android.os.Bundle;

interface IBRouterService {
    // Parameter siehe app/…/Routing.kt; Antwort: GPX oder Fehlertext. Im Hintergrund aufrufen.
    String getTrackFromParams(in Bundle params);
}
