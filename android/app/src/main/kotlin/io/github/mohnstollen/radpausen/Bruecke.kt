package io.github.mohnstollen.radpausen

import android.content.Context
import android.os.BatteryManager
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.view.WindowManager
import android.webkit.JavascriptInterface
import io.github.mohnstollen.radpausen.kern.Bsc300
import io.github.mohnstollen.radpausen.kern.Routenauftrag
import org.json.JSONObject

/**
 * Schnittstelle für die Web-App: `window.RadpausenAndroid`. Alle Methoden laufen im Brücken-Thread
 * der WebView und kehren sofort zurück; was die Oberfläche betrifft, geht an den Haupt-Thread.
 * Gegenstück und Beschreibung in karten.js und index.html.
 */
class Bruecke(
    private val a: MainActivity,
    private val karten: Karten,
    private val routing: Routing,
    private val bsc: Bsc300Sender,
    private val update: Aktualisierung,
) {
    /** {"version":"1.12","nr":12,"repo":"owner/name","debug":false,"web":"https://…/radpausen/","kacheln":"/karte/{z}/{x}/{y}.pbf"} */
    @JavascriptInterface
    fun config(): String = JSONObject()
        .put("version", BuildConfig.VERSION_NAME)
        .put("nr", BuildConfig.VERSION_CODE)
        .put("repo", BuildConfig.REPO)
        .put("debug", BuildConfig.DEBUG)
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

    /** Akkustand des Handys in Prozent (Cockpit), -1 wenn unbekannt */
    @JavascriptInterface
    fun akku(): Int = runCatching {
        (a.getSystemService(Context.BATTERY_SERVICE) as BatteryManager).getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)
    }.getOrDefault(-1).takeIf { it in 0..100 } ?: -1

    /** Vibrieren nach Muster „an,aus,an,…“ in ms (Cockpit: von der Strecke abgekommen) */
    @JavascriptInterface
    fun vibrieren(muster: String) {
        val ms = muster.split(',').mapNotNull { it.trim().toLongOrNull()?.coerceIn(0, 2000) }.take(10)
        if (ms.isEmpty()) return
        val v = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            (a.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as VibratorManager).defaultVibrator
        } else {
            @Suppress("DEPRECATION")
            a.getSystemService(Context.VIBRATOR_SERVICE) as Vibrator
        }
        if (!v.hasVibrator()) return
        runCatching { v.vibrate(VibrationEffect.createWaveform(longArrayOf(0L) + ms.toLongArray(), -1)) }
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

    /** BSC300: {"bluetooth":true|false,"laeuft":true|false} */
    @JavascriptInterface
    fun bsc300(): String = JSONObject().put("bluetooth", bsc.vorhanden()).put("laeuft", bsc.laeuft).toString()

    /**
     * Strecke an den BSC300 senden: {"name","punkte":[[lat,lon,höhe|null],…],"wegpunkte":[[lat,lon,"Name"],…]}.
     * Rückgabe sofort: Fehlermeldung oder "". Fortschritt meldet window.rpBsc300({phase,text,anteil}).
     */
    @JavascriptInterface
    fun bsc300Senden(auftrag: String): String = try {
        val j = JSONObject(auftrag)
        val p = j.getJSONArray("punkte")
        require(p.length() in 2..200_000) { "Die Strecke hat zu wenige oder zu viele Punkte" }
        val punkte = List(p.length()) { i ->
            val q = p.getJSONArray(i)
            val ele = if (q.length() > 2 && !q.isNull(2)) q.getDouble(2).takeIf { it.isFinite() } else null
            Bsc300.Punkt(q.getDouble(0), q.getDouble(1), ele)
        }
        require(punkte.all { it.lat in -90.0..90.0 && it.lon in -180.0..180.0 }) { "Ungültige Koordinaten" }
        val w = j.optJSONArray("wegpunkte")
        val wegpunkte = List(minOf(w?.length() ?: 0, 200)) { i ->
            val q = w!!.getJSONArray(i)
            Bsc300.Wegpunkt(q.getDouble(0), q.getDouble(1), q.optString(2, "Wegpunkt").take(60))
        }
        val name = j.optString("name").trim().ifEmpty { "Route" }
        if (bsc.laeuft) "Es wird gerade schon gesendet" else {
            a.runOnUiThread { a.bsc300Senden(Bsc300Sender.Auftrag(name, punkte, wegpunkte)) }
            ""
        }
    } catch (e: Exception) {
        e.message ?: "Ungültiger Auftrag"
    }

    @JavascriptInterface
    fun bsc300Abbrechen() = bsc.abbrechen()

    /**
     * App-Update laden und installieren: {"url":"https://github.com/…/releases/download/app-1.N/radpausen.apk","sha256":"…","nr":N}.
     * Rückgabe sofort: Fehlermeldung oder "". Fortschritt meldet window.rpUpdate({phase,text,anteil}).
     */
    @JavascriptInterface
    fun updateLaden(auftrag: String): String = try {
        val j = JSONObject(auftrag)
        update.laden(j.getString("url"), j.optString("sha256"), j.getInt("nr"))
    } catch (e: Exception) {
        e.message ?: "Ungültiger Auftrag"
    }

    @JavascriptInterface
    fun updateAbbrechen() = update.abbrechen()
}
