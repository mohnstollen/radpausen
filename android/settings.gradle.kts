// Android-App von Radpausen: eine WebView mit der Web-App (index.html aus dem Repository-Wurzelordner)
// plus Offline-Karten. Der Kern (PMTiles lesen) ist reines Kotlin und ohne Android-SDK testbar.
pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}
rootProject.name = "radpausen"
include(":app", ":kern")
