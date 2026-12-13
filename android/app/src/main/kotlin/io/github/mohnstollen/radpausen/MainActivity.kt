package io.github.mohnstollen.radpausen

import android.Manifest
import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.provider.OpenableColumns
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.webkit.GeolocationPermissions
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.LinearLayout
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.core.content.IntentCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.WebViewAssetLoader
import io.github.mohnstollen.radpausen.kern.KartenSammlung
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.util.concurrent.atomic.AtomicReference

/**
 * Die App ist die Web-App aus dem Repository (index.html, in die APK kopiert) in einer WebView.
 * Dazu kommen, was eine Web-App nicht kann: Offline-Karten (Kacheln unter /karte/ aus den
 * PMTiles-Dateien), GPX aus anderen Apps öffnen, Export speichern, Bildschirm anlassen.
 */
class MainActivity : ComponentActivity() {
    private lateinit var web: WebView
    private lateinit var karten: Karten
    private lateinit var routing: Routing
    private lateinit var bsc: Bsc300Sender
    private lateinit var update: Aktualisierung
    private var bscWartend: Bsc300Sender.Auftrag? = null
    private var geladen = false
    private val wartendeGpx = AtomicReference<String?>(null)
    private var dateiRueckruf: ValueCallback<Array<Uri>>? = null
    private var standortAnfrage: Pair<String, GeolocationPermissions.Callback>? = null
    private var speichernInhalt: String? = null

