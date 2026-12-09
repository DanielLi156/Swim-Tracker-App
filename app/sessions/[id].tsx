import { Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { lapDistancePerStroke, lapStrokeRate, summarize } from '../../src/data/metrics';
import { getSessionSource } from '../../src/data/SessionSource';
import { SAMPLE_BYTES } from '../../src/device/imu';
import type { ImuData, SessionDetail } from '../../src/data/types';
import { BleLogPanel } from '../../src/ui/BleLogPanel';
import { ConnectionBanner } from '../../src/ui/ConnectionBanner';
import { Banner, Button, Card, SectionTitle } from '../../src/ui/components';
import { formatDistance, formatDuration, formatNumber } from '../../src/ui/format';
import { LineChart } from '../../src/ui/LineChart';
import { StrokeTag } from '../../src/ui/StrokeTag';
import { space, useTheme } from '../../src/ui/theme';

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export default function SessionDetailScreen() {
  const t = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const sessionId = Number(id);
  const [detail, setDetail] = useState<SessionDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    getSessionSource()
      .getSessionDetail(sessionId)
      .then((d) => alive && setDetail(d))
      .catch((e) => alive && setError(errorText(e)));
    return () => {
      alive = false;
    };
  }, [sessionId]);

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
          <Tile label="Samples" value={detail.session.sampleCount.toLocaleString('en-US')} />
        </View>
      </Card>
      <Text style={[styles.note, { color: t.textMuted }]}>
        Time and motion data come from the tracker. Distance, laps and strokes are placeholders until
        swim analysis is added.
      </Text>

      <SectionTitle>Motion data</SectionTitle>
      <MotionCard sessionId={detail.session.id} totalBytes={detail.session.sampleCount * SAMPLE_BYTES} />
      <BleLogPanel initiallyOpen />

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
    </>
  );
}

type MotionState =
  | { kind: 'loading'; received: number; total: number; startedAt: number }
  | { kind: 'done'; imu: ImuData }
  | { kind: 'error'; message: string };

function MotionCard({ sessionId, totalBytes }: { sessionId: number; totalBytes: number }) {
  const t = useTheme();
  const [state, setState] = useState<MotionState>({ kind: 'loading', received: 0, total: totalBytes, startedAt: Date.now() });
  const abortRef = useRef<AbortController | null>(null);

  const start = useCallback(() => {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    const startedAt = Date.now();
    setState({ kind: 'loading', received: 0, total: totalBytes, startedAt });
    getSessionSource()
      .getImuData(sessionId, {
        signal: ctrl.signal,
        onProgress: (received, total) =>
          !ctrl.signal.aborted && setState({ kind: 'loading', received, total, startedAt }),
      })
      .then((imu) => !ctrl.signal.aborted && setState({ kind: 'done', imu }))
      .catch((e) => !ctrl.signal.aborted && setState({ kind: 'error', message: errorText(e) }));
  }, [sessionId, totalBytes]);

  useEffect(() => {
    start();
    return () => abortRef.current?.abort(); // leaving the screen stops the download
  }, [start]);

  if (state.kind === 'error') {
    return (
      <Card style={{ gap: space.md }}>
        <Text style={{ color: t.danger, fontSize: 16, fontWeight: '600' }}>{state.message}</Text>
        <Button title="Try again" onPress={start} />
      </Card>
    );
  }

  if (state.kind === 'loading') {
    const frac = state.total > 0 ? state.received / state.total : 0;
    const elapsed = (Date.now() - state.startedAt) / 1000;
    const rate = elapsed > 1 ? state.received / elapsed : 0;
    const eta = rate > 0 ? (state.total - state.received) / rate : null;
    return (
      <Card style={{ gap: space.sm }}>
        <Text style={{ color: t.text, fontSize: 16, fontWeight: '700' }}>Downloading from SwimTracker…</Text>
        <View style={[styles.progressTrack, { backgroundColor: t.border }]}>
          <View style={[styles.progressFill, { backgroundColor: t.primary, width: `${Math.round(frac * 100)}%` }]} />
        </View>
        <Text style={{ color: t.textMuted, fontSize: 14, fontVariant: ['tabular-nums'] }}>
          {kb(state.received)} / {kb(state.total)} KB
          {eta != null ? `  ·  about ${formatDuration(eta)} left` : ''}
        </Text>
      </Card>
    );
  }

  return <MotionCharts imu={state.imu} />;
}

function MotionCharts({ imu }: { imu: ImuData }) {
  const t = useTheme();
  const durationSec = imu.sampleCount / imu.sampleRateHz;
  const accel = useMemo(
    () => [
      { label: 'X', values: imu.accel.x },
      { label: 'Y', values: imu.accel.y },
      { label: 'Z', values: imu.accel.z },
    ],
    [imu],
  );
  const gyro = useMemo(
    () => [
      { label: 'X', values: imu.gyro.x },
      { label: 'Y', values: imu.gyro.y },
      { label: 'Z', values: imu.gyro.z },
    ],
    [imu],
  );
  return (
    <Card style={{ gap: space.lg }}>
      <View>
        <Text style={[styles.chartTitle, { color: t.text }]}>Accelerometer (g)</Text>
        <LineChart series={accel} unit="g" durationSec={durationSec} />
      </View>
      <View>
        <Text style={[styles.chartTitle, { color: t.text }]}>Gyroscope (deg/s)</Text>
        <LineChart series={gyro} unit="°/s" durationSec={durationSec} />
      </View>
      <Text style={{ color: t.textMuted, fontSize: 13 }}>
        {imu.sampleCount.toLocaleString('en-US')} samples at {imu.sampleRateHz} Hz
      </Text>
    </Card>
  );
}

const kb = (bytes: number) => (bytes / 1024).toFixed(1);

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
  note: { fontSize: 13, lineHeight: 18 },
  chartTitle: { fontSize: 16, fontWeight: '800', marginBottom: 2 },
  progressTrack: { height: 10, borderRadius: 5, overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: 5 },
  tr: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, paddingHorizontal: space.md },
  th: { fontSize: 12, fontWeight: '800', textTransform: 'uppercase' },
  td: { fontSize: 16, fontWeight: '600', fontVariant: ['tabular-nums'] },
});
