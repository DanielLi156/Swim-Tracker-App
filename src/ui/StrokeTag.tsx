import { StyleSheet, Text, View } from 'react-native';
import type { Stroke } from '../data/types';
import { STROKE_STYLE } from './theme';

/** Small coloured pill: full name by default, short code ("FR") when compact. */
export function StrokeTag({ stroke, compact = false }: { stroke: Stroke; compact?: boolean }) {
  const s = STROKE_STYLE[stroke];
  return (
    <View
      style={[styles.tag, { backgroundColor: s.color }, compact && styles.compact]}
      accessibilityLabel={s.label}
    >
      <Text style={[styles.text, compact && styles.compactText]}>{compact ? s.short : s.label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  tag: {
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  compact: { paddingHorizontal: 6, paddingVertical: 2, minWidth: 34, alignItems: 'center' },
  text: { color: '#FFFFFF', fontWeight: '700', fontSize: 14 },
  compactText: { fontSize: 12 },
});
