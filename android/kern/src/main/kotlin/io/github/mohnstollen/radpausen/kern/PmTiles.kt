package io.github.mohnstollen.radpausen.kern

import java.io.ByteArrayInputStream
import java.io.Closeable
import java.io.File
import java.io.IOException
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.channels.FileChannel
import java.nio.file.StandardOpenOption
import java.util.zip.GZIPInputStream

/**
 * Liest Kacheln aus einer PMTiles-Datei (Version 3, https://github.com/protomaps/PMTiles/blob/main/spec/v3/spec.md).
 *
 * Eine Offline-Karte ist genau eine solche Datei. Gelesen wird mit positionsgenauen Zugriffen auf einen
 * FileChannel, deshalb darf [kachel] gleichzeitig aus mehreren Threads aufgerufen werden (die WebView
 * fragt Kacheln parallel an).
 */
class PmTiles(val datei: File) : Closeable {
    private val kanal: FileChannel = FileChannel.open(datei.toPath(), StandardOpenOption.READ)
    val kopf: Kopf
    private val wurzel: Verzeichnis
    private val blaetter = object : LinkedHashMap<Long, Verzeichnis>(16, 0.75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<Long, Verzeichnis>?) = size > 64
    }

    init {
        try {
            kopf = Kopf.lesen(lesen(0, 127))
            wurzel = Verzeichnis.lesen(entpacken(lesen(kopf.wurzelOffset, kopf.wurzelLaenge.toInt()), kopf.innenKompression))
        } catch (e: Exception) {
            kanal.close()
            throw e
        }
    }

    /** Rohdaten der Kachel z/x/y (komprimiert wie in [Kopf.kachelKompression] angegeben) oder null. */
    fun kachel(z: Int, x: Int, y: Int): ByteArray? {
        if (z < kopf.minZoom || z > kopf.maxZoom) return null
        val id = kachelId(z, x, y)
        var verzeichnis = wurzel
        repeat(4) { // laut Spezifikation höchstens drei Ebenen
            val e = verzeichnis.suchen(id) ?: return null
            if (e.lauf > 0) return lesen(kopf.datenOffset + e.offset, e.laenge)
            verzeichnis = blatt(kopf.blattOffset + e.offset, e.laenge)
        }
        return null
    }

    /** Kachel wie [kachel], aber gzip-Komprimierung schon aufgelöst. */
    fun kachelEntpackt(z: Int, x: Int, y: Int): ByteArray? = kachel(z, x, y)?.let { entpacken(it, kopf.kachelKompression) }

    /** Metadaten (JSON) der Datei. */
    fun metadaten(): String =
        String(entpacken(lesen(kopf.metaOffset, kopf.metaLaenge.toInt()), kopf.innenKompression), Charsets.UTF_8)

    private fun blatt(offset: Long, laenge: Int): Verzeichnis {
        synchronized(blaetter) { blaetter[offset]?.let { return it } }
        val v = Verzeichnis.lesen(entpacken(lesen(offset, laenge), kopf.innenKompression))
        synchronized(blaetter) { blaetter[offset] = v }
        return v
    }

    private fun lesen(offset: Long, laenge: Int): ByteArray {
        val puffer = ByteBuffer.allocate(laenge)
        var pos = offset
        while (puffer.hasRemaining()) {
            val n = kanal.read(puffer, pos)
            if (n < 0) throw IOException("${datei.name}: Datei endet vorzeitig")
            pos += n
        }
        return puffer.array()
    }

    override fun close() = kanal.close()

    class Kopf(
        val wurzelOffset: Long, val wurzelLaenge: Long,
        val metaOffset: Long, val metaLaenge: Long,
        val blattOffset: Long, val blattLaenge: Long,
        val datenOffset: Long, val datenLaenge: Long,
        val innenKompression: Int, val kachelKompression: Int, val kachelTyp: Int,
        val minZoom: Int, val maxZoom: Int,
        /** Ausdehnung in Grad: West, Süd, Ost, Nord */
        val grenzen: DoubleArray,
    ) {
        companion object {
            fun lesen(b: ByteArray): Kopf {
                if (b.size < 127 || String(b, 0, 7, Charsets.US_ASCII) != "PMTiles") throw IOException("Keine PMTiles-Datei")
                if (b[7].toInt() != 3) throw IOException("PMTiles-Version ${b[7]} wird nicht unterstützt")
                val bb = ByteBuffer.wrap(b).order(ByteOrder.LITTLE_ENDIAN)
                fun u8(i: Int) = b[i].toInt() and 0xff
                fun e7(i: Int) = bb.getInt(i) / 1e7
                return Kopf(
                    bb.getLong(8), bb.getLong(16), bb.getLong(24), bb.getLong(32),
                    bb.getLong(40), bb.getLong(48), bb.getLong(56), bb.getLong(64),
                    u8(97), u8(98), u8(99), u8(100), u8(101),
                    doubleArrayOf(e7(102), e7(106), e7(110), e7(114)),
                )
            }
        }
    }

    class Eintrag(val id: Long, val offset: Long, val laenge: Int, val lauf: Long)

    class Verzeichnis(private val ids: LongArray, private val laeufe: LongArray, private val laengen: IntArray, private val offsets: LongArray) {
        /** Eintrag, der die Kachel enthält, bzw. bei Blattverweisen der Verweis, der sie enthalten kann. */
        fun suchen(id: Long): Eintrag? {
            var lo = 0
            var hi = ids.size - 1
            while (lo <= hi) {
                val mid = (lo + hi) ushr 1
                when {
                    ids[mid] < id -> lo = mid + 1
                    ids[mid] > id -> hi = mid - 1
                    else -> return eintrag(mid)
                }
            }
            // hi = letzter Eintrag mit kleinerer ID
            if (hi < 0) return null
            if (laeufe[hi] == 0L) return eintrag(hi)
            return if (id - ids[hi] < laeufe[hi]) eintrag(hi) else null
        }

        private fun eintrag(i: Int) = Eintrag(ids[i], offsets[i], laengen[i], laeufe[i])

        companion object {
            fun lesen(b: ByteArray): Verzeichnis {
                val r = VarintLeser(b)
                val n = r.lesen().toInt()
                val ids = LongArray(n)
                val laeufe = LongArray(n)
                val laengen = IntArray(n)
                val offsets = LongArray(n)
                var letzte = 0L
                for (i in 0 until n) { letzte += r.lesen(); ids[i] = letzte }
                for (i in 0 until n) laeufe[i] = r.lesen()
                for (i in 0 until n) laengen[i] = r.lesen().toInt()
                for (i in 0 until n) {
                    val v = r.lesen()
                    offsets[i] = if (v == 0L && i > 0) offsets[i - 1] + laengen[i - 1] else v - 1
                }
                return Verzeichnis(ids, laeufe, laengen, offsets)
            }
        }
    }

    private class VarintLeser(private val b: ByteArray) {
        private var pos = 0
        fun lesen(): Long {
            var wert = 0L
            var shift = 0
            while (true) {
                if (pos >= b.size) throw IOException("Verzeichnis endet vorzeitig")
                val byte = b[pos++].toInt() and 0xff
                wert = wert or ((byte and 0x7f).toLong() shl shift)
                if (byte < 0x80) return wert
                shift += 7
                if (shift > 63) throw IOException("Ungültige Zahl im Verzeichnis")
            }
        }
    }

    companion object {
        const val KEINE = 1
        const val GZIP = 2

        /** Kachel-ID nach PMTiles: Kacheln aller kleineren Zoomstufen + Position auf der Hilbert-Kurve. */
        fun kachelId(z: Int, x: Int, y: Int): Long {
            require(z in 0..26) { "Zoomstufe $z" }
            val n = 1L shl z
            require(x in 0 until n && y in 0 until n) { "Kachel $z/$x/$y" }
            var acc = 0L
            for (t in 0 until z) acc += 1L shl (2 * t)
            var xx = x.toLong()
            var yy = y.toLong()
            var d = 0L
            var s = n / 2
            while (s > 0) {
                val rx = if (xx and s > 0) 1L else 0L
                val ry = if (yy and s > 0) 1L else 0L
                d += s * s * ((3 * rx) xor ry)
                if (ry == 0L) {
                    if (rx == 1L) { xx = s - 1 - xx; yy = s - 1 - yy }
                    val t = xx; xx = yy; yy = t
                }
                s /= 2
            }
            return acc + d
        }

        fun entpacken(b: ByteArray, kompression: Int): ByteArray = when (kompression) {
            GZIP -> GZIPInputStream(ByteArrayInputStream(b)).use { it.readBytes() }
            0, KEINE -> b
            else -> throw IOException("Komprimierung $kompression wird nicht unterstützt")
        }
    }
}
