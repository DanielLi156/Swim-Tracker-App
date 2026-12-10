# SwimTracker app

Phone app for SwimTracker, a waist-worn swim tracker (Stanford EE186 final project).
The STM32 records IMU data to flash during a swim. Afterwards the phone connects over
Bluetooth Low Energy (Nordic UART Service) to view the recorded sessions.

**What is real and what is not (yet):**

- Real, from the tracker: the session list, each session's duration (sample count /
  100 Hz), and the raw accelerometer/gyro recording (shown as charts).
- Placeholder: distance, laps, stroke type, stroke counts and pace. They are invented
  from the real duration in `src/data/placeholderAnalysis.ts` until swim analysis exists.

Stack: Expo SDK 58 (React Native, TypeScript), expo-router, react-native-ble-plx,
expo-dev-client. iOS is the primary target; Android should also work.

---

## Where it runs

| Where | Bluetooth | How |
|---|---|---|
| Expo Go on iPhone | Mock only | `npx expo start --go`, scan QR with the Camera app |
| Web browser | Mock only | `npx expo start --web` |
| iOS Simulator (dev build) | Mock only (Simulator has no Bluetooth) | turn on the Mock mode switch |
| iPhone with the dev build | **Real** | built once on the Mac, then loads JS from any dev server |

When the BLE native module is missing (Expo Go, web) the app switches to mock mode by
itself and shows "Mock mode: no Bluetooth in this build".

## Development workflow (Windows → GitHub → Mac → iPhone)

### Windows (daily)

```
npm install
npx expo start --go
```

- Scan the QR code with the iPhone Camera app to open it in **Expo Go** (mock mode).
  Expo Go must support SDK 58 (update it from the App Store if it complains).
- Or press `w` (or run `npx expo start --web`) to open it in the **web browser**.
- Plain `npx expo start` targets the development build; press `s` in the terminal to
  switch to Expo Go.

Before committing: `npm run typecheck`.

### Mac (first time)

1. Install **Xcode** from the App Store and open it once to accept the license.
2. Install **Node.js** (LTS) and **CocoaPods**: `brew install cocoapods`.
3. Add a free Apple ID in **Xcode → Settings → Accounts**.
4. Get the code and install packages:
   ```
   git clone <repo-url>
   cd <repo>
   npm install
   ```
5. Plug in the iPhone, tap **Trust** on the phone, and enable **Developer Mode**
   (iPhone Settings → Privacy & Security → Developer Mode, then restart).
6. Build and install:
   ```
   npx expo run:ios --device
   ```
   This generates `ios/` (Continuous Native Generation; never edit it by hand, it is
   git-ignored) and installs the SwimTracker development build on the phone.

- **If signing fails on the first build:** open `ios/*.xcworkspace` in Xcode → select the
  SwimTracker app target → **Signing & Capabilities** → choose your Apple ID team, then
  rerun `npx expo run:ios --device`. If the bundle ID is taken, change
  `ios.bundleIdentifier` in `app.json` (currently `com.danielli156.swimtracker`).
- **If the iPhone says "Untrusted Developer":** iPhone Settings → General →
  VPN & Device Management → your Apple ID → **Trust**.

### Back on Windows with real Bluetooth

1. With the dev build installed on the iPhone, run on Windows:
   ```
   npx expo start
   ```
2. Keep the PC and iPhone on the **same Wi-Fi**.
3. Open **SwimTracker** on the iPhone and pick the PC's dev server from the list (or scan
   the QR code with the Camera app).

JavaScript changes reload instantly, with real BLE. If the phone can't find the server
(e.g. campus Wi-Fi blocks device-to-device traffic), use `npx expo start --tunnel`.

### When the Mac rebuild is needed

- After adding or changing any library with native code.
- After changing native config or permissions in `app.json` (plugins, `infoPlist`,
  bundle ID, name, icon).

On the Mac: `git pull` → `npm install` → `npx expo run:ios --device`.

A free Apple ID signs the app for **7 days only**. **Rebuild before the demo**
(Dec 11, 2026), ideally the day before.

Pure JS/TS changes (screens, data, BLE logic) never need a rebuild.

### Alternative: EAS Build (cloud, no Mac)

Requires a paid Apple Developer account for installing on a physical iPhone.

```
npx eas-cli@latest login
npx eas-cli@latest device:create          # register the iPhone (once)
npx eas-cli@latest build --profile development --platform ios
```

Install the build from the link EAS prints, then use `npx expo start` as above.
`--profile development-simulator` makes a Simulator build instead (free account is fine).

## Mock mode

Mock mode shows a fake "SwimTracker" device that connects instantly, backed by a fake
firmware that answers `LIST`/`GET` with three synthetic sessions, so the whole app
(including downloads) can be demoed without hardware.

