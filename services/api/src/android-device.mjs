export function parseAdbDevices(output) {
  return String(output || '').split(/\r?\n/).flatMap((line) => {
    const match = line.trim().match(/^(\S+)\s+(\S+)(?:\s+(.*))?$/);
    if (!match || match[1] === 'List' || match[1].startsWith('*')) return [];
    const attributes = Object.fromEntries(
      Array.from((match[3] || '').matchAll(/(?:^|\s)(product|model|device):([^\s]+)/g), ([, key, value]) => [key, value]),
    );
    return [{ serial: match[1], state: match[2], ...attributes }];
  });
}

export function parseAndroidDeviceDetails({ properties = '', kernel = '', meminfo = '', display = '', storage = '' } = {}) {
  const props = Object.fromEntries(
    String(properties).split(/\r?\n/).flatMap((line) => {
      const match = line.match(/^\[([^\]]+)\]:\s*\[(.*)\]$/);
      return match ? [[match[1], match[2]]] : [];
    }),
  );
  const firstValue = (...keys) => keys.map((key) => props[key]).find(Boolean) || '';
  const memValue = (key) => {
    const value = String(meminfo).match(new RegExp(`^${key}:\\s+(\\d+)\\s+kB$`, 'mi'))?.[1];
    return value ? Number(value) * 1024 : null;
  };
  const displayLines = String(display).match(/(?:Physical|Override) size:\s*\d+x\d+/g) || [];
  const resolution = displayLines.find((line) => line.startsWith('Override')) || displayLines[0] || '';
  const resolutionMatch = resolution.match(/(\d+x\d+)/);
  const storageLine = String(storage).split(/\r?\n/).find((line) => /(?:^|\s)\/data(?:\s|$)/.test(line) && !/Mounted\s+on/i.test(line));
  const storageColumns = storageLine?.trim().split(/\s+/) || [];
  const toBytes = (value) => /^\d+$/.test(value || '') ? Number(value) * 1024 : null;

  return {
    manufacturer: firstValue('ro.product.manufacturer'),
    brand: firstValue('ro.product.brand'),
    model: firstValue('ro.product.marketname', 'ro.product.model'),
    name: firstValue('ro.product.marketname', 'ro.product.name', 'ro.product.device'),
    device: firstValue('ro.product.device'),
    processor: firstValue('ro.soc.model', 'ro.hardware', 'ro.board.platform', 'ro.product.board'),
    android: firstValue('ro.build.version.release'),
    apiLevel: firstValue('ro.build.version.sdk'),
    arch: firstValue('ro.product.cpu.abi'),
    kernel: String(kernel).trim().split(/\r?\n/)[0] || '',
    resolution: resolutionMatch?.[1] || '',
    ramTotalBytes: memValue('MemTotal'),
    ramAvailableBytes: memValue('MemAvailable'),
    storageTotalBytes: toBytes(storageColumns[1]),
    storageAvailableBytes: toBytes(storageColumns[3]),
  };
}
