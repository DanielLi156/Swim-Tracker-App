# SwimTracker app

Phone app for SwimTracker, a waist-worn swim tracker (Stanford EE186 final project).
The STM32 records IMU data to flash during a swim. Afterwards the phone connects over
Bluetooth Low Energy (Nordic UART Service) to view the recorded sessions.

Opening a session downloads its recording and shows laps, stroke type, stroke counts,
distance and pace, all computed on the phone (see "Swim analysis").

Stack: Expo SDK 58 (React Native, TypeScript), expo-router, react-native-ble-plx,
expo-dev-client. iOS is the primary target; Android should also work.

---

Bluetooth needs the installed development build on a real phone. Expo Go, the browser and
the iOS Simulator can open the Scan screen but cannot connect to a tracker.

## Development workflow (Windows → GitHub → Mac → iPhone)

### Windows (daily)

```
npm install
npx expo start
```

Open SwimTracker on the iPhone (same Wi-Fi) and pick this PC's dev server.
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

## Swim analysis

Recordings are 100 Hz accelerometer and gyro. `src/analysis/analyze.ts`:

1. Finds swimming: 3 s windows (one per second) where the body is horizontal and moving.
2. Splits laps at wall turns (sustained pitch/yaw rotation above 125 deg/s).
3. Classifies each window's stroke with a logistic regression on 10 numbers (tilt, shaking,
   rhythm), then takes the vote over the lap.
4. Counts strokes: body-roll swings for freestyle/backstroke (each arm is one stroke),
   pitch dips for breaststroke/butterfly (each cycle is one stroke).

Distance is laps x pool length; the pool is set to 25 yd in `src/data/DeviceSessionSource.ts`.

To retrain after recording and labelling more swims:

```
pip install -r tools/requirements.txt
python tools/make_windows.py   # cut labelled recordings into windows
python tools/train.py          # held-out-swim accuracy, writes src/analysis/model.json
node tools/evaluate.cjs        # run the app's analysis against data/labels.csv
```

All training swims so far are from one swimmer with the tracker worn one way, so other
people or placements may be less accurate.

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
src/analysis/                 swim analysis and the trained model
src/data/
  types.ts                    Session, Lap, SessionDetail, ImuData, SessionSummary
  SessionSource.ts            interface + getSessionSource()/setSessionSource()
  DeviceSessionSource.ts      real sessions from the connected tracker
  metrics.ts                  stroke rate, distance per stroke, summary
src/ui/                       theme, stroke tags, chart, shared components
```