- **Toggle:** the **Mock mode** switch at the bottom of the Scan screen, or
  **long-press the "SwimTracker" title** (about 1 s).
- Forced on in Expo Go and on web (no BLE native module).
- In mock mode, **long-press the device card** on the Sessions screen to simulate a
  dropped connection (shows the "connection lost" banner).

## BLE behaviour

- Service: Nordic UART `6E400001-B5A3-F393-E0A9-E50E24DCCA9E`
  (RX `6E400002-…` phone writes, TX `6E400003-…` phone subscribes).
- iOS: scan is filtered by the NUS service UUID (device names can be cached or missing
  on iOS). Android: unfiltered scan, matched by name `SwimTracker` or the NUS UUID.
- Scans for 10 s. Device ids are UUIDs on iOS (no MAC address), MACs on Android.
- On connect: discover services, check NUS, RX and TX exist (error if not), subscribe to TX.
  MTU 247 is requested on Android only; iOS negotiates it automatically.
- Clear messages for Bluetooth off, not authorized, and unsupported (Simulator).
- Foreground only, no background BLE.

## Device protocol

The XIAO forwards RX writes to the STM32 UART (115200 baud) and sends UART output back as
20-byte TX notifications. The app speaks the STM32 firmware's text commands
(`src/device/DeviceLink.ts`):

| Command | Reply |
|---|---|
| `PING` | `PONG` |
| `LIST` | `SESSIONS <n>`, one `S <index> <sampleCount>` line per session, `END` |
| `GET <index> <offset> <len>` | `DATA <index> <offset> <len>`, `<len>` raw bytes, `CRC <8 hex>` |
| error | `ERR <reason>` (e.g. `ERR recording`) |

`GET` returns at most 1024 bytes, so a session is downloaded in 1 KB chunks. Each chunk's
CRC-32 is checked, and a bad or missing chunk is retried up to 3 times. A sample is 12 bytes:
six little-endian int16 values (ax ay az gx gy gz), scaled by 4096 LSB/g and 16.4 LSB/(deg/s).

Downloads take a while (raw data is 1.2 KB per second of swimming, and the UART link tops
out around 11 KB/s), so the detail screen shows progress and keeps downloaded sessions in
memory until the app closes. Leaving the screen cancels the download. Downloads fail with
a clear message while the tracker is recording.

## Downloading sessions to a PC (for training)

`tools/download_sessions.py` downloads sessions over Bluetooth straight to the PC, using
the same `LIST`/`GET` commands as the app. Disconnect the phone app first (the tracker
takes one connection at a time).

```
pip install -r tools/requirements.txt
python tools/download_sessions.py --list   # what is on the tracker
python tools/download_sessions.py          # download everything not saved yet
```

Files go to `data/raw/`: `session_NN.csv` (t_s, ax_g, ay_g, az_g, gx_dps, gy_dps,
gz_dps at 100 Hz), `session_NN.bin` (exact device bytes) and `sessions.csv`. New
sessions are added to `data/labels.csv`: fill in the stroke, laps and pool length
for each one. Session numbers restart after an `ERASE`, so move `data/` aside before
erasing the tracker.

## Code layout

```
app/                          screens (expo-router)
  _layout.tsx                 stack navigator + theme
  index.tsx                   Scan screen
  sessions/index.tsx          Sessions list
  sessions/[id].tsx           Session detail
src/ble/
  BleManager.ts               scan, connect, disconnect, connection state (screens use this)
  useBle.ts                   React hook for BleManager state
  types.ts                    UUIDs, BleTransport interface
  RealBle.ts                  react-native-ble-plx transport (loaded lazily)
  loadRealBle.ts / .web.ts    detects whether the native module exists
src/device/
  DeviceLink.ts               PING / LIST / GET protocol, chunked download with CRC check
  imu.ts                      sample format and decoding
  bytes.ts                    base64, CRC-32, byte queue
src/mock/
  MockBle.ts                  fake transport
  MockFirmware.ts             answers LIST/GET like the STM32, with synthetic IMU data
src/data/
  types.ts                    Session, Lap, SessionDetail, ImuData, SessionSummary
  SessionSource.ts            interface + getSessionSource()/setSessionSource()
  DeviceSessionSource.ts      real sessions from the connected tracker
  placeholderAnalysis.ts      MADE-UP laps/strokes/distance (replace with real analysis)
  metrics.ts                  stroke rate, distance per stroke, summary
src/ui/                       theme, stroke tags, chart, shared components
```

### Adding real swim analysis later

Replace the body of `placeholderAnalysis.ts` (or have `DeviceSessionSource.getSessionDetail`
download the IMU data and analyse it). The screens don't change: they only call
`getSessionSource()`.
