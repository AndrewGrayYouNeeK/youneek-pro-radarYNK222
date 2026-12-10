# Release steps (Mac)

Do these steps on your Mac. This file gets a build into TestFlight and Play internal testing. It does not submit or publish the app. Stop after the upload unless you have decided to submit.

Back up `~/youneek-keys` first. Never put the keystore, passwords, or API tokens in the repo or in chat.

- iOS bundle ID: `com.base69facdfe1fbc3700e00a8387.app` (do not change it)
- Android application ID: `com.youneek.proradar`
- Team ID: `4NJ8T765L2`
- Price: iOS one-time $9.99. Play is a paid app; use $9.99 to match iOS unless you choose another amount.
- Version: marketing / `versionName` is `1.0`. iOS build number and Android `versionCode` are `2`. Raise both for every later upload.
- Privacy policy: https://youneekproradar.com/privacy
- Support: https://youneekproradar.com/support
- Support email: andrewgray@youneek.xyz

Listing copy and privacy answers: `docs/APP_STORE_LISTING.md` and `docs/APP_STORE.md`.

## 1. Update the code

```bash
cd /path/to/youneek-pro-radarYNK222
git pull
npm ci
npm run build
```

## 2. Turn on Apple capabilities (once)

1. Open https://developer.apple.com/account/resources/identifiers/list
2. Open the App ID `com.base69facdfe1fbc3700e00a8387.app`
3. Enable **Push Notifications** and **Time Sensitive Notifications**
4. Save. Xcode refreshes the profile on the next archive.

## 3. iOS: archive and upload

```bash
npx cap sync ios
npx cap open ios
```

1. In Xcode, select the **App** target.
2. Signing & Capabilities: Team **4NJ8T765L2**, Automatic signing. Confirm the bundle ID is `com.base69facdfe1fbc3700e00a8387.app`.
3. Destination: **Any iOS Device (arm64)**.
4. Product → **Archive**.
5. Window → Organizer → select the archive → **Distribute App** → **App Store Connect** → **Upload**.
6. Let Xcode manage signing. Wait until the build appears under TestFlight (processing can take 10–30 minutes).
7. Export compliance: this build sets `ITSAppUsesNonExemptEncryption` to false (HTTPS only). Confirm that still matches the app, then answer No to non-exempt encryption.

`App.entitlements` keeps `aps-environment` as `development` for on-device debugging. The App Store export rewrites it to production.

### If the App Store Connect listing is still there (Apple ID 6766993130)

1. App Store Connect → the existing YouNeeK Pro Radar app.
2. Select the new build. Set the price to the $9.99 one-time tier if it is not already.
3. Privacy policy URL: https://youneekproradar.com/privacy
4. Support URL: https://youneekproradar.com/support
5. Fill in privacy labels from `docs/APP_STORE.md`.
6. Add screenshots when you have them (Connect lists the required sizes).
7. Do not click Submit for Review until you are ready.

### If the App Store Connect listing was deleted

The bundle ID and WeatherKit access were kept. Create a new app with the **same** bundle ID. Do not invent a new one.

1. App Store Connect → My Apps → New App.
2. Platform: iOS. Bundle ID: `com.base69facdfe1fbc3700e00a8387.app`.
3. Name: YouNeeK Pro Radar. If that exact name is still reserved from the old record, Apple may make you wait, or use a close listing name until the old name is released. The name on the Home Screen stays YouNeeK Pro Radar.
4. SKU: something stable such as `youneek-pro-radar`.
5. Pricing and Availability: one-time $9.99. No subscriptions and no in-app purchases.
6. Privacy policy URL: https://youneekproradar.com/privacy. Support URL: https://youneekproradar.com/support.
7. Fill in privacy labels from `docs/APP_STORE.md`.
8. Upload the build from Xcode as in the steps above, then add screenshots.
9. Do not click Submit for Review until you are ready.

## 4. Android: signed bundle and internal testing

Create `~/youneek-keys/keystore.properties` if it is not already there (this file stays on your Mac):

```
storeFile=YOUR_KEYSTORE_FILENAME.jks
storePassword=...
keyAlias=...
keyPassword=...
```

`storeFile` can be a filename inside `~/youneek-keys`, or an absolute path. Back up that folder before you continue.

```bash
npm run build:android
cd android
./gradlew bundleRelease
```

The signed bundle is `android/app/build/outputs/bundle/release/app-release.aab` (`versionCode` 2, `versionName` 1.0). Or in Android Studio: open `android/`, then Build → Generate Signed App Bundle → release, and point it at the keystore in `~/youneek-keys`.

Replace any older `YouNeeK-Pro-Radar-1.0.aab` on your Desktop (that file is `versionCode` 1 and cannot be reused).

1. Play Console → YouNeeK Pro Radar (`com.youneek.proradar`) → Test and release → Internal testing → Create release → upload the new `.aab`.
2. App content → Data safety: fill the form from the Play answers in `docs/APP_STORE.md`. No ads, no advertising ID. Privacy policy: https://youneekproradar.com/privacy.
3. Set the app as paid (typically $9.99 to match iOS) if the price is not already set.
4. Do not promote the release to production until you are ready.

`android/app/google-services.json` is not in the repo. Android warning pushes need that file in a later change. The rest of the app still builds and runs without it.

## 5. After the stores are live

Put the store links on the landing page (`APP_DOWNLOAD_URL`). The App Store URL is `https://apps.apple.com/app/id6766993130` only if that record still exists; a new listing gets a new ID. Publish the links only after the apps are live.
