import test from 'node:test';
import assert from 'node:assert/strict';
import { parseAdbDevices, parseAndroidDeviceDetails } from '../src/android-device.mjs';

test('parses authorized and unapproved ADB devices without mistaking them for absent devices', () => {
  assert.deepEqual(parseAdbDevices([
    'List of devices attached',
    'R58M123456A device product:o1sxxx model:SM_G991B device:o1s transport_id:5',
    'ZX1G22 unauthorized usb:1-1',
    'emulator-5554 offline',
    '* daemon not running; starting now at tcp:5037',
    '',
  ].join('\n')), [
    { serial: 'R58M123456A', state: 'device', product: 'o1sxxx', model: 'SM_G991B', device: 'o1s' },
    { serial: 'ZX1G22', state: 'unauthorized' },
    { serial: 'emulator-5554', state: 'offline' },
  ]);
});

test('extracts device identity, Android version, hardware and read-only resource details', () => {
  const details = parseAndroidDeviceDetails({
    properties: [
      '[ro.product.manufacturer]: [Samsung]',
      '[ro.product.brand]: [samsung]',
      '[ro.product.model]: [SM-G991B]',
      '[ro.product.name]: [o1sxxx]',
      '[ro.product.device]: [o1s]',
      '[ro.soc.model]: [Exynos 2100]',
      '[ro.build.version.release]: [14]',
      '[ro.build.version.sdk]: [34]',
      '[ro.product.cpu.abi]: [arm64-v8a]',
    ].join('\n'),
    kernel: '5.10.198-android13\n',
    meminfo: 'MemTotal:        8156320 kB\nMemAvailable:    4096000 kB\n',
    display: 'Physical size: 1080x2400\nOverride size: 720x1600\n',
    storage: 'Filesystem 1K-blocks Used Available Use% Mounted on\n/dev/block/dm-42 123456 100 123356 1% /data\n',
  });
  assert.deepEqual(details, {
    manufacturer: 'Samsung',
    brand: 'samsung',
    model: 'SM-G991B',
    name: 'o1sxxx',
    device: 'o1s',
    processor: 'Exynos 2100',
    android: '14',
    apiLevel: '34',
    arch: 'arm64-v8a',
    kernel: '5.10.198-android13',
    resolution: '720x1600',
    ramTotalBytes: 8156320 * 1024,
    ramAvailableBytes: 4096000 * 1024,
    storageTotalBytes: 123456 * 1024,
    storageAvailableBytes: 123356 * 1024,
  });
});
