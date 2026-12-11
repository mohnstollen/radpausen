package io.github.mohnstollen.radpausen

import android.app.DownloadManager
import android.content.Context
import android.database.Cursor
import android.net.Uri
import io.github.mohnstollen.radpausen.kern.KartenSammlung
import io.github.mohnstollen.radpausen.kern.PmTiles
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors

/**
 * Offline-Karten: herunterladen (über den DownloadManager des Systems, läuft auch weiter, wenn die
 * App geschlossen wird), prüfen, ablegen, löschen. Je Region liegen im Ordner
 *   <id>.pmtiles   die Karte
 *   <id>.json      Angaben aus dem Kartenverzeichnis (Name, Stand, Umriss) für die Web-App
 *   <id>.part      während des Downloads
 * Der Ordner ist der App-eigene externe Speicher: keine Berechtigung nötig, wird bei der
 * Deinstallation gelöscht.
 */
class Karten private constructor(private val ctx: Context) {
    val ordner: File? = ctx.getExternalFilesDir(ORDNER)
    val sammlung = KartenSammlung(ordner ?: File(ctx.filesDir, ORDNER))
    private val dm = ctx.getSystemService(DownloadManager::class.java)!!
    private val prefs = ctx.getSharedPreferences("karten", Context.MODE_PRIVATE)
    private val pruefer = Executors.newSingleThreadExecutor()
    private val inPruefung: MutableSet<String> = ConcurrentHashMap.newKeySet()

    /** Wird nach jeder Änderung an den installierten Karten aufgerufen (aus einem Hintergrund-Thread). */
    @Volatile var aenderung: (() -> Unit)? = null

    init {
        sammlung.neuLaden()
    }

