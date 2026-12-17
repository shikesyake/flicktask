plugins {
    id("com.android.application")
}

// Trusted Web Activity: the installed app opens the deployed site full screen in
// Chrome's engine, so the Android app and the website are one codebase and
// Google sign-in works exactly as on the web.

val siteHost: String = (project.findProperty("siteHost") as String?) ?: "flicktask.shike4419.workers.dev"
val keystorePath: String? = System.getenv("ANDROID_KEYSTORE_PATH")

android {
    namespace = "io.github.shikesyake.flicktask"
    compileSdk = 35

    defaultConfig {
        applicationId = "io.github.shikesyake.flicktask"
        minSdk = 24
        targetSdk = 35
        versionCode = (System.getenv("VERSION_CODE") ?: "1").toInt()
        versionName = System.getenv("VERSION_NAME") ?: "1.0.0"
        manifestPlaceholders["siteHost"] = siteHost
        manifestPlaceholders["launchUrl"] = "https://$siteHost/"
    }

    signingConfigs {
        if (keystorePath != null) {
            create("release") {
                storeFile = file(keystorePath)
                storePassword = System.getenv("ANDROID_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("ANDROID_KEY_ALIAS")
                keyPassword = System.getenv("ANDROID_KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            if (keystorePath != null) signingConfig = signingConfigs.getByName("release")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    implementation("com.google.androidbrowserhelper:androidbrowserhelper:2.6.2")
}
