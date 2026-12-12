pluginManagement {
    repositories {
        google()
        if (providers.environmentVariable("WALLET_CENTRAL_ENDPOINT").orNull == "canonical") {
            maven { url = uri("https://repo1.maven.org/maven2") }
        } else {
            mavenCentral()
        }
        gradlePluginPortal()
    }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        if (providers.environmentVariable("WALLET_CENTRAL_ENDPOINT").orNull == "canonical") {
            maven { url = uri("https://repo1.maven.org/maven2") }
        } else {
            mavenCentral()
        }
    }
}
rootProject.name = "MyWalletAndroid"
include(":app")
