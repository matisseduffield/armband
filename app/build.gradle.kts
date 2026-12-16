import java.util.Properties

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
}

android {
    namespace = "com.matisseduffield.sidekick"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.matisseduffield.sidekick"
        minSdk = 27
        targetSdk = 36
        // CI sets these from the release tag (VERSION_NAME / VERSION_CODE), so
        // the build's version always matches the tag it ships under.
        versionCode = (System.getenv("VERSION_CODE") ?: "10000").toInt()
        versionName = System.getenv("VERSION_NAME") ?: "1.0.0"
        // Test builds (test-apk.yml sets TEST_BUILD=1) fetch and install their own
        // newer builds (SelfUpdate.kt). The Google Play build never does.
        buildConfigField("boolean", "SELF_UPDATE", (System.getenv("TEST_BUILD") == "1").toString())
    }

    // The app is the web page in ../web, bundled as app assets so the website
    // and the phone app always run the same files.
    sourceSets["main"].assets.srcDirs("../web")

    signingConfigs {
        create("release") {
            // Local builds: untracked keystore.properties next to the repo root.
            // CI: KEYSTORE_* environment variables fed from GitHub secrets.
            val propsFile = rootProject.file("keystore.properties")
            if (propsFile.exists()) {
                val props = Properties().apply { propsFile.inputStream().use { load(it) } }
                storeFile = rootProject.file(props.getProperty("storeFile"))
                storePassword = props.getProperty("storePassword")
                keyAlias = props.getProperty("keyAlias")
                keyPassword = props.getProperty("keyPassword")
            } else {
                val ksPath = System.getenv("KEYSTORE_PATH")
                if (ksPath != null) {
                    storeFile = File(ksPath)
                    storePassword = System.getenv("KEYSTORE_PASSWORD")
                    keyAlias = System.getenv("KEY_ALIAS")
                    keyPassword = System.getenv("KEY_PASSWORD")
                }
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro",
            )
            signingConfig = signingConfigs.getByName("release")
        }
    }
    // The install permission and the update receivers exist in test builds only.
    if (System.getenv("TEST_BUILD") == "1") {
        sourceSets["release"].manifest.srcFile("src/selfupdate/AndroidManifest.xml")
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
    buildFeatures {
        buildConfig = true
    }
}

dependencies {
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.activity.ktx)
    implementation(libs.androidx.webkit)
}
