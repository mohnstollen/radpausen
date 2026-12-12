package io.github.mohnstollen.radpausen

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.content.pm.PackageManager
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.RemoteException
import btools.routingapp.IBRouterService
import io.github.mohnstollen.radpausen.kern.Routenauftrag
import io.github.mohnstollen.radpausen.kern.Routenergebnis
import org.json.JSONObject
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference

/**
 * Routenplanung über den Rechendienst der App BRouter (F-Droid/Play: btools.routingapp), so wie
 * OsmAnd und Locus ihn nutzen. BRouter rechnet offline mit den Routingdaten, die man in BRouter
 * selbst lädt; Radpausen schickt nur Punkte, Profil und Schalter und bekommt GPX zurück.
 *
 * Ablauf: berechnen() kehrt sofort zurück, gerechnet wird in einem Hintergrund-Thread (immer nur
 * der neueste Auftrag – ältere, noch wartende werden übersprungen). Ist ein Ergebnis da, wird
 * [fertig] mit der Auftrags-ID aufgerufen; die Web-App holt es mit ergebnis(id) ab.
 */
class Routing(context: Context) {
    private val ctx = context.applicationContext
    private val haupt = Handler(Looper.getMainLooper())
    private val rechner = Executors.newSingleThreadExecutor()
    private val neuester = AtomicReference<String?>(null)
    private val ergebnisse = ConcurrentHashMap<String, String>()

    @Volatile private var dienst: IBRouterService? = null
    @Volatile private var verbunden = CountDownLatch(1)
    private var gebunden = false // nur im Haupt-Thread

    /** Ergebnis für diese Auftrags-ID liegt bereit (Haupt-Thread). */
    @Volatile var fertig: ((String) -> Unit)? = null

    private val verbindung = object : ServiceConnection {
        override fun onServiceConnected(name: ComponentName, binder: IBinder) {
            dienst = IBRouterService.Stub.asInterface(binder)
            verbunden.countDown()
        }

        override fun onServiceDisconnected(name: ComponentName) {
            dienst = null
        }

        override fun onBindingDied(name: ComponentName) {
            trennen()
        }
    }

    fun installiert(): Boolean = try {
        ctx.packageManager.getPackageInfo(PAKET, 0)
        true
    } catch (e: PackageManager.NameNotFoundException) {
        false
    }

    fun berechnen(auftrag: Routenauftrag) {
        neuester.set(auftrag.id)
        rechner.execute {
            if (neuester.get() != auftrag.id) return@execute // inzwischen neuer Auftrag
            val antwort = try {
                rechnen(auftrag)
            } catch (e: Exception) {
                fehler("BRouter: ${e.message ?: e.javaClass.simpleName}")
            }
            ergebnisse.keys.removeAll { it != auftrag.id }
            ergebnisse[auftrag.id] = antwort.put("id", auftrag.id).toString()
            haupt.post { fertig?.invoke(auftrag.id) }
        }
    }

    /** JSON {id, gpx} oder {id, fehler, art}; "" wenn (noch) nichts da ist. */
    fun ergebnis(id: String): String = ergebnisse.remove(id) ?: ""

    fun trennen() {
        haupt.post {
            if (gebunden) runCatching { ctx.unbindService(verbindung) }
            gebunden = false
            dienst = null
        }
    }

    private fun rechnen(a: Routenauftrag): JSONObject {
        if (!installiert()) return fehler("BRouter ist nicht installiert", "fehlt")
        val params = Bundle().apply {
            putDoubleArray("lats", a.lats)
            putDoubleArray("lons", a.lons)
            // Eigene Profildatei: BRouter schreibt sie als remote.brf in seinen Profilordner und rechnet damit
            if (a.profilText != null) putString("remoteProfile", a.profilText) else putString("profile", a.profil)
            putString("trackFormat", "gpx")
            // Abbiegehinweise im Stil von OsmAnd (<rte><rtept> mit <turn>, <turn-angle>, <offset>) für das Cockpit
            putString("turnInstructionFormat", "osmand")
            putString("maxRunningTime", MAX_SEKUNDEN.toString())
            if (a.optionen.isNotEmpty()) putString("extraParams", a.extraParams())
        }
        // Ein zweiter Versuch, falls BRouter zwischendurch beendet wurde (DeadObjectException)
        for (versuch in 1..2) {
            val d = dienst ?: verbinden() ?: return fehler("BRouter antwortet nicht – einmal BRouter öffnen und erneut versuchen", "dienst")
            try {
                return when (val e = Routenergebnis.aus(d.getTrackFromParams(params))) {
                    is Routenergebnis.Gpx -> JSONObject().put("gpx", e.text)
                    is Routenergebnis.Fehler -> fehler(e.text)
                }
            } catch (e: RemoteException) {
                dienst = null
                if (versuch == 2) return fehler("Verbindung zu BRouter unterbrochen", "dienst")
            }
        }
        return fehler("BRouter antwortet nicht", "dienst")
    }

    /** Bindet den Dienst und wartet höchstens 15 s auf die Verbindung (nicht im Haupt-Thread aufrufen). */
    private fun verbinden(): IBRouterService? {
        val warten = CountDownLatch(1).also { verbunden = it }
        haupt.post {
            if (gebunden && dienst == null) runCatching { ctx.unbindService(verbindung) }
            gebunden = try {
                ctx.bindService(Intent().setClassName(PAKET, DIENST), verbindung, Context.BIND_AUTO_CREATE)
            } catch (e: SecurityException) {
                false
            }
            if (!gebunden) warten.countDown()
        }
        warten.await(15, TimeUnit.SECONDS)
        return dienst
    }

    private fun fehler(text: String, art: String = "brouter") = JSONObject().put("fehler", text).put("art", art)

    companion object {
        const val PAKET = "btools.routingapp"
        private const val DIENST = "btools.routingapp.BRouterService"
        private const val MAX_SEKUNDEN = 60
    }
}
