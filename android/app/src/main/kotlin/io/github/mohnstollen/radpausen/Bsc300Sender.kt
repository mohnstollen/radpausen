package io.github.mohnstollen.radpausen

import android.Manifest
import android.annotation.SuppressLint
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothGatt
import android.bluetooth.BluetoothGattCallback
import android.bluetooth.BluetoothGattCharacteristic
import android.bluetooth.BluetoothGattDescriptor
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothProfile
import android.bluetooth.BluetoothStatusCodes
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanResult
import android.bluetooth.le.ScanSettings
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import androidx.core.content.ContextCompat
import io.github.mohnstollen.radpausen.kern.Bsc300
import org.json.JSONObject
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit

/**
 * Strecke per Bluetooth an den iGPSPORT BSC300 senden – wie bsc300.html, aber ohne Web Bluetooth
 * (das hat die WebView nicht). Ablauf wie die Hersteller-App (docs/bsc300-protokoll.md): Gerät
 * suchen, verbinden, MTU 247, Benachrichtigungen auf allen vier Kanälen, Statusabfrage auf Kanal 1,
 * dann die Nachricht in Paketen zu 244 Bytes mit 12 ms Pause auf Kanal 4 und auf die Bestätigung
 * warten. Die Bytes baut kern/Bsc300.kt.
 *
 * Gearbeitet wird in einem eigenen Thread; die Rückrufe von Android landen in Warteschlangen.
 * Fortschritt und Ergebnis meldet [meldung] (im Haupt-Thread) als JSON:
 * {"phase":"suche|verbinde|sende|warte|fertig|fehler","text":"…","anteil":0.4}
 */
@SuppressLint("MissingPermission") // Rechte prüft MainActivity vor senden()
class Bsc300Sender(context: Context) {
    class Auftrag(val name: String, val punkte: List<Bsc300.Punkt>, val wegpunkte: List<Bsc300.Wegpunkt>)
    private class Fehler(text: String) : Exception(text)

    private val ctx = context.applicationContext
    private val haupt = Handler(Looper.getMainLooper())
    private val arbeiter = Executors.newSingleThreadExecutor()
    private val ereignisse = LinkedBlockingQueue<Ereignis>()
    private val daten = LinkedBlockingQueue<Pair<Int, ByteArray>>()
    private val prefs = ctx.getSharedPreferences("bsc300", Context.MODE_PRIVATE)

    @Volatile private var gatt: BluetoothGatt? = null
    @Volatile private var abbruch = false
    @Volatile var laeuft = false
        private set
    @Volatile var meldung: ((String) -> Unit)? = null

    private sealed class Ereignis {
        data class Verbunden(val ok: Boolean) : Ereignis()
        data class Getrennt(val status: Int) : Ereignis()
        data class Mtu(val mtu: Int, val ok: Boolean) : Ereignis()
        data class Dienste(val ok: Boolean) : Ereignis()
        data class Deskriptor(val ok: Boolean) : Ereignis()
        data class Geschrieben(val ok: Boolean) : Ereignis()
    }

