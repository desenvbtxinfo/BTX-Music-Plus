plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}
android {
    namespace = "com.btx.music"
    compileSdk = 35
    defaultConfig {
        applicationId = "com.btx.musicplus"
        minSdk = 29
        targetSdk = 33
        versionCode = 15
        versionName = "2.4"
        ndk { abiFilters += listOf("arm64-v8a", "armeabi-v7a") }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    packaging { jniLibs { useLegacyPackaging = true } }
}
dependencies {
    val ytdl = "0.18.1"
    implementation("io.github.junkfood02.youtubedl-android:library:$ytdl")
    implementation("io.github.junkfood02.youtubedl-android:ffmpeg:$ytdl")
    testImplementation("junit:junit:4.13.2")
    // O org.json do Android não funciona nos testes fora do aparelho.
    testImplementation("org.json:json:20240303")
}
