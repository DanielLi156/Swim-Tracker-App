import { router } from 'expo-router';
import { bleManager } from '../ble/BleManager';
import { useBle } from '../ble/useBle';
import { Banner } from './components';

/** Shown on connected screens when the link to the device drops. */
export function ConnectionBanner() {
  const { connection } = useBle();
  if (connection !== 'lost') return null;
  return (
    <Banner
      kind="error"
      message="Connection to SwimTracker lost."
      actionTitle="Back to scan"
      onAction={async () => {
        await bleManager.disconnect();
        router.dismissTo('/');
      }}
    />
  );
}