    private val dateiWahl = registerForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        dateiRueckruf?.onReceiveValue(uri?.let { arrayOf(it) })
        dateiRueckruf = null
    }
    private val standortRecht = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { r ->
        standortAnfrage?.let { (herkunft, rueckruf) -> rueckruf.invoke(herkunft, r.values.any { it }, false) }
        standortAnfrage = null
    }
    private val bluetoothRecht = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
        val a = bscWartend ?: return@registerForActivityResult
        bscWartend = null
        if (bsc.fehlendeRechte().isEmpty()) {
            bsc.senden(a)
        } else {
            bscMelden(
                JSONObject().put("phase", "fehler")
                    .put("text", "Ohne die Berechtigung „Geräte in der Nähe“ kann Radpausen den BSC300 nicht finden. Du kannst sie in den Android-Einstellungen der App erteilen.")
                    .toString(),
            )
        }
    }
    private val speichernDialog = registerForActivityResult(ActivityResultContracts.CreateDocument("application/gpx+xml")) { uri ->
        val text = speichernInhalt
        speichernInhalt = null
        if (uri == null || text == null) return@registerForActivityResult
        val ok = runCatching { contentResolver.openOutputStream(uri)!!.use { it.write(text.toByteArray()) } }.isSuccess
        hinweis(if (ok) "Gespeichert" else "Speichern fehlgeschlagen")
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge(statusBarStyle = SystemBarStyle.dark(Color.TRANSPARENT))
        super.onCreate(savedInstanceState)
        karten = Karten.von(this)
        routing = Routing(this)
        bsc = Bsc300Sender(this)
        update = Aktualisierung(applicationContext)
        if (BuildConfig.DEBUG) WebView.setWebContentsDebuggingEnabled(true)

        // Statusleiste in der Farbe der Kopfzeile, unten in der Farbe der Leiste „Karte | Liste“
        val oben = View(this).apply { setBackgroundColor(getColor(R.color.gruen)) }
        val unten = View(this).apply { setBackgroundColor(getColor(R.color.leiste)) }
        web = WebView(this)
        val wurzel = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            addView(oben, LinearLayout.LayoutParams(MATCH_PARENT, 0))
            addView(web, LinearLayout.LayoutParams(MATCH_PARENT, 0, 1f))
            addView(unten, LinearLayout.LayoutParams(MATCH_PARENT, 0))
        }
        setContentView(wurzel)
        ViewCompat.setOnApplyWindowInsetsListener(wurzel) { v, insets ->
            val leisten = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            val tastatur = insets.getInsets(WindowInsetsCompat.Type.ime())
            oben.layoutParams.height = leisten.top
            unten.layoutParams.height = maxOf(leisten.bottom, tastatur.bottom)
            v.setPadding(leisten.left, 0, leisten.right, 0)
            oben.requestLayout()
            unten.requestLayout()
            WindowInsetsCompat.CONSUMED
        }

        with(web.settings) {
            javaScriptEnabled = true
            domStorageEnabled = true
            setGeolocationEnabled(true)
            allowFileAccess = false
            allowContentAccess = false
            // Die Kachelserver von OpenStreetMap verlangen eine erkennbare App
            userAgentString = "$userAgentString Radpausen-Android/${BuildConfig.VERSION_NAME}"
        }
        val lader = WebViewAssetLoader.Builder()
            .addPathHandler("/karte/", KachelHandler(karten.sammlung))
            .addPathHandler("/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        web.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                lader.shouldInterceptRequest(request.url)

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val u = request.url
                if (u.host == HOST) {
                    // Web Bluetooth gibt es nur im Browser: BSC300-Seite dort öffnen
                    if (u.path?.endsWith("/bsc300.html") == true) { extern(BuildConfig.WEB + "bsc300.html"); return true }
                    return false
                }
                extern(u.toString())
                return true
            }

            override fun onPageFinished(view: WebView, url: String) {
                geladen = true
            }
        }
        web.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(view: WebView, rueckruf: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
                dateiRueckruf?.onReceiveValue(null)
                dateiRueckruf = rueckruf
                return try {
                    dateiWahl.launch("*/*") // GPX hat keinen verlässlichen MIME-Typ
                    true
                } catch (e: ActivityNotFoundException) {
                    dateiRueckruf = null
                    false
                }
            }

            override fun onGeolocationPermissionsShowPrompt(herkunft: String, rueckruf: GeolocationPermissions.Callback) {
                val recht = listOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)
                    .any { ContextCompat.checkSelfPermission(this@MainActivity, it) == PackageManager.PERMISSION_GRANTED }
                if (recht) {
                    rueckruf.invoke(herkunft, true, false)
                } else {
                    standortAnfrage = herkunft to rueckruf
                    standortRecht.launch(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION))
                }
            }
        }
        web.addJavascriptInterface(Bruecke(this, karten, routing, bsc, update), "RadpausenAndroid")
        bsc.meldung = { j -> bscMelden(j) }
        update.meldung = { j -> runOnUiThread { if (geladen) web.evaluateJavascript("window.rpUpdate&&rpUpdate($j)", null) } }
        karten.aenderung = {
            runOnUiThread { if (geladen) web.evaluateJavascript("window.rpKartenGeaendert&&rpKartenGeaendert()", null) }
        }
        routing.fertig = { id ->
            if (geladen) web.evaluateJavascript("window.rpRouteFertig&&rpRouteFertig(${JSONObject.quote(id)})", null)
        }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                // Erst offene Dialoge und Popups der Web-App schließen, dann die App verlassen
                web.evaluateJavascript("window.rpZurueck?rpZurueck():false") { r ->
                    if (r != "true") {
                        isEnabled = false
                        onBackPressedDispatcher.onBackPressed()
                        isEnabled = true
                    }
                }
            }
        })

        if (savedInstanceState == null) aufnehmen(intent)
        web.loadUrl("https://$HOST/index.html")
        karten.abschliessen()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        if (aufnehmen(intent) && geladen) web.evaluateJavascript("window.rpGpxDa&&rpGpxDa()", null)
    }

    override fun onResume() {
        super.onResume()
        // z. B. nach dem Installieren von BRouter oder dem Laden von Routingdaten dort
        if (geladen) web.evaluateJavascript("window.rpWiederDa&&rpWiederDa()", null)
    }

    override fun onDestroy() {
        karten.aenderung = null
        routing.fertig = null
        routing.trennen()
        bsc.meldung = null
        update.meldung = null
        if (bsc.laeuft) bsc.abbrechen()
        web.destroy()
        super.onDestroy()
    }

    /** GPX aus „Öffnen mit“ oder „Teilen“ merken; die Web-App holt sie mit RadpausenAndroid.gpx() ab. */
    private fun aufnehmen(intent: Intent?): Boolean {
        val uri = when (intent?.action) {
            Intent.ACTION_VIEW -> intent.data
            Intent.ACTION_SEND -> IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri::class.java)
            else -> null
        } ?: return false
        return try {
            val bytes = contentResolver.openInputStream(uri)?.use { s ->
                val b = s.readBytes()
                if (b.size > MAX_GPX) throw IllegalArgumentException("zu groß")
                b
            } ?: return false
            wartendeGpx.set(JSONObject().put("name", dateiname(uri) ?: "Tour.gpx").put("text", String(bytes, Charsets.UTF_8)).toString())
            true
        } catch (e: Exception) {
            hinweis("Die Datei konnte nicht gelesen werden.")
            false
        }
    }

    fun gpxAbholen(): String? = wartendeGpx.getAndSet(null)

    private fun dateiname(uri: Uri): String? = runCatching {
        contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
            if (c.moveToFirst()) c.getString(0) else null
        }
    }.getOrNull() ?: uri.lastPathSegment

    fun speichern(name: String, text: String) {
        speichernInhalt = text
        try {
            speichernDialog.launch(name)
        } catch (e: ActivityNotFoundException) {
            speichernInhalt = null
            hinweis("Kein Speicherort verfügbar")
        }
    }

    fun extern(url: String) {
        val u = Uri.parse(url)
        if (u.scheme !in setOf("http", "https", "geo", "mailto")) return
        try {
            startActivity(Intent(Intent.ACTION_VIEW, u))
        } catch (e: ActivityNotFoundException) {
            if (u.scheme == "geo") extern("https://www.openstreetmap.org/?mlat=${u.schemeSpecificPart.substringBefore(',')}&mlon=${u.schemeSpecificPart.substringAfter(',').substringBefore('?')}")
            else hinweis("Keine App zum Öffnen gefunden")
        }
    }

    /** BRouter starten (dort lädt man die Routingdaten), sonst im App-Store bzw. bei F-Droid anzeigen. */
    /** BSC300: erst die Bluetooth-Rechte, dann senden (Bsc300Sender) */
    fun bsc300Senden(a: Bsc300Sender.Auftrag) {
        val fehlt = bsc.fehlendeRechte()
        if (fehlt.isEmpty()) {
            bsc.senden(a)
        } else {
            bscWartend = a
            bluetoothRecht.launch(fehlt.toTypedArray())
        }
    }

    private fun bscMelden(json: String) {
        if (geladen) web.evaluateJavascript("window.rpBsc300&&rpBsc300($json)", null)
    }

    fun brouterOeffnen() {
        packageManager.getLaunchIntentForPackage(Routing.PAKET)?.let { i ->
            try { startActivity(i); return } catch (e: ActivityNotFoundException) { /* weiter unten */ }
        }
        for (u in listOf("market://details?id=${Routing.PAKET}", "https://f-droid.org/packages/${Routing.PAKET}/")) {
            try { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(u))); return } catch (e: ActivityNotFoundException) { /* nächste */ }
        }
        hinweis("Kein App-Store gefunden")
    }

    private fun hinweis(text: String) = Toast.makeText(this, text, Toast.LENGTH_SHORT).show()

    /** Kacheln der Offline-Karten für MapLibre: /karte/z/x/y.pbf, leere Antwort wo keine Karte ist. */
    private class KachelHandler(private val sammlung: KartenSammlung) : WebViewAssetLoader.PathHandler {
        override fun handle(pfad: String): WebResourceResponse? {
            val (z, x, y) = KartenSammlung.kachelPfad(pfad) ?: return null
            val daten = sammlung.kachel(z, x, y) ?: ByteArray(0)
            return WebResourceResponse(
                "application/x-protobuf", null, 200, "OK",
                mapOf("Access-Control-Allow-Origin" to "*", "Cache-Control" to "no-cache"),
                ByteArrayInputStream(daten),
            )
        }
    }

    companion object {
        const val HOST = WebViewAssetLoader.DEFAULT_DOMAIN
        private const val MAX_GPX = 30 shl 20
    }
}
