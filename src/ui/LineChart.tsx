import { useState } from 'react';
import { StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import type { MotionSeries } from '../data/types';
import { useTheme } from './theme';

/**
 * Minimal line chart drawn with plain Views (no native chart library), so it
 * works in Expo Go, web, and dev builds alike. Each series is scaled to its own
 * min/max so signals with different units can share the plot.
 */
export function LineChart({ series, height = 160 }: { series: MotionSeries[]; height?: number }) {
  const theme = useTheme();
  const [width, setWidth] = useState(0);
  const onLayout = (e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width);
  const pad = 6;

  return (
    <View>
      <View
        onLayout={onLayout}
        style={[styles.plot, { height, borderColor: theme.border }]}
        accessibilityLabel="Motion data chart"
      >
        {[0.25, 0.5, 0.75].map((f) => (
          <View
            key={f}
            style={[styles.gridLine, { top: height * f, backgroundColor: theme.border }]}
          />
        ))}
        {width > 0 &&
          series.map((s, si) => {
            const pts = downsample(s.samples, Math.max(2, Math.floor(width / 3)));
            const min = Math.min(...pts);
            const max = Math.max(...pts);
            const span = max - min || 1;
            const x = (i: number) => (i / (pts.length - 1)) * width;
            const y = (v: number) => pad + (1 - (v - min) / span) * (height - 2 * pad);
            const color = theme.chart[si % theme.chart.length];
            return pts.slice(1).map((v, i) => {
              const x1 = x(i);
              const y1 = y(pts[i]);
              const x2 = x(i + 1);
              const y2 = y(v);
              const len = Math.hypot(x2 - x1, y2 - y1);
              const angle = Math.atan2(y2 - y1, x2 - x1);
              return (
                <View
                  key={`${si}-${i}`}
                  style={{
                    position: 'absolute',
                    left: (x1 + x2) / 2 - len / 2,
                    top: (y1 + y2) / 2 - 1,
                    width: len + 0.5,
                    height: 2.5,
                    backgroundColor: color,
                    transform: [{ rotate: `${angle}rad` }],
                  }}
                />
              );
            });
          })}
      </View>
      <View style={styles.legend}>
        {series.map((s, si) => (
          <View key={s.label} style={styles.legendItem}>
            <View
              style={[styles.swatch, { backgroundColor: theme.chart[si % theme.chart.length] }]}
            />
            <Text style={{ color: theme.text, fontSize: 14 }}>
              {s.label} ({s.unit})
            </Text>
          </View>
        ))}
        {series[0] && (
          <Text style={{ color: theme.textMuted, fontSize: 14, marginLeft: 'auto' }}>
            {(series[0].samples.length / series[0].sampleRateHz).toFixed(0)} s
          </Text>
        )}
      </View>
    </View>
  );
}

function downsample(values: number[], maxPoints: number): number[] {
  if (values.length <= maxPoints) return values;
  const step = values.length / maxPoints;
  return Array.from({ length: maxPoints }, (_, i) => values[Math.floor(i * step)]);
}

const styles = StyleSheet.create({
  plot: { borderWidth: 1, borderRadius: 8, overflow: 'hidden' },
  gridLine: { position: 'absolute', left: 0, right: 0, height: StyleSheet.hairlineWidth },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: 16, marginTop: 8, alignItems: 'center' },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  swatch: { width: 14, height: 4, borderRadius: 2 },
});
