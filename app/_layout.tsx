import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useTheme } from '../src/ui/theme';

export default function RootLayout() {
  const t = useTheme();
  return (
    <>
      <StatusBar style={t.dark ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: t.card },
          headerTintColor: t.primary,
          headerTitleStyle: { color: t.text, fontWeight: '800', fontSize: 20 },
          contentStyle: { backgroundColor: t.bg },
        }}
      >
        <Stack.Screen name="index" options={{ headerShown: false, title: 'SwimTracker' }} />
        <Stack.Screen
          name="sessions/index"
          options={{ title: 'Sessions', headerBackVisible: false, gestureEnabled: false }}
        />
        <Stack.Screen name="sessions/[id]" options={{ title: 'Session', headerBackTitle: 'Sessions' }} />
      </Stack>
    </>
  );
}
