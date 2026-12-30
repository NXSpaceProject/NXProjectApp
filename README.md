# NXProjectApp

## Overview
NXProjectApp is a specialized mobile application built with React Native, designed to wirelessly control and monitor custom solid rocket motor hardware via Bluetooth Low Energy (BLE). It interfaces with the "NX" series static fire bench and flight computer to run static fire tests and monitor flight telemetry.

![Bench, live burn and test detail in the light theme, and the bench in the blue theme](screens/app-2.0.png)

## ⚠️ Safety
- **Do not use the original app (before 2.0) with StaticFire firmware 1.1.** That firmware keeps the last command it received and can run it again when the app reconnects. After a test, this can fire the igniter a second time. Until the bench runs firmware 1.2, cut its power after every test. App 2.0 avoids the problem on its side.
- **Do the first run without a motor or igniter.** Put an LED or a multimeter on pin 9. Check that it turns on when the countdown ends, that ABORT turns it off, and that it stays off after reconnecting.
- The bench accepts commands from any phone that connects to it, with no password. Connect the igniter last, once the area is clear.
- App 2.0 has been tested on an Android emulator with a virtual BT05 module. It has not been tested with the real hardware yet.

## Key Features

### 1. Static Fire Test Control
*   **Remote ignition:** checklist, hold to confirm, and a countdown that can be cancelled.
*   **Real-time data:** live thrust, peak thrust and thrust curve.
*   **Safety interlocks:**
    *   The ignition command is not sent if the link is down, if the load cell does not answer, or if it reads above +5 g or below −50 g.
    *   The ignition command is sent only once. ABORT is repeated until the device confirms it, and is queued if the link is down.
    *   With no thrust, the app aborts on its own after 15 seconds (configurable).
*   **Test history:** motor class, total impulse, average thrust, burn time and curve comparison. Exports CSV, and `.eng` files for OpenRocket.

### 2. Flight Computer Monitoring
*   **Flight state:** current phase of the flight.
*   **Telemetry:** 3-axis accelerometer data, and rail tilt before launch.

### 3. Settings
*   Light or Blue theme. The screen is always red while the igniter or the motor is live.
*   Spanish and English.
*   Simulated devices, to go through the whole app without hardware.
*   Serial console with everything sent and received.

## Compatible Hardware

| Device | Firmware |
| --- | --- |
| Static fire bench (Arduino Nano, HX711, BT05) | StaticFire 1.1 and 1.2 |
| Flight computer (Arduino Mega, BT05) | FlightComputer 0.1.1 |

The app looks for a BLE device named `BT05` and uses the same `NX+` serial protocol as the original app. The module does not need to be paired from the Android settings. Pick it from the list the first time; after that the app connects on its own.

## Build
Requires Node 22.11 or later, JDK 17 and the Android SDK (platform 37, NDK 28.2).

```sh
npm install
npm run android                            # development, with the phone connected over USB
cd android && ./gradlew assembleRelease    # APK in app/build/outputs/apk/release/
```

Release builds are signed with the React Native debug key. That is enough to install the APK by hand; publishing on Google Play needs your own key.

iOS is configured (Bluetooth permission and fonts) but has not been built yet.

## Tests

```sh
npm test
npm run typecheck
npm run lint
```

## Project Structure

| Folder | Contents |
| --- | --- |
| `src/protocol` | Messages and commands for both devices |
| `src/session` | Ignition, abort and reconnection rules |
| `src/ble` | Bluetooth |
| `src/sim` | Simulated devices |
| `src/analysis` | Impulse, motor class, CSV and `.eng` |
| `src/screens`, `src/ui` | Screens and components |

Typeface: Saira, under the [OFL license](assets/OFL.txt).
