import { useRef, useState, type ComponentRef } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { bleManager } from '../ble/BleManager';
import { bleLog, symbol, useBleLog, type LogEntry } from '../ble/bleLog';
import { useBle } from '../ble/useBle';
import { radius, space, useTheme, type Theme } from './theme';

const MONO = Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' });
const SHOWN = 150;

/**
 * Debug view of the Bluetooth link: every command sent (→), every raw reply
 * chunk received (←), and connection events. Commands can be sent by hand.
 */
export function BleLogPanel({ initiallyOpen = false }: { initiallyOpen?: boolean }) {
  const t = useTheme();
  const entries = useBleLog();
  const { connection } = useBle();
  const [open, setOpen] = useState(initiallyOpen);
  const [cmd, setCmd] = useState('');
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const connected = connection === 'connected';

  const send = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    bleManager.sendRaw(trimmed).catch((e) => bleLog.add('error', e instanceof Error ? e.message : String(e)));
  };

  return (
    <View style={[styles.card, { backgroundColor: t.card, borderColor: t.border }]}>
      <Pressable
        accessibilityRole="button"
        onPress={() => setOpen(!open)}
        style={styles.header}
        hitSlop={8}
      >
        <Text style={[styles.title, { color: t.text }]}>Bluetooth log</Text>
        <Text style={{ color: t.primary, fontSize: 15, fontWeight: '700' }}>
          {open ? 'Hide' : `Show (${entries.length})`}
        </Text>
      </Pressable>

      {open && (
        <>
          <View style={styles.row}>
            <SmallButton t={t} title="PING" onPress={() => send('PING')} disabled={!connected} />
            <SmallButton t={t} title="LIST" onPress={() => send('LIST')} disabled={!connected} />
            <SmallButton t={t} title="Clear" onPress={() => bleLog.clear()} />
          </View>
          <View style={styles.row}>
            <TextInput
              value={cmd}
              onChangeText={setCmd}
              placeholder="Command, e.g. GET 1 0 64"
              placeholderTextColor={t.textMuted}
              autoCapitalize="characters"
              autoCorrect={false}
              returnKeyType="send"
              onSubmitEditing={() => send(cmd)}
              style={[styles.input, { color: t.text, borderColor: t.border, fontFamily: MONO }]}
            />
            <SmallButton t={t} title="Send" onPress={() => send(cmd)} disabled={!connected || !cmd.trim()} />
          </View>
          <ScrollView
            ref={scrollRef}
            nestedScrollEnabled
            style={[styles.log, { borderColor: t.border, backgroundColor: t.bg }]}
            contentContainerStyle={{ padding: space.sm }}
            onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: false })}
          >
            {entries.length === 0 ? (
              <Text style={[styles.line, { color: t.textMuted, fontFamily: MONO }]}>Nothing yet.</Text>
            ) : (
              entries.slice(-SHOWN).map((e) => <LogLine key={e.id} e={e} t={t} />)
            )}
          </ScrollView>
          <Text style={{ color: t.textMuted, fontSize: 12 }}>
            → sent · ← received (\r \n shown escaped, other bytes as \xNN) · ✕ error
          </Text>
        </>
      )}
    </View>
  );
}

function LogLine({ e, t }: { e: LogEntry; t: Theme }) {
  const color =
    e.dir === 'out' ? t.primary : e.dir === 'in' ? t.text : e.dir === 'error' ? t.danger : t.textMuted;
  const d = new Date(e.time);
  const time = `${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}.${String(
    d.getMilliseconds(),
  ).padStart(3, '0')}`;
  return (
    <Text style={[styles.line, { color, fontFamily: MONO }]} selectable>
      <Text style={{ color: t.textMuted }}>{time} </Text>
      {symbol(e.dir)} {e.text}
    </Text>
  );
}

function SmallButton({
  t,
  title,
  onPress,
  disabled,
}: {
  t: Theme;
  title: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.smallButton,
        { borderColor: t.primary },
        (pressed || disabled) && { opacity: 0.45 },
      ]}
    >
      <Text style={{ color: t.primary, fontWeight: '800', fontSize: 15 }}>{title}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: radius, padding: space.lg, gap: space.sm },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 32 },
  title: { fontSize: 18, fontWeight: '800' },
  row: { flexDirection: 'row', gap: space.sm, alignItems: 'center' },
  input: { flex: 1, borderWidth: 1, borderRadius: 8, paddingHorizontal: space.md, minHeight: 44, fontSize: 15 },
  smallButton: {
    borderWidth: 2,
    borderRadius: 8,
    paddingHorizontal: space.md,
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
  },
  log: { height: 280, borderWidth: 1, borderRadius: 8 },
  line: { fontSize: 11, lineHeight: 15 },
});
