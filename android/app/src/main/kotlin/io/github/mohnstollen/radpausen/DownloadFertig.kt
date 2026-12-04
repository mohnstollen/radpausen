package io.github.mohnstollen.radpausen

import android.app.DownloadManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** Meldung des DownloadManagers: eine Karte ist fertig geladen – prüfen und ablegen, auch ohne laufende App. */
class DownloadFertig : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != DownloadManager.ACTION_DOWNLOAD_COMPLETE) return
        val ende = goAsync()
        Karten.von(context).abschliessen { ende.finish() }
    }
}
