# ThinkerSocial Android signing

## Verification on a phone

Use `gradlew.bat :app:assembleVerification` from the android folder. This build bundles the JavaScript, runs without Metro, uses the configured production backend and uses the existing local test key at `app/debug.keystore`. Keep that key outside Git. Install an update only after checking the package and signing certificate against the previous test APK.

## Signed release

Use the organization's existing release or upload keystore. Provide the following variables in the build environment or the user-level Gradle properties file outside this repository.

- `THINKERSOCIAL_RELEASE_STORE_FILE` holds the absolute keystore path.
- `THINKERSOCIAL_RELEASE_STORE_PASSWORD` unlocks the keystore.
- `THINKERSOCIAL_RELEASE_KEY_ALIAS` identifies the signing key.
- `THINKERSOCIAL_RELEASE_KEY_PASSWORD` unlocks the key.

Run `gradlew.bat :app:bundleRelease` or `gradlew.bat :app:assembleRelease`. Use the configured Gradle signing process. Do not pass Android Studio signing overrides. Missing credentials and Android debug keys block release builds. Confirm the final certificate against the approved signing identity before distribution.

The verification build and a store build have the same package ID. Android requires a compatible signing identity for in-place updates. Keep the test and store distribution paths separate.
