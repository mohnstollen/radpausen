package io.github.mohnstollen.radpausen.kern

import java.io.ByteArrayOutputStream
import java.math.BigDecimal
import java.math.RoundingMode
import kotlin.math.abs
import kotlin.math.asin
import kotlin.math.cos
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * iGPSPORT BSC300: Strecke als CNX-Datei und die Nachricht, die sie per Bluetooth überträgt.
 * Gleiche Bytes wie das Skript `#core` in bsc300.html; Protokoll in docs/bsc300-protokoll.md.
 * Die Bluetooth-Verbindung selbst steht in app/…/Bsc300.kt.
 */
object Bsc300 {
    /** Dienste der vier seriellen Kanäle (Nordic UART), Kanal 1 bis 4 */
    val DIENSTE = listOf("9e", "8e", "7e", "6e").map { "6e400001-b5a3-f393-e0a9-e50e24dcca$it" }
    fun schreiben(dienst: String) = "6e400002" + dienst.substring(8)
    fun lesen(dienst: String) = "6e400003" + dienst.substring(8)

    /** Größte Nutzlast je Paket bei MTU 247 */
    const val STUECK = 244

    /** Punkt der Strecke; Höhe in Metern, null = unbekannt */
    data class Punkt(val lat: Double, val lon: Double, val ele: Double? = null)
    data class Wegpunkt(val lat: Double, val lon: Double, val name: String)
    data class Werte(val distM: Double, val anstiegM: Double, val abstiegM: Double)
    class Datei(val bytes: ByteArray, val werte: Werte)
    data class Antwort(val ok: Boolean, val status: Int)

    /** CRC-8 Dallas/Maxim (Polynom 0x8C gespiegelt, Startwert 0) */
    fun crc8(bytes: ByteArray): Int {
        var c = 0
        for (b in bytes) {
            c = c xor (b.toInt() and 0xff)
            repeat(8) { c = if (c and 1 != 0) (c ushr 1) xor 0x8c else c ushr 1 }
        }
        return c
    }

    private fun haversine(a: Punkt, b: Punkt): Double {
        val r = Math.PI / 180
        val dp = (b.lat - a.lat) * r
        val dl = (b.lon - a.lon) * r
        val h = sin(dp / 2).let { it * it } + cos(a.lat * r) * cos(b.lat * r) * sin(dl / 2).let { it * it }
        return 2 * 6371000.0 * asin(sqrt(h))
    }

    /** Fehlende Höhen vom Nachbarn übernehmen (sonst stürzte die Strecke auf 0 m) */
    fun hoehenFuellen(punkte: List<Punkt>): List<Punkt> {
        val erste = punkte.firstOrNull { it.ele != null }?.ele ?: return punkte.map { it.copy(ele = 0.0) }
        var letzte = erste
        return punkte.map { p -> p.ele?.let { letzte = it; p } ?: p.copy(ele = letzte) }
    }

    fun werte(punkte: List<Punkt>): Werte {
        var dist = 0.0
        var auf = 0.0
        var ab = 0.0
        for (i in 1 until punkte.size) {
            dist += haversine(punkte[i - 1], punkte[i])
            val d = (punkte[i].ele ?: 0.0) - (punkte[i - 1].ele ?: 0.0)
            if (d > 0) auf += d else ab += d
        }
        return Werte(dist, auf, ab)
    }

    /** Wie Math.round in JavaScript: halbe Werte nach oben */
    private fun rund(v: Double): Long = Math.floor(v + 0.5).toLong()

    /** Mikrograd als Grad mit sechs Nachkommastellen, ohne Rundungsfehler */
    private fun grad(mikro: Long): String {
        val s = if (mikro < 0) "-" else ""
        val a = abs(mikro)
        return s + (a / 1_000_000) + "." + (a % 1_000_000).toString().padStart(6, '0')
    }

    /**
     * Tracks-Feld: erster Punkt absolut (Grad, Höhe in cm), zweiter als Differenz in 10⁻⁷ Grad,
     * danach zweite Differenzen; Höhen immer als Differenz in cm (auf 25 cm gerundet).
     */
    fun tracks(punkte: List<Punkt>): String {
        val q = punkte.map { longArrayOf(rund(it.lat * 1e6), rund(it.lon * 1e6), rund((it.ele ?: 0.0) * 4) * 25) }
        val sb = StringBuilder()
        sb.append(grad(q[0][0])).append(',').append(grad(q[0][1])).append(',').append(q[0][2])
        for (i in 1 until q.size) {
            var a = q[i][0] - q[i - 1][0]
            var b = q[i][1] - q[i - 1][1]
            if (i > 1) {
                a -= q[i - 1][0] - q[i - 2][0]
                b -= q[i - 1][1] - q[i - 2][1]
            }
            sb.append(';').append(a * 10).append(',').append(b * 10).append(',').append(q[i][2] - q[i - 1][2])
        }
        return sb.append(';').toString()
    }

    private fun xml(t: String) = t.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
    private fun f6(v: Double) = BigDecimal(v).setScale(6, RoundingMode.HALF_UP).toPlainString()

