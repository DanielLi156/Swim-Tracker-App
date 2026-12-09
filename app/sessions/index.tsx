import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { bleManager } from '../../src/ble/BleManager';
import { useBle } from '../../src/ble/useBle';
import { getSessionSource } from '../../src/data/SessionSource';
import type { Session } from '../../src/data/types';
import { BleLogPanel } from '../../src/ui/BleLogPanel';
import { ConnectionBanner, MockBanner } from '../../src/ui/ConnectionBanner';
import { Banner, Button } from '../../src/ui/components';
import { formatDistance, formatDuration } from '../../src/ui/format';
import { StrokeTag } from '../../src/ui/StrokeTag';
import { radius, space, useTheme } from '../../src/ui/theme';

export default function SessionsScreen() {
  const t = useTheme();
  const ble = useBle();
  const [sessions, setSessions] = useState<Session[] | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setSessions(await getSessionSource().listSessions());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  // Scan screen disconnects when it regains focus.
  const disconnect = () => router.dismissTo('/');

  const header = (
    <View style={{ gap: space.sm, marginBottom: space.md }}>
      <Pressable
        // Mock mode only: long-press to simulate the device dropping the link.
        onLongPress={() => bleManager.simulateDrop()}
        delayLongPress={1000}
        style={[styles.deviceCard, { backgroundColor: t.card, borderColor: t.border }]}
      >
        <View style={{ flex: 1 }}>
          <Text style={[styles.deviceName, { color: t.text }]}>{ble.device?.name ?? 'No device'}</Text>
          <Text style={{ color: ble.connection === 'connected' ? t.primary : t.danger, fontWeight: '700', fontSize: 15 }}>
            {ble.connection === 'connected' ? '● Connected' : '● Not connected'}
          </Text>
        </View>
        <Button title="Disconnect" variant="secondary" onPress={disconnect} />
      </Pressable>
      <ConnectionBanner />
      {!ble.device && ble.connection === 'disconnected' && (
        <Banner kind="error" message="Not connected to a SwimTracker." actionTitle="Back to scan" onAction={disconnect} />
      )}
      <MockBanner />
      {error && <Banner kind="error" message={error} actionTitle="Retry" onAction={load} />}
      {sessions && sessions.length > 0 && (
        <Text style={{ color: t.textMuted, fontSize: 13 }}>
          Sessions and durations are read from the tracker. Distance and stroke are placeholders for now.
        </Text>
      )}
    </View>
  );

  return (
    <FlatList
      style={{ backgroundColor: t.bg }}
      contentContainerStyle={{ padding: space.lg, gap: space.md, flexGrow: 1 }}
      data={sessions ?? []}
      keyExtractor={(s) => String(s.id)}
      ListHeaderComponent={header}
      ListFooterComponent={<View style={{ marginTop: space.md }}><BleLogPanel /></View>}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={t.primary} />}
      renderItem={({ item }) => <SessionRow session={item} />}
      ListEmptyComponent={
        <View style={styles.empty}>
          {sessions == null && !error ? (
            <ActivityIndicator size="large" color={t.primary} />
          ) : sessions ? (
            <Text style={{ color: t.textMuted, fontSize: 17 }}>No sessions recorded yet.</Text>
          ) : null}
        </View>
      }
    />
  );
}

function SessionRow({ session }: { session: Session }) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push({ pathname: '/sessions/[id]', params: { id: String(session.id) } })}
      style={({ pressed }) => [
        styles.row,
        { backgroundColor: t.card, borderColor: t.border },
        pressed && { opacity: 0.7 },
      ]}
    >
      <View style={{ flex: 1, gap: space.sm }}>
        <View style={styles.rowTop}>
          <Text style={[styles.rowTitle, { color: t.text }]}>Session {session.id}</Text>
          <StrokeTag stroke={session.mainStroke} />
        </View>
        <View style={styles.rowStats}>
          <Stat label="Distance" value={formatDistance(session.distance, session.distanceUnit)} />
          <Stat label="Duration" value={formatDuration(session.durationSec)} />
        </View>
      </View>
      <Text style={[styles.chevron, { color: t.textMuted }]}>›</Text>
    </Pressable>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  const t = useTheme();
  return (
    <View>
      <Text style={{ color: t.textMuted, fontSize: 13, fontWeight: '600' }}>{label}</Text>
      <Text style={{ color: t.text, fontSize: 22, fontWeight: '800', fontVariant: ['tabular-nums'] }}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  deviceCard: {
    borderWidth: 1,
    borderRadius: radius,
    padding: space.lg,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
  },
  deviceName: { fontSize: 20, fontWeight: '800' },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.xl },
  row: {
    borderWidth: 1,
    borderRadius: radius,
    padding: space.lg,
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 88,
  },
  rowTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  rowTitle: { fontSize: 20, fontWeight: '800' },
  rowStats: { flexDirection: 'row', gap: space.xl },
  chevron: { fontSize: 32, marginLeft: space.md },
});
