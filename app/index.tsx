import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { bleManager, messageForState } from '../src/ble/BleManager';
import type { ScannedDevice } from '../src/ble/types';
import { useBle } from '../src/ble/useBle';
import { MockBanner } from '../src/ui/ConnectionBanner';
import { Banner, Button } from '../src/ui/components';
import { rssiLabel } from '../src/ui/format';
import { radius, space, useTheme } from '../src/ui/theme';

const SCAN_MS = 10_000;

const errorMessage = (e: unknown) => (e instanceof Error ? e.message : String(e));

export default function ScanScreen() {
  const t = useTheme();
  const ble = useBle();
  const [devices, setDevices] = useState<ScannedDevice[]>([]);
  const [scanning, setScanning] = useState(false);
  const [hasScanned, setHasScanned] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [connectingId, setConnectingId] = useState<string | null>(null);
  const [connectError, setConnectError] = useState<{ device: ScannedDevice; message: string } | null>(null);

  // Coming back to this screen (Disconnect, back gesture, banner) always ends the connection.
  useFocusEffect(
    useCallback(() => {
      if (bleManager.getSnapshot().connection !== 'disconnected') bleManager.disconnect();
      return () => bleManager.stopScan();
    }, []),
  );

  const resetResults = () => {
    setDevices([]);
    setHasScanned(false);
    setScanError(null);
    setConnectError(null);
  };

  const scan = async () => {
    if (scanning) {
      bleManager.stopScan();
      return;
    }
    setDevices([]);
    setScanError(null);
    setConnectError(null);
    setHasScanned(true);
    setScanning(true);
    try {
      await bleManager.scan(SCAN_MS, (d) =>
        setDevices((prev) => {
          const i = prev.findIndex((p) => p.id === d.id);
          if (i < 0) return [...prev, d];
          const next = prev.slice();
          next[i] = d;
          return next;
        }),
      );
    } catch (e) {
      setScanError(errorMessage(e));
    } finally {
      setScanning(false);
    }
  };

  const connect = async (device: ScannedDevice) => {
    bleManager.stopScan();
    setConnectError(null);
    setConnectingId(device.id);
    try {
      await bleManager.connect(device.id);
      router.push('/sessions');
    } catch (e) {
      setConnectError({ device, message: errorMessage(e) });
    } finally {
      setConnectingId(null);
    }
  };

  const toggleMock = async (on: boolean) => {
    bleManager.stopScan();
    resetResults();
    await bleManager.setMockMode(on);
  };

  const stateProblem =
    !ble.mockMode && ['poweredOff', 'unauthorized', 'unsupported'].includes(ble.btState)
      ? messageForState(ble.btState)
      : null;

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: t.bg }]} edges={['top', 'bottom']}>
      <Pressable
        onLongPress={() => ble.nativeAvailable && toggleMock(!ble.mockMode)}
        delayLongPress={800}
        accessibilityHint="Long-press to toggle mock mode"
      >
        <Text style={[styles.title, { color: t.text }]}>SwimTracker</Text>
      </Pressable>
      <Text style={[styles.subtitle, { color: t.textMuted }]}>
        Turn on your tracker, then scan to connect.
      </Text>

      <View style={styles.stack}>
        <MockBanner />
        {stateProblem && <Banner kind="error" message={stateProblem} />}
        {scanError && scanError !== stateProblem && <Banner kind="error" message={scanError} />}
        {connectError && (
          <Banner
            kind="error"
            message={connectError.message}
            actionTitle="Retry"
            onAction={() => connect(connectError.device)}
          />
        )}
      </View>

      <Button
        title={scanning ? 'Stop scanning' : 'Scan'}
        onPress={scan}
        loading={scanning}
        disabled={connectingId != null}
        style={{ marginTop: space.lg }}
      />

      <FlatList
        style={{ marginTop: space.lg }}
        contentContainerStyle={{ gap: space.md, flexGrow: 1 }}
        data={devices}
        keyExtractor={(d) => d.id}
        renderItem={({ item }) => (
          <DeviceRow
            device={item}
            connecting={connectingId === item.id}
            disabled={connectingId != null}
            onPress={() => connect(item)}
          />
        )}
        ListEmptyComponent={
          <View style={styles.empty}>
            {scanning ? (
              <>
                <ActivityIndicator size="large" color={t.primary} />
                <Text style={[styles.emptyText, { color: t.textMuted }]}>Looking for SwimTracker…</Text>
              </>
            ) : hasScanned && !scanError ? (
              <Text style={[styles.emptyText, { color: t.text }]}>
                No SwimTracker found.{'\n'}Make sure it is powered on and close to the phone, then scan again.
              </Text>
            ) : null}
          </View>
        }
      />

      <View style={[styles.mockRow, { borderColor: t.border }]}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.mockLabel, { color: t.text }]}>Mock mode</Text>
          <Text style={{ color: t.textMuted, fontSize: 13 }}>
            {ble.nativeAvailable ? 'Fake device for demos without hardware' : 'Always on: no Bluetooth in this build'}
          </Text>
        </View>
        <Switch
          value={ble.mockMode}
          onValueChange={toggleMock}
          disabled={!ble.nativeAvailable || connectingId != null}
          accessibilityLabel="Mock mode"
        />
      </View>
    </SafeAreaView>
  );
}

function DeviceRow({
  device,
  connecting,
  disabled,
  onPress,
}: {
  device: ScannedDevice;
  connecting: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Connect to ${device.name}`}
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.device,
        { backgroundColor: t.card, borderColor: connecting ? t.primary : t.border },
        pressed && { opacity: 0.7 },
      ]}
    >
      <View style={{ flex: 1 }}>
        <Text style={[styles.deviceName, { color: t.text }]}>{device.name}</Text>
        <Text style={{ color: t.textMuted, fontSize: 15 }}>{rssiLabel(device.rssi)}</Text>
      </View>
      {connecting ? (
        <View style={styles.connecting}>
          <ActivityIndicator color={t.primary} />
          <Text style={[styles.connectText, { color: t.primary }]}>Connecting...</Text>
        </View>
      ) : (
        <Text style={[styles.connectText, { color: t.primary }]}>Connect ›</Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, paddingHorizontal: space.lg },
  title: { fontSize: 36, fontWeight: '900', marginTop: space.lg },
  subtitle: { fontSize: 16, marginTop: space.xs, marginBottom: space.md },
  stack: { gap: space.sm },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.md, padding: space.xl },
  emptyText: { fontSize: 17, textAlign: 'center', lineHeight: 24 },
  device: {
    minHeight: 72,
    borderWidth: 2,
    borderRadius: radius,
    padding: space.lg,
    flexDirection: 'row',
    alignItems: 'center',
  },
  deviceName: { fontSize: 20, fontWeight: '800' },
  connecting: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  connectText: { fontSize: 17, fontWeight: '700' },
  mockRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderTopWidth: 1,
    paddingVertical: space.md,
    gap: space.md,
  },
  mockLabel: { fontSize: 16, fontWeight: '700' },
});