    /** CNX-Datei; wegpunkte landen als <Point> (ob der BSC300 sie zeigt, ist nicht belegt) */
    fun cnx(punkte: List<Punkt>, id: Long, wegpunkte: List<Wegpunkt> = emptyList()): Datei {
        require(punkte.size >= 2) { "Die Strecke hat zu wenige Punkte" }
        val w = werte(punkte)
        val points = if (wegpunkte.isEmpty()) "<Points />" else wegpunkte.joinToString("", "<Points>", "</Points>") {
            "<Point><Lat>${f6(it.lat)}</Lat><Lng>${f6(it.lon)}</Lng><Descr>${xml(it.name)}</Descr></Point>"
        }
        val text = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Route>
<Id>$id</Id>
<Distance>${BigDecimal(w.distM).setScale(2, RoundingMode.HALF_UP).toPlainString()}</Distance>
<Ascent>${rund(w.anstiegM)}</Ascent>
<Descent>${rund(w.abstiegM)}</Descent>
<Encode>2</Encode>
<Lang>0</Lang>
<TracksCount>${punkte.size}</TracksCount>
<Tracks>${tracks(punkte)}</Tracks>
<Navs />
<PointCount>${wegpunkte.size}</PointCount>
$points
</Route>"""
        return Datei(text.toByteArray(Charsets.UTF_8), w)
    }

    /* ---------- Protobuf (nur was hier gebraucht wird) ---------- */
    private fun ByteArrayOutputStream.varint(n: Long) {
        var v = n
        while (v > 127) {
            write(((v and 127) or 128).toInt())
            v = v ushr 7
        }
        write(v.toInt())
    }
    private fun ByteArrayOutputStream.zahl(feld: Int, v: Long) { varint((feld shl 3).toLong()); varint(v) }
    private fun ByteArrayOutputStream.bytes(feld: Int, b: ByteArray) { varint(((feld shl 3) or 2).toLong()); varint(b.size.toLong()); write(b) }

    /** Name ohne Zeilenumbrüche, höchstens max Bytes UTF-8, ohne halbe Zeichen */
    fun kuerzen(name: String, max: Int = 50): ByteArray {
        var s = name.replace("\n", "")
        while (s.toByteArray(Charsets.UTF_8).size > max) s = s.substring(0, s.offsetByCodePoints(s.length, -1))
        return s.toByteArray(Charsets.UTF_8)
    }

    /** Ganze Nachricht für Kanal 4: Kopf (20) + Länge (4, Big Endian) + Protobuf + Datei */
    fun nachricht(id: Long, name: String, datei: ByteArray, distM: Double, anstiegM: Double): ByteArray {
        val extra = ByteArrayOutputStream().apply {
            zahl(1, rund(distM * 100)); zahl(2, rund(anstiegM * 100)); zahl(3, 0)
        }.toByteArray()
        val pb = ByteArrayOutputStream().apply {
            zahl(1, 21) // service_type = FILE_OPERATION
            zahl(2, 3) // operate_type = ADD
            zahl(3, 2) // file_type = ROUTE_PLAN
            zahl(4, datei.size.toLong())
            zahl(5, id)
            bytes(6, kuerzen(name))
            bytes(7, "cnx".toByteArray())
            zahl(10, 0) // is_temp = false
            bytes(11, extra)
        }.toByteArray()
        val kopf = kopf(21, 0xff, 0xaa, 3, 0, crc8(ByteArray(0)))
        val laenge = byteArrayOf((pb.size ushr 24).toByte(), (pb.size ushr 16).toByte(), (pb.size ushr 8).toByte(), pb.size.toByte())
        return kopf + laenge + pb + datei
    }

    /** Einfacher Befehl, z. B. Gerätestatus (13, 1): Kopf + Protobuf {service_type, operate_type} */
    fun befehl(dienst: Int, op: Int): ByteArray {
        val pb = ByteArrayOutputStream().apply { zahl(1, dienst.toLong()); zahl(2, op.toLong()) }.toByteArray()
        return kopf(dienst, 0xff, 0xff, op, pb.size, crc8(pb)) + pb
    }

    private fun kopf(dienst: Int, unter: Int, art: Int, op: Int, laenge: Int, crc: Int): ByteArray {
        val k = intArrayOf(0x01, dienst, unter, art, op, 0xff, 0xff, (laenge shr 8) and 255, laenge and 255, crc, 1,
            0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff)
        val b = ByteArray(20)
        k.forEachIndexed { i, v -> b[i] = v.toByte() }
        b[19] = crc8(b.copyOf(19)).toByte()
        return b
    }

    /** Antwort auf die Datei: Dienst 21, Operation 3; Byte 7 = 0 heißt angenommen. Sonst null. */
    fun antwort(b: ByteArray): Antwort? {
        if (b.size < 20 || b[1].toInt() and 0xff != 21 || b[4].toInt() and 0xff != 3) return null
        val st = b[7].toInt() and 0xff
        return Antwort(st == 0, st)
    }

    /** Antwort auf die Statusabfrage (Dienst 13) */
    fun istStatus(b: ByteArray) = b.size >= 2 && b[1].toInt() and 0xff == 13

    /** Kennzahl der Strecke wie in bsc300.html: 10⁹ + Sekunden (zehnstellig, eindeutig genug) */
    fun neueId(jetztMs: Long = System.currentTimeMillis()): Long = 1_000_000_000L + (jetztMs / 1000) % 1_000_000_000L

    /** Nachricht in Pakete teilen */
    fun stuecke(nachricht: ByteArray, groesse: Int = STUECK): List<ByteArray> =
        (nachricht.indices step groesse).map { nachricht.copyOfRange(it, minOf(nachricht.size, it + groesse)) }
}