    /** Fehlende Rechte für Suche und Verbindung */
    fun fehlendeRechte(): List<String> {
        val noetig = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            listOf(Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.BLUETOOTH_CONNECT)
        } else {
            listOf(Manifest.permission.ACCESS_FINE_LOCATION) // Bluetooth-Suche brauchte bis Android 11 den Standort
        }
        return noetig.filter { ContextCompat.checkSelfPermission(ctx, it) != PackageManager.PERMISSION_GRANTED }
    }

    fun vorhanden(): Boolean = ctx.packageManager.hasSystemFeature(PackageManager.FEATURE_BLUETOOTH_LE)

    fun senden(a: Auftrag) {
        if (laeuft) return
        laeuft = true
        abbruch = false
        ereignisse.clear()
        daten.clear()
        arbeiter.execute {
            try {
                ablauf(a)
            } catch (e: Exception) {
                melden("fehler", if (abbruch) "Abgebrochen." else e.message ?: e.javaClass.simpleName)
            } finally {
                schliessen()
                laeuft = false
            }
        }
    }

    fun abbrechen() {
        abbruch = true
        runCatching { gatt?.disconnect() }
        daten.offer(-1 to ByteArray(0))
        ereignisse.offer(Ereignis.Getrennt(-1))
    }

    private fun melden(phase: String, text: String, anteil: Double? = null) {
        val j = JSONObject().put("phase", phase).put("text", text)
        if (anteil != null) j.put("anteil", anteil)
        val s = j.toString()
        haupt.post { meldung?.invoke(s) }
    }

    private fun ablauf(a: Auftrag) {
        val adapter = (ctx.getSystemService(Context.BLUETOOTH_SERVICE) as BluetoothManager?)?.adapter
            ?: throw Fehler("Dieses Handy hat kein Bluetooth.")
        if (!adapter.isEnabled) throw Fehler("Bluetooth ist ausgeschaltet. Schalte es ein und versuche es noch einmal.")

        val id = Bsc300.neueId()
        val datei = Bsc300.cnx(Bsc300.hoehenFuellen(a.punkte), id, a.wegpunkte)
        val nachricht = Bsc300.nachricht(id, a.name, datei.bytes, datei.werte.distM, datei.werte.anstiegM)

        melden("suche", "Suche den BSC300 … Er muss eingeschaltet sein und in der Nähe liegen.")
        val geraet = suchen(adapter)
        val name = geraet.name ?: "BSC300"
        pruefen()

        melden("verbinde", "Verbinde mit $name …")
        val g = geraet.connectGatt(ctx, false, rueckrufe, BluetoothDevice.TRANSPORT_LE)
            ?: throw Fehler("Verbindung zu $name kam nicht zustande.")
        gatt = g
        warte(15_000, "Verbindung zu $name kam nicht zustande. Steht der BSC300 noch in der Nähe?") { it is Ereignis.Verbunden }
            .let { if (!(it as Ereignis.Verbunden).ok) throw Fehler("Verbindung zu $name fehlgeschlagen.") }

        // Große Pakete aushandeln (das Gerät kann 247); klappt es nicht, bleibt es bei 23
        var mtu = 23
        if (g.requestMtu(247)) {
            runCatching { warte(5_000, "") { it is Ereignis.Mtu } as Ereignis.Mtu }.getOrNull()?.let { if (it.ok) mtu = it.mtu }
        }
        val stueck = minOf(Bsc300.STUECK, mtu - 3)

        if (!g.discoverServices()) throw Fehler("Die Dienste des Geräts lassen sich nicht abfragen.")
        if (!(warte(15_000, "Das Gerät meldet seine Dienste nicht.") { it is Ereignis.Dienste } as Ereignis.Dienste).ok) {
            throw Fehler("Das Gerät meldet seine Dienste nicht.")
        }

        // Alle vier Kanäle öffnen und mithören – ohne das antwortet der BSC300 nicht
        val kanal = arrayOfNulls<BluetoothGattCharacteristic>(5)
        Bsc300.DIENSTE.forEachIndexed { i, d ->
            val dienst = g.getService(UUID.fromString(d)) ?: return@forEachIndexed
            val rx = dienst.getCharacteristic(UUID.fromString(Bsc300.schreiben(d))) ?: return@forEachIndexed
            val tx = dienst.getCharacteristic(UUID.fromString(Bsc300.lesen(d))) ?: return@forEachIndexed
            g.setCharacteristicNotification(tx, true)
            tx.getDescriptor(CCCD)?.let { deskriptor(g, it) }
            kanal[i + 1] = rx
        }
        val datenKanal = kanal[4] ?: throw Fehler("$name hat keinen Datei-Kanal – ist das ein BSC300?")
        pruefen()

        // Wie die Hersteller-App: erst fragen, ob das Gerät antwortet
        kanal[1]?.let { k1 ->
            daten.clear()
            schreiben(g, k1, Bsc300.befehl(13, 1))
            warteDaten(5_000, "$name antwortet nicht. Schalte ihn aus und wieder ein und versuche es noch einmal.") { k, b ->
                k == 1 && Bsc300.istStatus(b)
            }
        }

        val pakete = Bsc300.stuecke(nachricht, stueck)
        melden("sende", "Sende „${a.name}“ (${datei.bytes.size / 1024 + 1} kB) …", 0.0)
        daten.clear()
        var gemeldet = 0.0
        pakete.forEachIndexed { i, p ->
            pruefen()
            schreiben(g, datenKanal, p)
            Thread.sleep(12)
            val anteil = (i + 1).toDouble() / pakete.size
            if (anteil - gemeldet >= 0.02 || i == pakete.size - 1) {
                gemeldet = anteil
                melden("sende", "Sende „${a.name}“ …", anteil)
            }
        }

        melden("warte", "Warte auf die Bestätigung des Geräts …", 1.0)
        var antwort: Bsc300.Antwort? = null
        warteDaten(20_000 + pakete.size * 30L, "$name hat die Route nicht bestätigt.") { _, b ->
            antwort = Bsc300.antwort(b)
            antwort != null
        }
        val r = antwort!!
        if (!r.ok) throw Fehler("$name hat die Route abgelehnt (Status ${r.status}).")
        prefs.edit().putString("adresse", geraet.address).apply()
        melden("fertig", "„${a.name}“ ist auf dem $name. Du findest sie dort unter den Routen.")
    }

    /** Gerät suchen: Name beginnt mit BSC oder iGS; das zuletzt genutzte Gerät hat Vorrang. */
    private fun suchen(adapter: android.bluetooth.BluetoothAdapter): BluetoothDevice {
        val scanner = adapter.bluetoothLeScanner ?: throw Fehler("Bluetooth ist ausgeschaltet.")
        val bekannt = prefs.getString("adresse", null)
        val gefunden = LinkedBlockingQueue<Any>() // ScanResult oder SUCHFEHLER
        var scanFehler = 0 // vor offer() gesetzt, die Warteschlange sorgt für Sichtbarkeit
        val rueckruf = object : ScanCallback() {
            override fun onScanResult(callbackType: Int, result: ScanResult) {
                val n = result.scanRecord?.deviceName ?: result.device.name ?: ""
                if (result.device.address == bekannt || n.startsWith("BSC", true) || n.startsWith("iGS", true)) gefunden.offer(result)
            }

            override fun onScanFailed(errorCode: Int) {
                scanFehler = errorCode
                gefunden.offer(SUCHFEHLER)
            }
        }
        val einstellungen = ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build()
        scanner.startScan(null, einstellungen, rueckruf)
        try {
            val erstes = gefunden.poll(25, TimeUnit.SECONDS)
            pruefen()
            if (erstes == null) {
                throw Fehler(
                    "Kein BSC300 gefunden. Ist er eingeschaltet und nicht gerade mit der iGPSPORT-App verbunden?" +
                        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) " Unter Android 11 und älter muss außerdem der Standort eingeschaltet sein." else "",
                )
            }
            if (erstes !is ScanResult) throw Fehler("Die Bluetooth-Suche ist fehlgeschlagen (Fehler $scanFehler).")
            // Kurz weitersuchen: das bekannte oder das nächstgelegene Gerät nehmen
            val alle = mutableListOf(erstes)
            val ende = System.currentTimeMillis() + 1500
            while (erstes.device.address != bekannt) {
                val rest = ende - System.currentTimeMillis()
                if (rest <= 0) break
                (gefunden.poll(rest, TimeUnit.MILLISECONDS) as? ScanResult)?.let { alle += it }
            }
            return (alle.firstOrNull { it.device.address == bekannt } ?: alle.maxBy { it.rssi }).device
        } finally {
            runCatching { scanner.stopScan(rueckruf) }
        }
    }

    private fun pruefen() {
        if (abbruch) throw Fehler("Abgebrochen.")
    }

    private fun warte(ms: Long, fehler: String, passt: (Ereignis) -> Boolean): Ereignis {
        val ende = System.currentTimeMillis() + ms
        while (true) {
            pruefen()
            val rest = ende - System.currentTimeMillis()
            val e = if (rest > 0) ereignisse.poll(rest, TimeUnit.MILLISECONDS) else null
            pruefen()
            when {
                e == null -> throw Fehler(fehler)
                passt(e) -> return e
                e is Ereignis.Getrennt -> throw Fehler("Die Verbindung zum Gerät ist abgebrochen.")
            }
        }
    }

    private fun warteDaten(ms: Long, fehler: String, passt: (Int, ByteArray) -> Boolean) {
        val ende = System.currentTimeMillis() + ms
        while (true) {
            pruefen()
            val rest = ende - System.currentTimeMillis()
            val (k, b) = (if (rest > 0) daten.poll(rest, TimeUnit.MILLISECONDS) else null) ?: throw Fehler(fehler)
            pruefen()
            if (k < 0) throw Fehler("Die Verbindung zum Gerät ist abgebrochen.")
            if (passt(k, b)) return
        }
    }

    private fun schreiben(g: BluetoothGatt, c: BluetoothGattCharacteristic, wert: ByteArray) {
        val ohneAntwort = c.properties and BluetoothGattCharacteristic.PROPERTY_WRITE_NO_RESPONSE != 0
        val typ = if (ohneAntwort) BluetoothGattCharacteristic.WRITE_TYPE_NO_RESPONSE else BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT
        repeat(50) {
            pruefen()
            val angenommen = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                g.writeCharacteristic(c, wert, typ) == BluetoothStatusCodes.SUCCESS
            } else {
                @Suppress("DEPRECATION")
                run {
                    c.writeType = typ
                    c.setValue(wert)
                    g.writeCharacteristic(c)
                }
            }
            if (angenommen) {
                val e = warte(5_000, "Das Gerät nimmt keine Daten mehr an.") { it is Ereignis.Geschrieben } as Ereignis.Geschrieben
                if (!e.ok) throw Fehler("Senden an das Gerät fehlgeschlagen.")
                return
            }
            Thread.sleep(20) // Puffer voll – kurz warten
        }
        throw Fehler("Das Gerät nimmt keine Daten mehr an.")
    }

    private fun deskriptor(g: BluetoothGatt, d: BluetoothGattDescriptor) {
        val wert = BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE
        val angenommen = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            g.writeDescriptor(d, wert) == BluetoothStatusCodes.SUCCESS
        } else {
            @Suppress("DEPRECATION")
            run {
                d.setValue(wert)
                g.writeDescriptor(d)
            }
        }
        if (angenommen) runCatching { warte(5_000, "") { it is Ereignis.Deskriptor } }
    }

    private fun kanalVon(c: BluetoothGattCharacteristic): Int = Bsc300.DIENSTE.indexOf(c.service?.uuid.toString()) + 1

    private val rueckrufe = object : BluetoothGattCallback() {
        override fun onConnectionStateChange(g: BluetoothGatt, status: Int, neu: Int) {
            when (neu) {
                BluetoothProfile.STATE_CONNECTED -> ereignisse.offer(Ereignis.Verbunden(status == BluetoothGatt.GATT_SUCCESS))
                BluetoothProfile.STATE_DISCONNECTED -> {
                    ereignisse.offer(Ereignis.Getrennt(status))
                    daten.offer(-1 to ByteArray(0))
                }
            }
        }

        override fun onMtuChanged(g: BluetoothGatt, mtu: Int, status: Int) {
            ereignisse.offer(Ereignis.Mtu(mtu, status == BluetoothGatt.GATT_SUCCESS))
        }

        override fun onServicesDiscovered(g: BluetoothGatt, status: Int) {
            ereignisse.offer(Ereignis.Dienste(status == BluetoothGatt.GATT_SUCCESS))
        }

        override fun onDescriptorWrite(g: BluetoothGatt, d: BluetoothGattDescriptor, status: Int) {
            ereignisse.offer(Ereignis.Deskriptor(status == BluetoothGatt.GATT_SUCCESS))
        }

        override fun onCharacteristicWrite(g: BluetoothGatt, c: BluetoothGattCharacteristic, status: Int) {
            ereignisse.offer(Ereignis.Geschrieben(status == BluetoothGatt.GATT_SUCCESS))
        }

        // Ab Android 13 kommt der Wert mit; davor steht er in der Characteristic
        override fun onCharacteristicChanged(g: BluetoothGatt, c: BluetoothGattCharacteristic, wert: ByteArray) {
            daten.offer(kanalVon(c) to wert.copyOf())
        }

        @Deprecated("Bis Android 12")
        @Suppress("DEPRECATION")
        override fun onCharacteristicChanged(g: BluetoothGatt, c: BluetoothGattCharacteristic) {
            val wert = c.value ?: return
            daten.offer(kanalVon(c) to wert.copyOf())
        }
    }

    private fun schliessen() {
        val g = gatt ?: return
        gatt = null
        runCatching { g.disconnect() }
        runCatching { g.close() }
    }

    companion object {
        private val CCCD: UUID = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb")
        private val SUCHFEHLER = Any()
    }
}
