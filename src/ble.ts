import { Capacitor } from '@capacitor/core';
import { BluetoothLowEnergy } from '@capgo/capacitor-bluetooth-low-energy';

/**
 * Real Bluetooth Low Energy support for the Attendance Radar app.
 *
 * Only works inside the compiled native Android app (Capacitor).
 * Web browsers cannot advertise/broadcast BLE (Web Bluetooth is scan-only),
 * so on web/PWA every function here is a safe no-op and the UI falls back
 * to the existing simulated beacon flow.
 *
 * Beacon identity scheme:
 *   Every session's beacon is advertised as a custom 128-bit BLE service UUID.
 *   All UUIDs share a fixed app prefix so a scanning device can recognise
 *   "this is an Attendance Radar beacon" without knowing the session ahead
 *   of time, while the random suffix makes each session's signal unique.
 */

const BEACON_PREFIX = 'fda50693-a4e2-4fb1-afcf-';

export function isNativeAndroid(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

/** Generates a fresh, valid 128-bit UUID for a new beacon session. */
export function generateBeaconUuid(): string {
  const suffix = Array.from({ length: 12 }, () =>
    Math.floor(Math.random() * 16).toString(16)
  ).join('');
  return `${BEACON_PREFIX}${suffix}`;
}

/** Whether a scanned service UUID belongs to this app's beacon family. */
export function isAppBeaconUuid(uuid: string): boolean {
  return typeof uuid === 'string' && uuid.toLowerCase().startsWith(BEACON_PREFIX);
}

/**
 * Converts a measured RSSI value into an estimated distance in meters
 * using the standard log-distance path loss model:
 *   distance = 10 ^ ((measuredPowerAt1m - rssi) / (10 * pathLossExponent))
 */
export function rssiToDistance(
  rssi: number,
  measuredPowerAt1m = -59,
  pathLossExponent = 2.5
): number {
  if (!rssi) return -1;
  const ratio = (measuredPowerAt1m - rssi) / (10 * pathLossExponent);
  return parseFloat(Math.pow(10, ratio).toFixed(1));
}

let isAdvertising = false;

/** Starts broadcasting this device as a real BLE peripheral for the given beacon UUID. */
export async function startBroadcasting(beaconUuid: string, label: string): Promise<void> {
  if (!isNativeAndroid()) return;

  await BluetoothLowEnergy.initialize({ mode: 'peripheral' });

  const perms = await BluetoothLowEnergy.requestPermissions();
  if (perms.bluetooth !== 'granted') {
    throw new Error('Bluetooth permission was denied.');
  }

  let { enabled } = await BluetoothLowEnergy.isEnabled();
  if (!enabled) {
    await BluetoothLowEnergy.requestEnable();
    ({ enabled } = await BluetoothLowEnergy.isEnabled());
    if (!enabled) {
      throw new Error('Bluetooth is turned off on this device.');
    }
  }

  await BluetoothLowEnergy.startAdvertising({
    name: label.slice(0, 20),
    services: [beaconUuid],
    includeName: true,
  });

  isAdvertising = true;
}

/** Stops the real BLE advertisement, if one is active. */
export async function stopBroadcasting(): Promise<void> {
  if (!isNativeAndroid() || !isAdvertising) return;
  try {
    await BluetoothLowEnergy.stopAdvertising();
  } catch (err) {
    console.error('Failed to stop BLE advertising', err);
  } finally {
    isAdvertising = false;
  }
}

export interface DetectedBeacon {
  uuid: string;
  rssi: number;
  deviceId: string;
}

let scanListenerHandle: { remove: () => Promise<void> } | null = null;

/**
 * Performs a real BLE scan for `timeoutMs` milliseconds, invoking `onFound`
 * for every Attendance-Radar beacon detected (and re-invoking it with
 * updated RSSI on repeat sightings of the same beacon during the scan).
 */
export async function scanForBeacons(
  timeoutMs: number,
  onFound: (beacon: DetectedBeacon) => void
): Promise<void> {
  if (!isNativeAndroid()) return;

  await BluetoothLowEnergy.initialize({ mode: 'central' });

  const perms = await BluetoothLowEnergy.requestPermissions();
  if (perms.bluetooth !== 'granted') {
    throw new Error('Bluetooth permission was denied.');
  }

  let { enabled } = await BluetoothLowEnergy.isEnabled();
  if (!enabled) {
    await BluetoothLowEnergy.requestEnable();
    ({ enabled } = await BluetoothLowEnergy.isEnabled());
    if (!enabled) {
      throw new Error('Bluetooth is turned off on this device.');
    }
  }

  scanListenerHandle = await BluetoothLowEnergy.addListener(
    'deviceScanned',
    (event: { device: { deviceId: string; rssi?: number; serviceUuids?: string[] } }) => {
      const device = event.device;
      const uuids = device.serviceUuids || [];
      const match = uuids.find(isAppBeaconUuid);
      if (match) {
        onFound({ uuid: match, rssi: device.rssi ?? -90, deviceId: device.deviceId });
      }
    }
  );

  await BluetoothLowEnergy.startScan({ timeout: timeoutMs, allowDuplicates: true });

  // Wait out the scan window, then make sure everything is cleaned up.
  await new Promise(resolve => setTimeout(resolve, timeoutMs));
  await stopScanForBeacons();
}

/** Stops an in-progress real BLE scan and removes its listener. */
export async function stopScanForBeacons(): Promise<void> {
  if (!isNativeAndroid()) return;
  try {
    await BluetoothLowEnergy.stopScan();
  } catch {
    // Scan may have already finished/timed out — safe to ignore.
  }
  if (scanListenerHandle) {
    await scanListenerHandle.remove();
    scanListenerHandle = null;
  }
}
