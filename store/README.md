# ThinkerSocial Android • Phase 6E.5

**Ready for phone verification. Play submission remains blocked.** Build 26 is a non-debuggable verification APK on the production backend. The signing identity is the existing local verification key. Install over the matching Phase 6E.4 build to keep app data. Actions taken after signing in affect the live service.

## Find the evidence

- [Build identity](verified-apk.json) records the exact APK, parent revision, package, SHA-256 and certificate.
- [Audit matrix](phase6-audit.csv) maps all 44 original findings to named checks, dispositions and remaining steps. “Mapped tests passed” means those assertions passed with controlled inputs. It does not certify every scenario against a live account.
- [English listing](store-listing.md) and [privacy review](privacy-policy.md) use the production package and live public links.
- The [icon](assets/icon.png) and [feature graphic](assets/feature.png) use the original Thinkers brand artwork. The [phone captures](assets/phone) show Home, Search and Profile from Phase 6, Create from Phase 6A, the inbox from Phase 6D and the conversation from Phase 6E on an API 37 emulator. They use the app's screens with fictional names, posts and messages supplied by an offline screenshot harness. No real account content was collected. The verification APK was built separately and checked for the absence of the harness.
- [Account deletion instructions](account-deletion.html) are an unpublished proposed page. The app opens a user-reviewed draft addressed to the email in the public policy. It has no automatic deletion endpoint.

## Repeat the checks

Use the project root in PowerShell 7 with Android SDK build tools available. With the same verification signing configuration, run the tests and build. Run the last command against the archived APK for exact artifact verification. Rebuilding can generate different bytes. Independently check the new signer, version, endpoints, UI and regression results before updating the recorded hash.

```powershell
npm ci
node .\node_modules\jest\bin\jest.js --runInBand
node .\node_modules\typescript\bin\tsc --noEmit
node .\node_modules\eslint\bin\eslint.js . --max-warnings 0
.\android\gradlew.bat -p android :app:assembleVerification
.\store\verify-package.ps1 -Apk .\android\app\build\outputs\apk\verification\app-verification.apk -CheckPublicPages
```

The verifier expects the full source checkout and ANDROID_HOME. Use -Sdk and -BuildTools to select the installed SDK and build tools. Omit -CheckPublicPages for offline artifact checks.

## Release decisions still open

1. Configure organization-controlled upload signing following [the signing guide](../android/SIGNING.md). Confirm the Play app-signing certificate and test upgrades from the intended distribution channel. Keep verification keys separate from store credentials.
2. Have the operator confirm how deletion requests are processed and how long records are retained. Approve the public instructions, host them on HTTPS and verify the request process without an app login. Enter the public URL in Play Console. [Google Play account deletion guidance](https://support.google.com/googleplay/android-developer/answer/13327111?hl=en)
3. Review the public policy, support mailbox, store imagery, Data safety declarations, audience, content rating and reviewer access. [Google Play preview asset guidance](https://support.google.com/googleplay/android-developer/answer/9866151?hl=en)
4. Run the remaining checks in the matrix with authorized accounts and representative physical devices. Include two-user messaging, live upload and refresh, background delivery, TalkBack, screen rotation, performance and session continuity.
5. Produce an organization-signed bundle for an internal Play test, repeat release checks on that distribution and review reported crashes before rollout. No Play upload or website deployment was performed.
