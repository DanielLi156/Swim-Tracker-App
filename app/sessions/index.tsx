import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useBle } from '../../src/ble/useBle';
import { getSessionSource } from '../../src/data/SessionSource';
import type { Session } from '../../src/data/types';
import { BleLogPanel } from '../../src/ui/BleLogPanel';
import { ConnectionBanner } from '../../src/ui/ConnectionBanner';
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
  const [erasing, setErasing] = useState(false);
  const [eraseError, setEraseError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setSessions(await getSessionSource().listSessions());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  // Also reloads on return from a session, to show its new distance and stroke.
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const erase = async () => {
    setErasing(true);
    setEraseError(null);
    try {
      await getSessionSource().eraseAll();
      await load();
    } catch (e) {
      setEraseError(e instanceof Error ? e.message : String(e));
    } finally {
      setErasing(false);
    }
  };

  const confirmErase = () => {
    const title = 'Erase all sessions?';
    const message =
      'This deletes every recording on the tracker and cannot be undone. Download sessions you want to keep first.';
    if (Platform.OS === 'web') {
      if (window.confirm(`${title}\n\n${message}`)) erase();
      return;
    }
    Alert.alert(title, message, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Erase', style: 'destructive', onPress: erase },
    ]);
  };

  const footer = (
    <View style={{ marginTop: space.md, gap: space.md }}>
      {erasing && (
        <Banner kind="warning" message="Erasing the tracker. This can take a few minutes; keep it switched on." />
      )}
      {eraseError && <Banner kind="error" message={eraseError} />}
      {sessions && sessions.length > 0 && (
        <Button
          title={erasing ? 'Erasing…' : 'Erase all sessions'}
          variant="danger"
          loading={erasing}
          disabled={erasing || ble.connection !== 'connected'}
          onPress={confirmErase}
        />
      )}
      <BleLogPanel />
    </View>
  );

  // Scan screen disconnects when it regains focus.
  const disconnect = () => router.dismissTo('/');

  const header = (
    <View style={{ gap: space.sm, marginBottom: space.md }}>
      <View style={[styles.deviceCard, { backgroundColor: t.card, borderColor: t.border }]}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.deviceName, { color: t.text }]}>{ble.device?.name ?? 'No device'}</Text>
          <Text style={{ color: ble.connection === 'connected' ? t.primary : t.danger, fontWeight: '700', fontSize: 15 }}>
            {ble.connection === 'connected' ? '● Connected' : '● Not connected'}
          </Text>
        </View>
        <Button title="Disconnect" variant="secondary" onPress={disconnect} />
      </View>
      <ConnectionBanner />
      {!ble.device && ble.connection === 'disconnected' && (
        <Banner kind="error" message="Not connected to a SwimTracker." actionTitle="Back to scan" onAction={disconnect} />
      )}
      {error && <Banner kind="error" message={error} actionTitle="Retry" onAction={load} />}
      {sessions && sessions.length > 0 && (
        <Text style={{ color: t.textMuted, fontSize: 13 }}>
          Open a session to download and analyze it.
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
      ListFooterComponent={footer}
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
          {session.result?.mainStroke && <StrokeTag stroke={session.result.mainStroke} />}
        </View>
        <View style={styles.rowStats}>
          {session.result && (
            <Stat label="Distance" value={formatDistance(session.result.distance, session.result.distanceUnit)} />
          )}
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
