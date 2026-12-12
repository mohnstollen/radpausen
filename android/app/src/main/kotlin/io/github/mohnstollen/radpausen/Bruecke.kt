package io.github.mohnstollen.radpausen

import android.view.WindowManager
import android.webkit.JavascriptInterface
import io.github.mohnstollen.radpausen.kern.Routenauftrag
import org.json.JSONObject

/**
 * Schnittstelle für die Web-App: `window.RadpausenAndroid`. Alle Methoden laufen im Brücken-Thread
 * der WebView und kehren sofort zurück; was die Oberfläche betrifft, geht an den Haupt-Thread.
 * Gegenstück und Beschreibung in karten.js und index.html.
 */
class Bruecke(private val a: MainActivity, private val karten: Karten, private val routing: Routing) {
    /** {"version":"1.12","web":"https://…/radpausen/","kacheln":"/karte/{z}/{x}/{y}.pbf"} */
    @JavascriptInterface
    fun config(): String = JSONObject()
        .put("version", BuildConfig.VERSION_NAME)
        .put("web", BuildConfig.WEB)
        .put("kacheln", "/karte/{z}/{x}/{y}.pbf")
        .toString()

    /** Installierte Karten, laufende Downloads, Fehler, freier Speicher (siehe Karten.zustand) */
    @JavascriptInterface
    fun karten(): String = karten.zustand()

    /** Region aus karten.json herunterladen. Rückgabe: Fehlermeldung oder "" */
    @JavascriptInterface
    fun laden(region: String, nurWlan: Boolean): String = karten.laden(region, nurWlan)

    @JavascriptInterface
    fun abbrechen(id: String) = karten.abbrechen(id)

    @JavascriptInterface
    fun loeschen(id: String) = karten.loeschen(id)

    /** Mit der App geöffnete oder geteilte GPX-Datei als {"name","text"} oder "" */
    @JavascriptInterface
    fun gpx(): String = a.gpxAbholen() ?: ""

    /** Datei speichern (Export): öffnet den Speichern-Dialog des Systems */
    @JavascriptInterface
    fun speichern(name: String, text: String) = a.runOnUiThread { a.speichern(name, text) }

    /** Bildschirm anlassen (Unterwegs-Modus) */
    @JavascriptInterface
    fun wachHalten(an: Boolean) = a.runOnUiThread {
        if (an) a.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        else a.window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    }

    /** Adresse im Browser bzw. in der passenden App öffnen (Navigation, OSM, BSC300-Seite) */
    @JavascriptInterface
    fun extern(url: String) = a.runOnUiThread { a.extern(url) }

    /** Routenplanung: {"installiert":true|false} – ist die App BRouter da? */
    @JavascriptInterface
    fun routing(): String = JSONObject().put("installiert", routing.installiert()).toString()

    /**
     * Route berechnen lassen: {"id","punkte":[[lat,lon],…],"profil":"trekking","optionen":{"name":zahl}},
     * mit eigener Profildatei zusätzlich "profilText" (dann ist "profil" egal, z. B. "remote").
     * Rückgabe sofort: Fehlermeldung oder "". Das Ergebnis meldet window.rpRouteFertig(id).
     */
    @JavascriptInterface
    fun route(auftrag: String): String = try {
        val j = JSONObject(auftrag)
        val p = j.getJSONArray("punkte")
        val punkte = List(p.length()) { i -> p.getJSONArray(i).let { it.getDouble(0) to it.getDouble(1) } }
        val o = j.optJSONObject("optionen")
        val optionen = o?.keys()?.asSequence()?.associateWith { o.getDouble(it) }.orEmpty()
        val text = if (j.has("profilText")) j.getString("profilText") else null
        routing.berechnen(Routenauftrag.pruefen(j.getString("id"), punkte, j.getString("profil"), optionen, text))
        ""
    } catch (e: Exception) {
        e.message ?: "Ungültiger Auftrag"
    }

    /** Ergebnis abholen: {"id","gpx"} oder {"id","fehler","art"}; "" wenn keins da ist */
    @JavascriptInterface
    fun routeErgebnis(id: String): String = routing.ergebnis(id)

    /** BRouter öffnen (Routingdaten laden) bzw. zum Installieren in den App-Store */
    @JavascriptInterface
    fun brouterOeffnen() = a.runOnUiThread { a.brouterOeffnen() }
}
