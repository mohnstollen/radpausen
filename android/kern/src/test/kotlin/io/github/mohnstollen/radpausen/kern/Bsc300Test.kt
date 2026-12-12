package io.github.mohnstollen.radpausen.kern

import io.github.mohnstollen.radpausen.kern.Bsc300.Punkt
import io.github.mohnstollen.radpausen.kern.Bsc300.Wegpunkt
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertNull

/** Erwartete Bytes aus bsc300.html (#core) bzw. dem Mitschnitt der Hersteller-App (docs/bsc300-protokoll.md) */
class Bsc300Test {
    private fun hex(b: ByteArray) = b.joinToString("") { "%02x".format(it.toInt() and 0xff) }
    private fun bytes(h: String) = h.chunked(2).map { it.toInt(16).toByte() }.toByteArray()

    @Test
    fun `Befehle und Nachricht wie im Mitschnitt`() {
        assertEquals("010dffff01ffff0004be01ffffffffffffffffec080d1001", hex(Bsc300.befehl(13, 1)))
        assertEquals("0104ffff01ffff00043001ffffffffffffffff5708041001", hex(Bsc300.befehl(4, 1)))
        val msg = Bsc300.nachricht(5, "A", byteArrayOf(1, 2, 3), 10.0, 2.0)
        assertEquals(
            "0115ffaa03ffff00000001ffffffffffffffff57" + "0000001e" +
                "0815" + "1003" + "1802" + "2003" + "2805" + "320141" + "3a03636e78" + "5000" + "5a08" + "08e807" + "10c801" + "1800" + "010203",
            hex(msg),
        )
    }

    @Test
    fun `CNX-Datei wie bsc300_html`() {
        val pts = listOf(Punkt(50.0, 10.0, 300.0), Punkt(50.0001, 9.99998, 300.25), Punkt(50.00015, 9.99999, 300.25), Punkt(49.99, 10.01, 0.0))
        val d = Bsc300.cnx(pts, 1234567890, listOf(Wegpunkt(50.00005, 9.99999, "Bäcker <Huber> & Co")))
        assertEquals(
            "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n<Route>\n<Id>1234567890</Id>\n<Distance>1353.15</Distance>\n" +
                "<Ascent>0</Ascent>\n<Descent>-300</Descent>\n<Encode>2</Encode>\n<Lang>0</Lang>\n<TracksCount>4</TracksCount>\n" +
                "<Tracks>50.000000,10.000000,30000;1000,-200,25;-500,300,0;-102000,100000,-30025;</Tracks>\n<Navs />\n<PointCount>1</PointCount>\n" +
                "<Points><Point><Lat>50.000050</Lat><Lng>9.999990</Lng><Descr>Bäcker &lt;Huber&gt; &amp; Co</Descr></Point></Points>\n</Route>",
            String(d.bytes, Charsets.UTF_8),
        )
        assertEquals(1353.1521591772503, d.werte.distM, 1e-9)
        assertEquals(0.25, d.werte.anstiegM, 1e-12)
        val m = Bsc300.nachricht(1234567890, "Runde\nmit Ümlaut", d.bytes.copyOf(5), d.werte.distM, d.werte.anstiegM)
        assertEquals(
            "0115ffaa03ffff00000001ffffffffffffffff5700000031081510031802200528d285d8cc04321052756e64656d697420c39c6d6c6175743a03636e7850005a080893a108101918003c3f786d6c",
            hex(m),
        )
        assertEquals("<Points />", String(Bsc300.cnx(pts.take(2), 1).bytes).lines()[12])
    }

    @Test
    fun `negative Koordinaten und fehlende Hoehen`() {
        assertEquals("-0.500000,-70.123457,0;-10,0,2500;", Bsc300.tracks(listOf(Punkt(-0.5, -70.1234567), Punkt(-0.500001, -70.1234567, 25.0))))
        val gef = Bsc300.hoehenFuellen(listOf(Punkt(1.0, 1.0), Punkt(1.0, 1.0, 400.0), Punkt(1.0, 1.0), Punkt(1.0, 1.0, 410.0)))
        assertEquals(listOf(400.0, 400.0, 400.0, 410.0), gef.map { it.ele })
        assertEquals(listOf(0.0, 0.0), Bsc300.hoehenFuellen(listOf(Punkt(1.0, 1.0), Punkt(2.0, 2.0))).map { it.ele })
    }

    @Test
    fun `Name kuerzen ohne halbe Zeichen`() {
        assertEquals("78".repeat(48) + "c3a4", hex(Bsc300.kuerzen("x".repeat(48) + "ää")))
        assertEquals(25, String(Bsc300.kuerzen("ä".repeat(40))).length)
        // Emoji (zwei UTF-16-Einheiten) nur ganz oder gar nicht
        assertEquals("x".repeat(46) + "🚲", String(Bsc300.kuerzen("x".repeat(46) + "🚲🚲"), Charsets.UTF_8))
        assertEquals("ab", String(Bsc300.kuerzen("a\nb")))
    }

    @Test
    fun `Antworten und Pakete`() {
        assertEquals(Bsc300.Antwort(true, 0), Bsc300.antwort(bytes("0215ffff03ffff00ffffffffffffffffffffff55")))
        assertEquals(Bsc300.Antwort(false, 3), Bsc300.antwort(bytes("0215ffff03ffff03ffffffffffffffffffffff55")))
        assertNull(Bsc300.antwort(bytes("020dffff01ffff00ffffffffffffffffffffff55")))
        assertNull(Bsc300.antwort(bytes("0215")))
        assertEquals(true, Bsc300.istStatus(bytes("020dffff01ff")))
        val p = Bsc300.stuecke(ByteArray(500) { it.toByte() })
        assertEquals(listOf(244, 244, 12), p.map { it.size })
        assertContentEquals(ByteArray(500) { it.toByte() }, p.reduce { a, b -> a + b })
        assertEquals(1_765_432_100L, Bsc300.neueId(765_432_100_123L))
        assertEquals("6e400002-b5a3-f393-e0a9-e50e24dcca6e", Bsc300.schreiben(Bsc300.DIENSTE[3]))
        assertEquals("6e400003-b5a3-f393-e0a9-e50e24dcca9e", Bsc300.lesen(Bsc300.DIENSTE[0]))
    }
}
