import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { radius, space, useTheme } from './theme';

export function Button({
  title,
  onPress,
  variant = 'primary',
  loading = false,
  disabled = false,
  style,
}: {
  title: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'danger';
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const t = useTheme();
  const bg = variant === 'primary' ? t.primary : variant === 'danger' ? t.danger : 'transparent';
  const fg = variant === 'secondary' ? t.primary : variant === 'danger' ? '#FFFFFF' : t.primaryText;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: bg, borderColor: variant === 'secondary' ? t.primary : bg },
        (pressed || disabled) && { opacity: 0.6 },
        style,
      ]}
    >
      {loading && <ActivityIndicator color={fg} style={{ marginRight: space.sm }} />}
      <Text style={[styles.buttonText, { color: fg }]}>{title}</Text>
    </Pressable>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  return (
    <View style={[styles.card, { backgroundColor: t.card, borderColor: t.border }, style]}>
      {children}
    </View>
  );
}

export function SectionTitle({ children }: { children: ReactNode }) {
  const t = useTheme();
  return <Text style={[styles.sectionTitle, { color: t.text }]}>{children}</Text>;
}

/** Coloured message strip: warnings, errors, info. Optional action button. */
export function Banner({
  kind,
  message,
  actionTitle,
  onAction,
}: {
  kind: 'warning' | 'error' | 'info';
  message: string;
  actionTitle?: string;
  onAction?: () => void;
}) {
  const t = useTheme();
  const bg = kind === 'error' ? t.dangerBg : kind === 'warning' ? t.warningBg : t.card;
  const fg = kind === 'error' ? t.danger : kind === 'warning' ? t.warningText : t.textMuted;
  return (
    <View
      accessibilityRole="alert"
      style={[styles.banner, { backgroundColor: bg, borderColor: kind === 'info' ? t.border : bg }]}
    >
      <Text style={[styles.bannerText, { color: fg }]}>{message}</Text>
      {actionTitle && onAction && (
        <Pressable accessibilityRole="button" onPress={onAction} style={styles.bannerAction} hitSlop={8}>
          <Text style={[styles.bannerActionText, { color: fg }]}>{actionTitle}</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 52,
    paddingHorizontal: space.xl,
    borderRadius: radius,
    borderWidth: 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: { fontSize: 18, fontWeight: '700' },
  card: { borderRadius: radius, borderWidth: 1, padding: space.lg },
  sectionTitle: { fontSize: 20, fontWeight: '800', marginTop: space.xl, marginBottom: space.sm },
  banner: {
    borderRadius: radius,
    borderWidth: 1,
    padding: space.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
  },
  bannerText: { flex: 1, fontSize: 15, fontWeight: '600' },
  bannerAction: { paddingVertical: space.xs, paddingHorizontal: space.sm },
  bannerActionText: { fontSize: 16, fontWeight: '800', textDecorationLine: 'underline' },
});
