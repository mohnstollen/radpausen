package io.github.mohnstollen.radpausen.kern

import java.io.File
import java.security.MessageDigest
import kotlin.math.PI
import kotlin.math.atan
import kotlin.math.sinh

/**
 * Alle heruntergeladenen Offline-Karten: je Region eine Datei `<id>.pmtiles` im Ordner.
 *
 * Die Regionen stammen aus demselben Kartenbau und sind nur unterschiedliche Ausschnitte; eine Kachel,
 * die in zwei Regionen vorkommt (Grenzgebiet, kleine Zoomstufen), ist in beiden gleich. Deshalb genügt
 * es, die erste Region zu nehmen, die die Kachel hat.
 */
class KartenSammlung(private val ordner: File) {
    private class Offen(val leser: PmTiles, val laenge: Long, val geaendert: Long)

    private val offen = HashMap<String, Offen>()
    @Volatile private var liste: List<PmTiles> = emptyList()

    /** Ordner neu einlesen: neue Dateien öffnen, gelöschte und ersetzte schließen. */
    @Synchronized
    fun neuLaden() {
        val dateien = ordner.listFiles { f -> f.isFile && f.name.endsWith(ENDUNG) }.orEmpty()
            .associateBy { it.name.removeSuffix(ENDUNG) }
        for (id in offen.keys.toList()) {
            val f = dateien[id]
            val o = offen.getValue(id)
            if (f == null || f.length() != o.laenge || f.lastModified() != o.geaendert) {
                offen.remove(id)
                runCatching { o.leser.close() }
            }
        }
        for ((id, f) in dateien) {
            if (id in offen || !gueltigeId(id)) continue
            runCatching { offen[id] = Offen(PmTiles(f), f.length(), f.lastModified()) }
        }
        liste = offen.toSortedMap().values.map { it.leser }
    }

    /** Region schließen, z. B. bevor ihre Datei gelöscht oder ersetzt wird. */
    @Synchronized
    fun schliessen(id: String) {
        offen.remove(id)?.let { runCatching { it.leser.close() } }
        liste = offen.toSortedMap().values.map { it.leser }
    }

    val anzahl: Int get() = liste.size

    /** Entpackte Vektorkachel z/x/y aus der ersten Region, die sie enthält, sonst null. */
    fun kachel(z: Int, x: Int, y: Int): ByteArray? {
        val n = 1 shl z
        if (x !in 0 until n || y !in 0 until n) return null
        val w = x * 360.0 / n - 180
        val e = (x + 1) * 360.0 / n - 180
        val nord = breite(y, n)
        val sued = breite(y + 1, n)
        for (l in liste) {
            val g = l.kopf.grenzen
            if (e < g[0] || w > g[2] || nord < g[1] || sued > g[3]) continue
            try {
                l.kachelEntpackt(z, x, y)?.let { return it }
            } catch (_: Exception) {
                // Datei wird gerade ersetzt oder ist beschädigt – nächste Region versuchen
            }
        }
        return null
    }

    companion object {
        const val ENDUNG = ".pmtiles"
        private val ID = Regex("[a-z0-9][a-z0-9_-]{0,63}")
        private val PFAD = Regex("(\\d{1,2})/(\\d{1,8})/(\\d{1,8})\\.pbf")

        /** Regions-IDs werden zu Dateinamen – nur einfache Namen zulassen. */
        fun gueltigeId(id: String) = ID.matches(id)

        /** "14/8692/5607.pbf" → (14, 8692, 5607) */
        fun kachelPfad(pfad: String): Triple<Int, Int, Int>? {
            val m = PFAD.matchEntire(pfad.trimStart('/')) ?: return null
            val (z, x, y) = m.destructured
            return Triple(z.toInt(), x.toInt(), y.toInt()).takeIf { it.first <= 26 }
        }

        fun sha256(f: File): String {
            val md = MessageDigest.getInstance("SHA-256")
            f.inputStream().use { s ->
                val b = ByteArray(1 shl 16)
                while (true) {
                    val n = s.read(b)
                    if (n < 0) break
                    md.update(b, 0, n)
                }
            }
            return md.digest().joinToString("") { "%02x".format(it) }
        }

        private fun breite(y: Int, n: Int) = atan(sinh(PI * (1 - 2.0 * y / n))) * 180 / PI
    }
}
