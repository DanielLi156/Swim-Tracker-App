import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { lapDistancePerStroke, lapStrokeRate, summarize } from '../../src/data/metrics';
import { getSessionSource } from '../../src/data/SessionSource';
import type { SessionDetail } from '../../src/data/types';
import { ConnectionBanner } from '../../src/ui/ConnectionBanner';
import { Banner, Card, SectionTitle } from '../../src/ui/components';
import { formatDistance, formatDuration, formatNumber } from '../../src/ui/format';
import { LineChart } from '../../src/ui/LineChart';
import { StrokeTag } from '../../src/ui/StrokeTag';
import { space, useTheme } from '../../src/ui/theme';

export default function SessionDetailScreen() {
  const t = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [detail, setDetail] = useState<SessionDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    getSessionSource()
      .getSessionDetail(Number(id))
      .then((d) => alive && setDetail(d))
      .catch((e) => alive && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      alive = false;
    };
  }, [id]);

  return (
    <>
      <Stack.Screen options={{ title: `Session ${id}` }} />
      <ScrollView style={{ backgroundColor: t.bg }} contentContainerStyle={styles.content}>
        <ConnectionBanner />
        {error && <Banner kind="error" message={error} />}
        {!detail && !error && <ActivityIndicator size="large" color={t.primary} style={{ marginTop: 48 }} />}
        {detail && <DetailBody detail={detail} />}
      </ScrollView>
    </>
  );
}

function DetailBody({ detail }: { detail: SessionDetail }) {
  const t = useTheme();
  const s = summarize(detail);
  const unit = s.distanceUnit;

  return (
    <>
      <View style={styles.titleRow}>
        <Text style={[styles.bigDistance, { color: t.text }]}>{formatDistance(s.totalDistance, unit)}</Text>
        <StrokeTag stroke={detail.session.mainStroke} />
      </View>

      <Card>
        <View style={styles.grid}>
          <Tile label="Total time" value={formatDuration(s.totalTimeSec)} />
          <Tile label="Laps" value={String(s.lapCount)} />
          <Tile label={`Avg pace /100 ${unit}`} value={formatDuration(s.pacePer100Sec)} />
          <Tile label="Total strokes" value={s.totalStrokes.toLocaleString('en-US')} />
          <Tile label="Avg stroke rate" value={`${formatNumber(s.avgStrokeRate)} spm`} />
          <Tile label="Pool" value={`${detail.poolLength} ${unit}`} />
        </View>
      </Card>

      <SectionTitle>Laps</SectionTitle>
      <Card style={{ padding: 0, overflow: 'hidden' }}>
        <View style={[styles.tr, { borderBottomColor: t.border, borderBottomWidth: 1 }]}>
          <Th flex={0.7}>Lap</Th>
          <Th flex={1}>Stroke</Th>
          <Th flex={1}>Time</Th>
          <Th flex={1}>Strokes</Th>
          <Th flex={1}>Rate{'\n'}spm</Th>
          <Th flex={1}>DPS{'\n'}{unit}</Th>
        </View>
        {detail.laps.map((lap, i) => (
          <View
            key={lap.index}
            style={[styles.tr, i % 2 === 1 && { backgroundColor: t.dark ? '#1A2230' : '#F5F7FA' }]}
          >
            <Td flex={0.7}>{lap.index}</Td>
            <View style={{ flex: 1 }}>
              <StrokeTag stroke={lap.stroke} compact />
            </View>
            <Td flex={1}>{formatDuration(lap.timeSec)}</Td>
            <Td flex={1}>{lap.strokeCount}</Td>
            <Td flex={1}>{formatNumber(lapStrokeRate(lap))}</Td>
            <Td flex={1}>{formatNumber(lapDistancePerStroke(lap, detail.poolLength), 2)}</Td>
          </View>
        ))}
      </Card>

      <SectionTitle>Motion data</SectionTitle>
      <Card>
        <LineChart series={detail.motion} />
        <Text style={{ color: t.textMuted, fontSize: 13, marginTop: space.sm }}>
          Placeholder signal. Real accelerometer and gyro data will appear here.
        </Text>
      </Card>
    </>
  );
}

function Tile({ label, value }: { label: string; value: string }) {
  const t = useTheme();
  return (
    <View style={styles.tile}>
      <Text style={{ color: t.textMuted, fontSize: 13, fontWeight: '600' }}>{label}</Text>
      <Text style={{ color: t.text, fontSize: 24, fontWeight: '800', fontVariant: ['tabular-nums'] }}>
        {value}
      </Text>
    </View>
  );
}

function Th({ children, flex }: { children: ReactNode; flex: number }) {
  const t = useTheme();
  return <Text style={[styles.th, { flex, color: t.textMuted }]}>{children}</Text>;
}

function Td({ children, flex }: { children: ReactNode; flex: number }) {
  const t = useTheme();
  return <Text style={[styles.td, { flex, color: t.text }]}>{children}</Text>;
}

const styles = StyleSheet.create({
  content: { padding: space.lg, paddingBottom: 48, gap: space.md },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  bigDistance: { fontSize: 34, fontWeight: '900' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: space.lg },
  tile: { width: '50%', gap: 2 },
  tr: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, paddingHorizontal: space.md },
  th: { fontSize: 12, fontWeight: '800', textTransform: 'uppercase' },
  td: { fontSize: 16, fontWeight: '600', fontVariant: ['tabular-nums'] },
});
