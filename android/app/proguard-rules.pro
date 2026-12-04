# Die Web-App ruft diese Methoden über window.RadpausenAndroid auf
-keepclassmembers class io.github.mohnstollen.radpausen.Bruecke {
    @android.webkit.JavascriptInterface <methods>;
}
