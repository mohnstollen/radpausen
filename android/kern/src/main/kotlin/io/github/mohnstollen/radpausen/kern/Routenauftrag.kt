package io.github.mohnstollen.radpausen.kern

/**
 * Routenplanung mit der App BRouter: ein geprüfter Auftrag aus der Web-App (routing.js) und die
 * Einordnung der Antwort. Die Verbindung zum Dienst selbst steht in app/…/Routing.kt.
 *
 * @param profil   Profil von BRouter ohne .brf (trekking, fastbike, gravel, mtb …)
 * @param optionen Schalter des Profils, z. B. stick_to_cycleroutes=1. BRouter setzt sie als
 *                 Zahlen vor die erste `assign`-Zeile der Variable (true/false versteht es dort nicht).
 * @param profilText eigene Profildatei (.brf) – geht als „remoteProfile“ an BRouter, statt [profil]
 */
class Routenauftrag(
    val id: String,
    val lats: DoubleArray,
    val lons: DoubleArray,
    val profil: String,
    val optionen: Map<String, Double>,
    val profilText: String? = null,
) {
    /** Für den Parameter „extraParams“ von BRouter: name=wert&name=wert */
    fun extraParams(): String = optionen.entries.joinToString("&") { (k, v) -> "$k=${zahl(v)}" }

    companion object {
        const val MAX_PUNKTE = 50
        const val MAX_PROFILTEXT = 200_000
        private val ID = Regex("[A-Za-z0-9_-]{1,40}")
        private val PROFIL = Regex("[a-z0-9][a-z0-9_-]{0,40}")
        private val VARIABLE = Regex("[A-Za-z_][A-Za-z0-9_]{0,40}")

        /** Prüft die Angaben; bei Unsinn IllegalArgumentException mit Text für die Oberfläche. */
        fun pruefen(
            id: String,
            punkte: List<Pair<Double, Double>>,
            profil: String,
            optionen: Map<String, Double>,
            profilText: String? = null,
        ): Routenauftrag {
            require(ID.matches(id)) { "Ungültiger Auftrag" }
            require(punkte.size in 2..MAX_PUNKTE) { "Für eine Route braucht es 2 bis $MAX_PUNKTE Punkte" }
            require(punkte.all { (lat, lon) -> lat in -90.0..90.0 && lon in -180.0..180.0 }) { "Ungültige Koordinaten" }
            // Der Profilname wird bei BRouter zu einem Dateipfad – nur einfache Namen zulassen
            require(PROFIL.matches(profil)) { "Ungültiges Profil" }
            require(optionen.size <= 30 && optionen.all { (k, v) -> VARIABLE.matches(k) && v.isFinite() }) { "Ungültige Optionen" }
            // Eine BRouter-Profildatei beginnt mit dem Abschnitt „---context:global“
            require(profilText == null || (profilText.length <= MAX_PROFILTEXT && profilText.contains("---context:global"))) {
                "Ungültige Profildatei"
            }
            return Routenauftrag(
                id, punkte.map { it.first }.toDoubleArray(), punkte.map { it.second }.toDoubleArray(), profil, optionen, profilText,
            )
        }

        /** 1.0 → "1", 0.1 → "0.1" */
        fun zahl(v: Double): String = if (v == Math.rint(v) && Math.abs(v) < 1e15) v.toLong().toString() else v.toString()
    }
}

/** Antwort von getTrackFromParams: der Track als GPX oder ein Fehlertext von BRouter. */
sealed class Routenergebnis {
    data class Gpx(val text: String) : Routenergebnis()
    data class Fehler(val text: String) : Routenergebnis()

    companion object {
        /** BRouter liefert Fehler als einfachen Text, eine Route als GPX (beginnt mit „<“). */
        fun aus(antwort: String?): Routenergebnis {
            val t = antwort?.trim().orEmpty()
            return when {
                t.isEmpty() -> Fehler("BRouter hat keine Route geliefert")
                t.startsWith("<") && t.contains("<gpx") -> Gpx(t)
                else -> Fehler(t)
            }
        }
    }
}
