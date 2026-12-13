import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// Versionsnummer kommt im Workflow aus der Laufnummer (-PversionCode=…), damit jede neue APK
// als Update installiert werden kann.
val versionNr = (findProperty("versionCode") as String?)?.toInt() ?: 1
// Hier liegen Ortsdaten (data/), das Kartenverzeichnis (karten.json) und bsc300.html
val webBasis = (findProperty("webBase") as String?) ?: "https://mohnstollen.github.io/radpausen/"
// Repository mit den App-Releases (app-1.<Nr>/radpausen.apk) für das Update in der App
val repo = (findProperty("repo") as String?) ?: "mohnstollen/radpausen"

// Signieren: Schlüssel aus Umgebungsvariablen (im Workflow aus den Repository-Secrets)
val schluessel = System.getenv("RP_KEYSTORE")?.let { file(it) }?.takeIf { it.isFile }

android {
    namespace = "io.github.mohnstollen.radpausen"
    compileSdk = 36

    defaultConfig {
        applicationId = "io.github.mohnstollen.radpausen"
        minSdk = 26
        targetSdk = 36
        versionCode = versionNr
        versionName = "1.$versionNr"
        buildConfigField("String", "WEB", "\"$webBasis\"")
        buildConfigField("String", "REPO", "\"$repo\"")
    }

    signingConfigs {
        if (schluessel != null) create("release") {
            storeFile = schluessel
            storePassword = System.getenv("RP_KEYSTORE_PASSWORD")
            keyAlias = System.getenv("RP_KEY_ALIAS")
            // Fehlt das Secret, setzt GitHub einen leeren Wert – dann gilt das Keystore-Passwort
            keyPassword = System.getenv("RP_KEY_PASSWORD")?.takeIf { it.isNotEmpty() } ?: System.getenv("RP_KEYSTORE_PASSWORD")
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            if (schluessel != null) signingConfig = signingConfigs.getByName("release")
        }
    }

    // aidl: Schnittstelle zum Routing-Dienst der App BRouter (src/main/aidl)
    buildFeatures { buildConfig = true; aidl = true }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    // Kacheln und Schriften liegen schon komprimiert vor
    androidResources { noCompress += listOf("pbf") }
}

kotlin {
    compilerOptions { jvmTarget.set(JvmTarget.JVM_17) }
}

/** Kopiert die Web-App (index.html, karten.js, vendor/ …) aus dem Repository in die Assets der APK. */
abstract class WebApp : DefaultTask() {
    @get:InputFiles @get:PathSensitive(PathSensitivity.RELATIVE)
    abstract val quellen: ConfigurableFileCollection

    @get:OutputDirectory
    abstract val ziel: DirectoryProperty

    @get:Inject
    abstract val dateien: FileSystemOperations

    @TaskAction
    fun kopieren() {
        dateien.sync {
            from(quellen)
            into(ziel)
        }
    }
}

val webApp = tasks.register<WebApp>("webApp") {
    quellen.from(fileTree(rootDir.resolve("..")) {
        include("index.html", "karten.js", "routing.js", "geraet.js", "cockpit.js", "update.js", "icon-192.png", "vendor/**") // dieselbe Liste in pages.yml („Neue App-Version veröffentlichen“)
    })
}

androidComponents {
    onVariants { variant ->
        variant.sources.assets?.addGeneratedSourceDirectory(webApp, WebApp::ziel)
    }
}

dependencies {
    implementation(project(":kern"))
    implementation("androidx.activity:activity-ktx:1.10.1")
    implementation("androidx.core:core-ktx:1.16.0")
    implementation("androidx.webkit:webkit:1.13.0")
}
