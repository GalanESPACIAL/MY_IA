// Puente local MY_IA (solo proceso principal de Electron, sin HTTP expuesto).
// Operaciones allowlist: detectar herramientas/puertos, lanzar Unity/Blender
// y compilar, SIEMPRE tras confirmación del usuario.
const fs = require('node:fs');
const path = require('node:path');
const { execFile, spawn } = require('node:child_process');

function firstExisting(list) { return list.find((p) => p && fs.existsSync(p)) || null; }

function unityExe() {
  const dir = String.raw`C:\Program Files\Unity\Hub\Editor`;
  if (!fs.existsSync(dir)) return null;
  const eds = fs.readdirSync(dir).map((d) => path.join(dir, d, 'Editor', 'Unity.exe')).filter((p) => fs.existsSync(p));
  return eds.sort().pop() || null;
}
function blenderExe() {
  return firstExisting([
    String.raw`D:\Blender_INSTALADO\blender.exe`,
    String.raw`C:\Program Files\Blender Foundation\Blender 5.3\blender.exe`,
    String.raw`C:\Program Files\Blender Foundation\Blender 4.2\blender.exe`,
  ]);
}
function run(file, args, timeout = 120000) {
  return new Promise((resolve) => {
    execFile(file, args, { timeout, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({ ok: !err, out: String(stdout || '') + String(stderr || '') });
    });
  });
}
async function comPorts() {
  const r = await run('powershell.exe', ['-NoProfile', '-Command',
    "Get-CimInstance Win32_PnPEntity | Where-Object { $_.Name -match '\\(COM\\d+\\)' } | ForEach-Object { $_.Name }"], 12000);
  return r.ok ? r.out.split(/\r?\n/).map((s) => s.trim()).filter(Boolean) : [];
}

async function androidInfo() {
  const adbV = await run('adb', ['--version'], 8000);
  const fbV = await run('fastboot', ['--version'], 8000);
  const devices = [];
  if (adbV.ok) {
    const devs = await run('adb', ['devices'], 15000);
    const m = devs.out.match(/([A-Za-z0-9:_.\-]+)\s+device\b/);
    if (m) {
      const serial = m[1];
      const gp = async (k) => { const r = await run('adb', ['-s', serial, 'shell', 'getprop', k], 15000); return r.out.trim().split(/\r?\n/)[0] || ''; };
      devices.push({ serial, state: 'device', manufacturer: await gp('ro.product.manufacturer'), model: await gp('ro.product.model'), android: await gp('ro.build.version.release'), arch: await gp('ro.product.cpu.abi') });
    }
  }
  return { adb: { available: adbV.ok }, fastboot: { available: fbV.ok }, devices };
}

async function detectTools() {
  const home = process.env.USERPROFILE || '';
  const pio = firstExisting([path.join(home, '.platformio', 'penv', 'Scripts', 'pio.exe')]);
  const arduino = firstExisting([path.join(home, 'AppData', 'Local', 'Programs', 'arduino-cli', 'arduino-cli.exe')]);
  const vs = firstExisting([String.raw`D:\Visual_Studio_Community_INSTALADO_01`, String.raw`C:\Program Files\Microsoft Visual Studio\2022\Community`]);
  const blender = blenderExe();
  const bver = blender ? await run(blender, ['--version'], 15000) : { ok: false, out: '' };
  return {
    unity: { available: Boolean(unityExe()), path: unityExe() },
    blender: { available: Boolean(blender), path: blender, version: bver.ok ? bver.out.split(/\r?\n/)[0] : '' },
    visualStudio: { available: Boolean(vs), path: vs },
    platformio: { available: Boolean(pio), path: pio },
    arduinoCli: { available: Boolean(arduino), path: arduino },
    comPorts: await comPorts(),
    android: await androidInfo(),
    checkedAt: new Date().toISOString(),
  };
}

function launchDetached(exe, args = []) {
  const child = spawn(exe, args, { detached: true, stdio: 'ignore', windowsHide: false });
  child.unref();
  return child.pid;
}

/** Compila un sketch: arduino-cli si existe; si no PlatformIO con platformio.ini mínimo. */
async function compileSketch({ board = 'Arduino Uno', code = '', workRoot }) {
  const tools = await detectTools();
  const slug = String(board).toLowerCase().includes('esp') ? 'esp32' : 'uno';
  const dir = path.join(workRoot, `compile-${slug}-${Date.now()}`);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'sketch.ino'), code);
  if (tools.arduinoCli.available) {
    const fqbn = slug === 'esp32' ? 'esp32:esp32:esp32dev' : 'arduino:avr:uno';
    const r = await run(tools.arduinoCli.path, ['compile', '--fqbn', fqbn, dir], 300000);
    return { tool: 'arduino-cli', dir, ...r, out: r.out.slice(-6000) };
  }
  if (tools.platformio.available) {
    fs.writeFileSync(path.join(dir, 'platformio.ini'), `[env:myia]\nplatform = ${slug === 'esp32' ? 'espressif32' : 'atmelavr'}\nboard = ${slug === 'esp32' ? 'esp32dev' : 'uno'}\nframework = arduino\n`);
    const r = await run(tools.platformio.path, ['run', '-d', dir], 600000);
    return { tool: 'platformio', dir, ...r, out: r.out.slice(-6000) };
  }
  return { ok: false, tool: null, dir, out: 'Ni arduino-cli ni PlatformIO están instalados. Instálalos (con tu autorización) y reintenta. No se ha cargado nada a ninguna placa.' };
}

module.exports = { detectTools, launchDetached, compileSketch, unityExe, blenderExe };
