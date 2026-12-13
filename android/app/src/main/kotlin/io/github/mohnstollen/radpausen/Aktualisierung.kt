package io.github.mohnstollen.radpausen

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.content.FileProvider
import io.github.mohnstollen.radpausen.kern.KartenSammlung
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import kotlin.concurrent.thread

/**
 * App-Update: die neue radpausen.apk aus einem Release dieses Repositorys laden, prüfen und dem
 * Paketinstaller von Android übergeben. Welche Version es gibt, fragt update.js bei GitHub nach;
 * hier nur Download und Installation. Fortschritt über [meldung] als {phase,text,anteil}.
 *
 * Android fragt beim ersten Mal selbst, ob Radpausen Apps installieren darf, und installiert nur,
 * wenn die neue APK mit demselben Schlüssel signiert ist.
 */
class Aktualisierung(private val ctx: Context) {
    /** Fortschritt als JSON, aus einem Hintergrund-Thread */
    var meldung: ((String) -> Unit)? = null

    @Volatile var laeuft = false
        private set
    @Volatile private var abbruch = false

    /** Nur Releases dieses Repositorys, z. B. https://github.com/mohnstollen/radpausen/releases/download/app-1.42/radpausen.apk */
    private val erlaubt = Regex("^https://github\\.com/${Regex.escape(BuildConfig.REPO)}/releases/download/app-1\\.\\d+/radpausen\\.apk$")

    /** Rückgabe: Fehlermeldung oder "" (dann läuft der Download) */
    fun laden(url: String, sha256: String, nr: Int): String {
        if (!erlaubt.matches(url)) return "Ungültige Adresse"
        if (nr <= BuildConfig.VERSION_CODE) return "Diese Version ist schon installiert"
        if (sha256.isNotEmpty() && !Regex("^[0-9a-fA-F]{64}$").matches(sha256)) return "Ungültige Prüfsumme"
        if (laeuft) return "Das Update wird schon geladen"
        laeuft = true
        abbruch = false
        thread(name = "update") {
            try {
                val apk = herunterladen(url)
                if (sha256.isNotEmpty() && !KartenSammlung.sha256(apk).equals(sha256, ignoreCase = true)) {
                    apk.delete()
                    throw IOException("Die Datei ist beschädigt (Prüfsumme stimmt nicht). Bitte noch einmal versuchen.")
                }
                pruefen(apk, nr)
                melden("installieren", "Installieren …", 1.0)
                installieren(apk)
            } catch (e: Abgebrochen) {
                melden("fehler", "Abgebrochen", null)
            } catch (e: Exception) {
                melden("fehler", e.message ?: "Das Update konnte nicht geladen werden", null)
            } finally {
                laeuft = false
            }
        }
        return ""
    }

    fun abbrechen() { abbruch = true }

    private fun herunterladen(url: String): File {
        val ordner = File(ctx.cacheDir, ORDNER).apply { deleteRecursively(); mkdirs() }
        val ziel = File(ordner, "radpausen.apk")
        melden("laden", "Verbinde …", 0.0)
        // GitHub leitet auf seinen Speicher um; HttpURLConnection folgt Umleitungen innerhalb von https
        val c = URL(url).openConnection() as HttpURLConnection
        c.connectTimeout = 20_000
        c.readTimeout = 30_000
        c.setRequestProperty("User-Agent", "Radpausen-Android/${BuildConfig.VERSION_NAME}")
        try {
            if (c.responseCode != 200) throw IOException("Download fehlgeschlagen (HTTP ${c.responseCode})")
            if (c.url.protocol != "https") throw IOException("Unsichere Umleitung")
            val gesamt = c.contentLengthLong
            if (gesamt > MAX) throw IOException("Die Datei ist zu groß")
            var gelesen = 0L
            var zuletzt = 0L
            c.inputStream.use { ein ->
                ziel.outputStream().use { aus ->
                    val b = ByteArray(1 shl 16)
                    while (true) {
                        if (abbruch) throw Abgebrochen()
                        val n = ein.read(b)
                        if (n < 0) break
                        aus.write(b, 0, n)
                        gelesen += n
                        if (gelesen > MAX) throw IOException("Die Datei ist zu groß")
                        val jetzt = System.currentTimeMillis()
                        if (jetzt - zuletzt > 300) {
                            zuletzt = jetzt
                            melden("laden", "${mb(gelesen)}${if (gesamt > 0) " von ${mb(gesamt)}" else ""} geladen", if (gesamt > 0) gelesen.toDouble() / gesamt else null)
                        }
                    }
                }
            }
            if (gesamt > 0 && gelesen != gesamt) throw IOException("Download unvollständig – bitte noch einmal versuchen")
        } catch (e: Exception) {
            ziel.delete()
            throw e
        } finally {
            c.disconnect()
        }
        return ziel
    }

    /** Ist es wirklich eine neuere Radpausen-APK? (Die Signatur prüft Android beim Installieren.) */
    private fun pruefen(apk: File, nr: Int) {
        val info = ctx.packageManager.getPackageArchiveInfo(apk.path, 0)
            ?: throw IOException("Die Datei ist keine gültige App").also { apk.delete() }
        @Suppress("DEPRECATION")
        val code = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) info.longVersionCode else info.versionCode.toLong()
        if (info.packageName != ctx.packageName || code < nr) {
            apk.delete()
            throw IOException("Die Datei passt nicht zu dieser App")
        }
    }

    private fun installieren(apk: File) {
        val uri = FileProvider.getUriForFile(ctx, ctx.packageName + ".dateien", apk)
        val i = Intent(Intent.ACTION_VIEW)
            .setDataAndType(uri, "application/vnd.android.package-archive")
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        try {
            ctx.startActivity(i)
        } catch (e: ActivityNotFoundException) {
            throw IOException("Kein Paketinstaller gefunden")
        }
    }

    private fun melden(phase: String, text: String, anteil: Double?) {
        val j = JSONObject().put("phase", phase).put("text", text)
        if (anteil != null) j.put("anteil", anteil.coerceIn(0.0, 1.0))
        meldung?.invoke(j.toString())
    }

    private class Abgebrochen : Exception()

    companion object {
        const val ORDNER = "update"
        private const val MAX = 200L shl 20
        private fun mb(b: Long) = "${(b + (1 shl 19)) shr 20} MB"
    }
}
