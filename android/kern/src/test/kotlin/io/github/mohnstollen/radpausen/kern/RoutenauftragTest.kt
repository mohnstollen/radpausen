package io.github.mohnstollen.radpausen.kern

import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

class RoutenauftragTest {
    private val zwei = listOf(49.45 to 11.07, 49.30 to 10.58)

    @Test
    fun `Auftrag mit Profil und Schaltern`() {
        val a = Routenauftrag.pruefen("r1", zwei + (49.2 to 10.9), "trekking",
            linkedMapOf("stick_to_cycleroutes" to 1.0, "consider_traffic" to 0.1, "allow_steps" to 0.0))
        assertContentEquals(doubleArrayOf(49.45, 49.30, 49.2), a.lats)
        assertContentEquals(doubleArrayOf(11.07, 10.58, 10.9), a.lons)
        assertEquals("trekking", a.profil)
        // BRouter liest die Werte mit Float.parseFloat – Zahlen, kein true/false
        assertEquals("stick_to_cycleroutes=1&consider_traffic=0.1&allow_steps=0", a.extraParams())
        assertEquals("", Routenauftrag.pruefen("r2", zwei, "fastbike", emptyMap()).extraParams())
    }

    @Test
    fun `eigene Profildatei`() {
        val brf = "---context:global\nassign downhillcost 60\n---context:way\nassign costfactor 1\n"
        val a = Routenauftrag.pruefen("r3", zwei, "remote", mapOf("consider_traffic" to 1.0), brf)
        assertEquals(brf, a.profilText)
        assertEquals(null, Routenauftrag.pruefen("r4", zwei, "trekking", emptyMap()).profilText)
        val fehler = { f: () -> Unit -> assertFailsWith<IllegalArgumentException> { f() }.message }
        assertEquals("Ungültige Profildatei", fehler { Routenauftrag.pruefen("r", zwei, "remote", emptyMap(), "kein Profil") })
        fehler { Routenauftrag.pruefen("r", zwei, "remote", emptyMap(), "---context:global\n" + "x".repeat(Routenauftrag.MAX_PROFILTEXT)) }
    }

    @Test
    fun `Zahlen fuer BRouter`() {
        assertEquals("1", Routenauftrag.zahl(1.0))
        assertEquals("-0.5", Routenauftrag.zahl(-0.5))
        assertEquals("20", Routenauftrag.zahl(20.0))
    }

    @Test
    fun `unsinnige Auftraege werden abgelehnt`() {
        val fehler = { f: () -> Unit -> assertFailsWith<IllegalArgumentException> { f() }.message }
        assertEquals("Für eine Route braucht es 2 bis 50 Punkte", fehler { Routenauftrag.pruefen("r", zwei.take(1), "trekking", emptyMap()) })
        fehler { Routenauftrag.pruefen("r", List(51) { 49.0 to 11.0 }, "trekking", emptyMap()) }
        assertEquals("Ungültige Koordinaten", fehler { Routenauftrag.pruefen("r", listOf(91.0 to 0.0, 0.0 to 0.0), "trekking", emptyMap()) })
        // Der Profilname wird bei BRouter Teil eines Dateipfads
        assertEquals("Ungültiges Profil", fehler { Routenauftrag.pruefen("r", zwei, "../../config15", emptyMap()) })
        fehler { Routenauftrag.pruefen("r", zwei, "Trekking", emptyMap()) }
        fehler { Routenauftrag.pruefen("r", zwei, "trekking", mapOf("a&b" to 1.0)) }
        fehler { Routenauftrag.pruefen("r", zwei, "trekking", mapOf("x" to Double.NaN)) }
        fehler { Routenauftrag.pruefen("r 1", zwei, "trekking", emptyMap()) }
    }

    @Test
    fun `Antwort von BRouter einordnen`() {
        val gpx = "<?xml version=\"1.0\"?>\n<gpx creator=\"BRouter\"><trk/></gpx>"
        assertEquals(Routenergebnis.Gpx(gpx), Routenergebnis.aus("  $gpx\n"))
        assertEquals(Routenergebnis.Fehler("datafile E10_N45.rd5 not found"), Routenergebnis.aus("datafile E10_N45.rd5 not found\n"))
        assertEquals(Routenergebnis.Fehler("BRouter hat keine Route geliefert"), Routenergebnis.aus(null))
        assertEquals(Routenergebnis.Fehler("BRouter hat keine Route geliefert"), Routenergebnis.aus(" "))
    }
}