    /** Download einer Region starten. Rückgabe: Fehlermeldung oder "". */
    fun laden(regionJson: String, nurWlan: Boolean): String {
        val r = try { JSONObject(regionJson) } catch (e: Exception) { return "Ungültige Region" }
        val id = r.optString("id")
        val url = r.optString("url")
        if (!KartenSammlung.gueltigeId(id)) return "Ungültige Region"
        if (!url.startsWith("https://")) return "Ungültige Adresse"
        val ordner = ordner ?: return "Kein Speicher für Karten verfügbar"
        if (prefs.contains(LADEN + id)) return ""
        val bytes = r.optLong("bytes")
        val frei = ordner.usableSpace
        if (bytes > 0 && frei < bytes + RESERVE) {
            return "Nicht genug Speicherplatz: ${mb(bytes)} nötig, ${mb(frei)} frei"
        }
        File(ordner, "$id.part").delete()
        val anfrage = DownloadManager.Request(Uri.parse(url))
            .setTitle("Radpausen: ${r.optString("name", id)}")
            .setDescription("Offline-Karte")
            .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE)
            .setDestinationInExternalFilesDir(ctx, ORDNER, "$id.part")
            .setAllowedOverMetered(!nurWlan)
            .setAllowedOverRoaming(false)
        val dmId = try { dm.enqueue(anfrage) } catch (e: Exception) { return "Download nicht möglich: ${e.message}" }
        prefs.edit()
            .putString(LADEN + id, JSONObject().put("dm", dmId).put("region", r).toString())
            .remove(FEHLER + id)
            .apply()
        return ""
    }

    fun abbrechen(id: String) {
        val e = eintrag(id) ?: return
        runCatching { dm.remove(e.getLong("dm")) }
        prefs.edit().remove(LADEN + id).apply()
        ordner?.let { File(it, "$id.part").delete() }
        aenderung?.invoke()
    }

    fun loeschen(id: String) {
        if (!KartenSammlung.gueltigeId(id)) return
        if (prefs.contains(LADEN + id)) abbrechen(id)
        sammlung.schliessen(id)
        ordner?.let {
            File(it, "$id${KartenSammlung.ENDUNG}").delete()
            File(it, "$id.json").delete()
        }
        prefs.edit().remove(FEHLER + id).apply()
        sammlung.neuLaden()
        aenderung?.invoke()
    }

    /**
     * Stand für die Web-App:
     * {"installiert":[{id,name,pfad,v,bytes,bbox,poly,…}], "laden":[{id,name,v,bytes,gesamt,status,grund}],
     *  "fehler":[{id,text}], "frei":Bytes}
     */
    fun zustand(): String {
        val installiert = JSONArray()
        ordner?.listFiles { f -> f.name.endsWith(".json") }?.sortedBy { it.name }?.forEach { f ->
            val karte = File(f.parentFile, f.name.removeSuffix(".json") + KartenSammlung.ENDUNG)
            if (!karte.isFile) return@forEach
            runCatching { installiert.put(JSONObject(f.readText()).put("bytes", karte.length())) }
        }
        val laden = JSONArray()
        val offen = offeneDownloads()
        if (offen.isNotEmpty()) {
            val stand = HashMap<Long, Triple<Int, Long, Long>>() // Status, geladen, gesamt
            val grund = HashMap<Long, Int>()
            runCatching {
                dm.query(DownloadManager.Query().setFilterById(*offen.values.map { it.getLong("dm") }.toLongArray()))?.use { c ->
                    while (c.moveToNext()) {
                        val id = c.long(DownloadManager.COLUMN_ID)
                        stand[id] = Triple(c.int(DownloadManager.COLUMN_STATUS), c.long(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR), c.long(DownloadManager.COLUMN_TOTAL_SIZE_BYTES))
                        grund[id] = c.int(DownloadManager.COLUMN_REASON)
                    }
                }
            }
            for ((id, e) in offen) {
                val r = e.getJSONObject("region")
                val dmId = e.getLong("dm")
                val s = stand[dmId]
                if (s == null) { // im System abgebrochen (z. B. über die Benachrichtigung)
                    prefs.edit().remove(LADEN + id).apply()
                    continue
                }
                val (status, geladen, gesamt) = s
                val text = when (status) {
                    DownloadManager.STATUS_PENDING -> "wartet"
                    DownloadManager.STATUS_RUNNING -> "lädt"
                    DownloadManager.STATUS_PAUSED -> when (grund[dmId]) {
                        DownloadManager.PAUSED_QUEUED_FOR_WIFI -> "wartet auf WLAN"
                        DownloadManager.PAUSED_WAITING_FOR_NETWORK -> "wartet auf Netz"
                        DownloadManager.PAUSED_WAITING_TO_RETRY -> "neuer Versuch gleich"
                        else -> "angehalten"
                    }
                    DownloadManager.STATUS_SUCCESSFUL -> { pruefen(id); "wird geprüft" }
                    else -> { fehlgeschlagen(id, dmId, fehlerText(grund[dmId] ?: 0)); continue }
                }
                laden.put(JSONObject().put("id", id).put("name", r.optString("name")).put("v", r.optString("v"))
                    .put("bytes", geladen.coerceAtLeast(0)).put("gesamt", if (gesamt > 0) gesamt else r.optLong("bytes"))
                    .put("status", text))
            }
        }
        val fehler = JSONArray()
        for (k in prefs.all.keys) if (k.startsWith(FEHLER)) {
            fehler.put(JSONObject().put("id", k.removePrefix(FEHLER)).put("text", prefs.getString(k, "")))
        }
        return JSONObject().put("installiert", installiert).put("laden", laden).put("fehler", fehler)
            .put("frei", ordner?.usableSpace ?: 0L).toString()
    }

    /** Fertige Downloads übernehmen – auch wenn die App gerade nicht läuft (siehe DownloadFertig). */
    fun abschliessen(fertig: (() -> Unit)? = null) {
        zustand()
        pruefer.execute { fertig?.invoke() }
    }

    private fun pruefen(id: String) {
        if (!inPruefung.add(id)) return
        pruefer.execute {
            val e = eintrag(id)
            try {
                if (e != null) uebernehmen(id, e)
            } catch (ex: Exception) {
                if (e != null) fehlgeschlagen(id, e.getLong("dm"), ex.message ?: "Karte ist beschädigt")
            } finally {
                inPruefung.remove(id)
                aenderung?.invoke()
            }
        }
    }

    private fun uebernehmen(id: String, e: JSONObject) {
        val ordner = ordner ?: throw IOException("Kein Speicher für Karten verfügbar")
        val r = e.getJSONObject("region")
        val dmId = e.getLong("dm")
        val teil = lokaleDatei(dmId) ?: File(ordner, "$id.part")
        val bytes = r.optLong("bytes")
        if (bytes > 0 && teil.length() != bytes) throw IOException("Karte unvollständig heruntergeladen")
        val sha = r.optString("sha256")
        if (sha.isNotEmpty() && !KartenSammlung.sha256(teil).equals(sha, ignoreCase = true)) {
            throw IOException("Prüfsumme der Karte stimmt nicht")
        }
        PmTiles(teil).close() // lässt sich die Datei lesen?
        sammlung.schliessen(id)
        val ziel = File(ordner, "$id${KartenSammlung.ENDUNG}")
        ziel.delete()
        if (!teil.renameTo(ziel)) throw IOException("Karte konnte nicht abgelegt werden")
        val meta = JSONObject(r.toString()).apply {
            remove("url"); remove("sha256")
            put("geladen", System.currentTimeMillis())
        }
        File(ordner, "$id.json").writeText(meta.toString())
        sammlung.neuLaden()
        prefs.edit().remove(LADEN + id).remove(FEHLER + id).apply()
        runCatching { dm.remove(dmId) } // Datei ist schon verschoben; entfernt nur den Eintrag
    }

    private fun fehlgeschlagen(id: String, dmId: Long, text: String) {
        runCatching { dm.remove(dmId) }
        ordner?.let { File(it, "$id.part").delete() }
        prefs.edit().remove(LADEN + id).putString(FEHLER + id, text).apply()
    }

    private fun lokaleDatei(dmId: Long): File? = runCatching {
        dm.query(DownloadManager.Query().setFilterById(dmId))?.use { c ->
            if (!c.moveToFirst()) return@use null
            val uri = c.getString(c.getColumnIndexOrThrow(DownloadManager.COLUMN_LOCAL_URI)) ?: return@use null
            Uri.parse(uri).path?.let(::File)?.takeIf { it.isFile }
        }
    }.getOrNull()

    private fun eintrag(id: String): JSONObject? = prefs.getString(LADEN + id, null)?.let { runCatching { JSONObject(it) }.getOrNull() }

    private fun offeneDownloads(): Map<String, JSONObject> =
        prefs.all.keys.filter { it.startsWith(LADEN) }.mapNotNull { k ->
            val id = k.removePrefix(LADEN)
            eintrag(id)?.let { id to it }
        }.toMap()

    private fun Cursor.long(spalte: String) = getLong(getColumnIndexOrThrow(spalte))
    private fun Cursor.int(spalte: String) = getInt(getColumnIndexOrThrow(spalte))

    companion object {
        private const val ORDNER = "karten"
        private const val LADEN = "laden."
        private const val FEHLER = "fehler."
        private const val RESERVE = 50L shl 20

        private fun mb(b: Long) = "${(b + (1 shl 19)) shr 20} MB"

        private fun fehlerText(code: Int) = when (code) {
            404, 410 -> "Karte nicht mehr auf dem Server – Verzeichnis neu laden und erneut versuchen"
            DownloadManager.ERROR_INSUFFICIENT_SPACE -> "Nicht genug Speicherplatz"
            DownloadManager.ERROR_DEVICE_NOT_FOUND -> "Kein Speicher für Karten verfügbar"
            DownloadManager.ERROR_HTTP_DATA_ERROR, DownloadManager.ERROR_TOO_MANY_REDIRECTS,
            DownloadManager.ERROR_UNHANDLED_HTTP_CODE, DownloadManager.ERROR_CANNOT_RESUME -> "Verbindungsfehler beim Download"
            else -> "Download fehlgeschlagen (Fehler $code)"
        }

        @Volatile private var instanz: Karten? = null

        fun von(ctx: Context): Karten =
            instanz ?: synchronized(this) { instanz ?: Karten(ctx.applicationContext).also { instanz = it } }
    }
}
