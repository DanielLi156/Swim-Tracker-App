import { useMemo, useState } from 'react';
import { StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { useTheme } from './theme';

export interface ChartSeries {
  label: string;
  values: ArrayLike<number>;
}

/**
 * Minimal line chart drawn with plain Views (no native chart library), so it
 * works in Expo Go, web, and dev builds alike. All series share one y-scale.
 * Long recordings are reduced to a min/max envelope per pixel bucket so peaks
 * (strokes, turns) stay visible.
 */
export function LineChart({
  series,
  unit,
  durationSec,
  height = 170,
}: {
  series: ChartSeries[];
  unit: string;
  durationSec: number;
  height?: number;
}) {
  const t = useTheme();
  const [width, setWidth] = useState(0);
  const onLayout = (e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width);
  const pad = 6;

  const reduced = useMemo(() => {
    if (width <= 0) return null;
    const buckets = Math.max(2, Math.floor(width / 6));
    const lines = series.map((s) => envelope(s.values, buckets));
    let min = Infinity;
    let max = -Infinity;
    for (const pts of lines) for (const v of pts) {
      if (v < min) min = v;
      if (v > max) max = v;
    }
    if (!Number.isFinite(min)) {
      min = 0;
      max = 1;
    }
    if (max - min < 1e-6) {
      min -= 1;
      max += 1;
    }
    return { lines, min, max };
  }, [series, width]);

  return (
    <View>
      <View style={styles.axisRow}>
        <Text style={[styles.axisText, { color: t.textMuted }]}>
          {reduced ? `${fmt(reduced.max)} ${unit}` : ' '}
        </Text>
      </View>
      <View
        onLayout={onLayout}
        style={[styles.plot, { height, borderColor: t.border }]}
        accessibilityLabel={`Chart of ${series.map((s) => s.label).join(', ')}`}
      >
        {[0.25, 0.5, 0.75].map((f) => (
          <View key={f} style={[styles.gridLine, { top: height * f, backgroundColor: t.border }]} />
        ))}
        {reduced &&
          reduced.lines.map((pts, si) => {
            const span = reduced.max - reduced.min;
            const x = (i: number) => (i / (pts.length - 1)) * width;
            const y = (v: number) => pad + (1 - (v - reduced.min) / span) * (height - 2 * pad);
            const color = t.chart[si % t.chart.length];
            return pts.slice(1).map((v, i) => {
              const x1 = x(i);
              const y1 = y(pts[i]);
              const x2 = x(i + 1);
              const y2 = y(v);
              const len = Math.hypot(x2 - x1, y2 - y1);
              return (
                <View
                  key={`${si}-${i}`}
                  style={{
                    position: 'absolute',
                    left: (x1 + x2) / 2 - len / 2,
                    top: (y1 + y2) / 2 - 1,
                    width: len + 0.5,
                    height: 2,
                    backgroundColor: color,
                    transform: [{ rotate: `${Math.atan2(y2 - y1, x2 - x1)}rad` }],
                  }}
                />
              );
            });
          })}
      </View>
      <View style={styles.axisRow}>
        <Text style={[styles.axisText, { color: t.textMuted }]}>
          {reduced ? `${fmt(reduced.min)} ${unit}` : ' '}
        </Text>
        <Text style={[styles.axisText, { color: t.textMuted }]}>{formatSeconds(durationSec)}</Text>
      </View>
      <View style={styles.legend}>
        {series.map((s, si) => (
          <View key={s.label} style={styles.legendItem}>
            <View style={[styles.swatch, { backgroundColor: t.chart[si % t.chart.length] }]} />
            <Text style={{ color: t.text, fontSize: 15, fontWeight: '600' }}>{s.label}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

/** Alternating min/max per bucket: 2 points per bucket. */
function envelope(values: ArrayLike<number>, buckets: number): number[] {
  const n = values.length;
  if (n === 0) return [0, 0];
  if (n <= buckets * 2) return Array.from(values);
  const out: number[] = [];
  for (let b = 0; b < buckets; b++) {
    const start = Math.floor((b * n) / buckets);
    const end = Math.floor(((b + 1) * n) / buckets);
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = start; i < end; i++) {
      const v = values[i];
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    out.push(lo, hi);
  }
  return out;
}

const fmt = (v: number) => (Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(1));

function formatSeconds(sec: number) {
  const s = Math.round(sec);
  return s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : `${s} s`;
}

const styles = StyleSheet.create({
  plot: { borderWidth: 1, borderRadius: 8, overflow: 'hidden' },
  gridLine: { position: 'absolute', left: 0, right: 0, height: StyleSheet.hairlineWidth },
  axisRow: { flexDirection: 'row', justifyContent: 'space-between', marginVertical: 2 },
  axisText: { fontSize: 12, fontVariant: ['tabular-nums'] },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: 16, marginTop: 6 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  swatch: { width: 16, height: 4, borderRadius: 2 },
});
