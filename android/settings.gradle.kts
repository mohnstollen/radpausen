// Android-App von Radpausen: eine WebView mit der Web-App (index.html aus dem Repository-Wurzelordner)
// plus Offline-Karten. Der Kern (PMTiles lesen) ist reines Kotlin und ohne Android-SDK testbar.

// Maven Central lehnt die GitHub-Runner zeitweise ab (429 Too Many Requests) – deshalb zuerst der
// Spiegel von Google, Maven Central bleibt als Rückfall
val zentralSpiegel = "https://maven-central.storage-download.googleapis.com/maven2/"

pluginManagement {
    repositories {
        google()
        maven("https://maven-central.storage-download.googleapis.com/maven2/") // wie zentralSpiegel (pluginManagement läuft vorher)
        mavenCentral()
        gradlePluginPortal()
    }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        maven(zentralSpiegel)
        mavenCentral()
    }
}
rootProject.name = "radpausen"
include(":app", ":kern")
