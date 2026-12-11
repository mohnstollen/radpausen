package io.github.mohnstollen.radpausen.kern

import java.io.File
import java.nio.file.Files
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** Testkarte aus tests/fixtures (erzeugt mit tests/fixtures/make_karte.py). */
class PmTilesTest {
    private val fixtures = File(System.getProperty("fixtures") ?: "../../tests/fixtures")
    private val kacheln = File(fixtures, "karte").walk().filter { it.isFile && it.name.endsWith(".pbf") }
        .map { f -> Triple(f.parentFile.parentFile.name.toInt(), f.parentFile.name.toInt(), f.name.removeSuffix(".pbf").toInt()) to f }
        .toList()
    private val tmp = Files.createTempDirectory("karten").toFile()

    @AfterTest
    fun aufraeumen() { tmp.deleteRecursively() }

    @Test
    fun `Kachel-IDs wie in der Spezifikation`() {
        // Werte aus der Referenzimplementierung (Python-Paket pmtiles)
        val erwartet = mapOf(
            Triple(0, 0, 0) to 0L, Triple(1, 1, 0) to 4L, Triple(2, 3, 0) to 20L, Triple(5, 17, 9) to 1213L,
            Triple(10, 543, 349) to 1240409L, Triple(14, 8692, 5607) to 317544580L,
            Triple(18, 140000, 90000) to 81380971093L, Triple(26, 50000000, 30000000) to 5177037520426325L,
        )
        for ((t, id) in erwartet) assertEquals(id, PmTiles.kachelId(t.first, t.second, t.third), "$t")
        assertFailsWith<IllegalArgumentException> { PmTiles.kachelId(3, 8, 0) }
    }

    @Test
    fun `liest alle Kacheln, mit und ohne Blattverzeichnisse`() {
        assertEquals(44, kacheln.size)
        for (name in listOf("karte.pmtiles", "karte-blaetter.pmtiles")) {
            PmTiles(File(fixtures, name)).use { p ->
                assertEquals(10, p.kopf.minZoom)
                assertEquals(14, p.kopf.maxZoom)
                assertEquals(PmTiles.GZIP, p.kopf.kachelKompression)
                assertEquals(10.88, p.kopf.grenzen[0], 1e-6)
                for ((t, f) in kacheln) {
                    assertContentEquals(f.readBytes(), p.kachelEntpackt(t.first, t.second, t.third), "$name $t")
                }
                assertNull(p.kachel(14, 0, 0))
                assertNull(p.kachel(9, 271, 174))
                assertNull(p.kachel(15, 17384, 11214))
                assertTrue(p.metadaten().contains("Radpausen-Testkarte"))
            }
        }
    }

    @Test
    fun `gleiche Kacheln in Folge werden als Lauf gespeichert und gefunden`() {
        // Wurzelverzeichnis: Einträge 1, 2 (Lauf über zwei Kacheln), dann Lücke
        val dir = PmTiles.Verzeichnis.lesen(byteArrayOf(2, 10, 5, 1, 2, 3, 4, 1, 0))
        assertEquals(10L, dir.suchen(10)?.id)
        assertEquals(15L, dir.suchen(15)?.id)
        assertEquals(15L, dir.suchen(16)?.id)
        assertEquals(3L, dir.suchen(16)?.offset) // zweiter Eintrag direkt hinter dem ersten
        assertNull(dir.suchen(17))
        assertNull(dir.suchen(9))
    }

    @Test
    fun `Sammlung nimmt die erste Region mit der Kachel und merkt Änderungen`() {
        val s = KartenSammlung(tmp)
        s.neuLaden()
        assertEquals(0, s.anzahl)
        val (t, f) = kacheln.first { it.first.first == 14 }
        assertNull(s.kachel(t.first, t.second, t.third))

        File(fixtures, "karte.pmtiles").copyTo(File(tmp, "mittelfranken.pmtiles"))
        File(fixtures, "karte-blaetter.pmtiles").copyTo(File(tmp, "oberfranken.pmtiles"))
        File(tmp, "kaputt.pmtiles").writeText("keine Karte")
        File(tmp, "mittelfranken.pmtiles.part").writeText("halb")
        s.neuLaden()
        assertEquals(2, s.anzahl)
        assertContentEquals(f.readBytes(), s.kachel(t.first, t.second, t.third))
        assertNull(s.kachel(14, 100, 100))
        assertNull(s.kachel(3, 9, 0))

        s.schliessen("mittelfranken")
        assertTrue(File(tmp, "mittelfranken.pmtiles").delete())
        assertNotNull(s.kachel(t.first, t.second, t.third)) // noch in oberfranken
        File(tmp, "oberfranken.pmtiles").delete()
        s.neuLaden()
        assertEquals(0, s.anzahl)
        assertNull(s.kachel(t.first, t.second, t.third))
    }

    @Test
    fun `Kachelpfade und Regions-IDs`() {
        assertEquals(Triple(14, 8692, 5607), KartenSammlung.kachelPfad("14/8692/5607.pbf"))
        assertEquals(Triple(3, 1, 2), KartenSammlung.kachelPfad("/3/1/2.pbf"))
        assertNull(KartenSammlung.kachelPfad("14/8692/5607.png"))
        assertNull(KartenSammlung.kachelPfad("../14/1/1.pbf"))
        assertNull(KartenSammlung.kachelPfad("40/1/1.pbf"))
        assertTrue(KartenSammlung.gueltigeId("mittelfranken"))
        assertTrue(KartenSammlung.gueltigeId("regierungsbezirk-freiburg"))
        assertTrue(!KartenSammlung.gueltigeId("../x"))
        assertTrue(!KartenSammlung.gueltigeId("Bayern"))
        assertTrue(!KartenSammlung.gueltigeId(""))
    }

    @Test
    fun `Prüfsumme`() {
        val f = File(tmp, "x").apply { writeText("abc") }
        assertEquals("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", KartenSammlung.sha256(f))
    }
}
