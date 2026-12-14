// MY_IA · Escritorio Windows x64 (Electron)
// - Arranca el backend MY_IA empaquetado (server.cjs, ELECTRON_RUN_AS_NODE)
//   en loopback interno (solo esta máquina, sin acceso web), y carga la web servida por él.
// - Puente local por IPC (bridge.cjs): sin puertos expuestos a Internet.
// - Los modelos de IA NO van en el instalador: se conectan por .env.
const { app, BrowserWindow, dialog, ipcMain, shell, screen } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { spawn } = require('node:child_process');
const http = require('node:http');
const { detectTools, launchDetached, compileSketch, unityExe, blenderExe } = require('./bridge.cjs');

const isDev = !app.isPackaged;
const API_PORT = process.env.API_PORT || '8000';
let apiChild = null;
let mainWindow = null;

function myiaDataRoot() {
  // Datos del usuario fuera de Program Files: Documentos\My_AI (Proyectos, .env opcional)
  const docs = app.getPath('documents');
  const root = path.join(docs, 'My_AI');
  fs.mkdirSync(root, { recursive: true });
  return root;
}
function bundledServerPath() {
  if (isDev) return path.join(__dirname, '..', '..', 'services', 'api', 'src', 'server.mjs');
  return path.join(process.resourcesPath, 'server.cjs');
}
function webDistPath() {
  if (isDev) return path.join(__dirname, '..', 'web', 'dist');
  return path.join(process.resourcesPath, 'web-dist');
}
function repoRootDev() { return path.join(__dirname, '..', '..'); }

function healthCheck() {
  return new Promise((resolve) => {
    const req = http.get(`http://127.0.0.1:${API_PORT}/api/health`, (res) => { res.resume(); resolve(res.statusCode === 200); });
    req.on('error', () => resolve(false)); req.setTimeout(1500, () => { req.destroy(); resolve(false); });
  });
}
async function waitHealthy(ms = 45000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await healthCheck()) return true; await new Promise((r) => setTimeout(r, 200)); }
  return false;
}
function startApi() {
  const root = isDev ? repoRootDev() : myiaDataRoot();
  const env = {
    ...process.env,
    ELECTRON_RUN_AS_NODE: '1',
    API_PORT,
    MYIA_ROOT: root,
    MYIA_DATA_DIR: path.join(root, '.myia-data'),
    MYIA_PROJECTS_DIR: process.env.MYIA_PROJECTS_DIR || path.join(root, 'Proyectos'),
    MYIA_WEB_DIST: webDistPath(),
    MYIA_MODELS_DIR: process.env.MYIA_MODELS_DIR || (fs.existsSync(String.raw`D:\My_AI\Modelos_AI`) ? String.raw`D:\My_AI\Modelos_AI` : path.join(root, 'Modelos_AI')),
  };
  apiChild = spawn(process.execPath, [bundledServerPath()], { env, windowsHide: true, stdio: 'inherit' });
  apiChild.on('exit', (code) => { if (code && mainWindow) console.error('[MY_IA API] salió con código', code); });
}

function createWindow() {
  // Tamaño según el monitor real (p. ej. 1024x728 útil en un 19"): nunca desborda la pantalla.
  const wa = screen.getPrimaryDisplay().workAreaSize;
  const winW = Math.max(640, Math.min(1280, wa.width - 16));
  const winH = Math.max(480, Math.min(800, wa.height - 16));
  mainWindow = new BrowserWindow({
    width: winW, height: winH, minWidth: 640, minHeight: 480,
    title: 'MY_IA',
    backgroundColor: '#050b1a',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:\/\//.test(url) && !url.includes('127.0.0.1')) { shell.openExternal(url); return { action: 'deny' }; } return { action: 'allow' }; });
  const devUrl = process.env.MYIA_DEV_URL;
  mainWindow.loadURL(devUrl || `http://127.0.0.1:${API_PORT}/`);
  mainWindow.on('closed', () => { mainWindow = null; });
}

// --- Puente local (IPC allowlist) ---
ipcMain.handle('myia:detectTools', async () => detectTools());
ipcMain.handle('myia:launchTool', async (_e, kind) => {
  const exe = kind === 'blender' ? blenderExe() : unityExe();
  if (!exe) return { ok: false, error: `${kind} no detectado en este equipo.` };
  const { response } = await dialog.showMessageBox(mainWindow, {
    type: 'question', buttons: ['Cancelar', 'Abrir'],
    defaultId: 0, cancelId: 0,
    title: 'MY_IA · Puente local',
    message: `¿Abrir ${kind === 'blender' ? 'Blender 5.3' : 'Unity 6'}?\n${exe}`,
  });
  if (response !== 1) return { ok: false, cancelled: true };
  const pid = launchDetached(exe, kind === 'blender' ? [] : []);
  return { ok: true, pid, exe };
});
ipcMain.handle('myia:compile', async (_e, payload) => {
  const { response } = await dialog.showMessageBox(mainWindow, {
    type: 'warning', buttons: ['Cancelar', 'Compilar'],
    defaultId: 0, cancelId: 0,
    title: 'MY_IA · Compilar',
    message: `¿Compilar el sketch para «${payload?.board || 'placa'}»?\nCompilar NO carga nada a la placa: subir el firmware se hace aparte, tras verificar modelo y voltaje.`,
  });
  if (response !== 1) return { ok: false, cancelled: true };
  return compileSketch({ board: payload?.board, code: String(payload?.code || ''), workRoot: path.join(myiaDataRoot(), 'compilaciones') });
});
ipcMain.handle('myia:openFolder', async (_e, p) => {
  const allowed = [myiaDataRoot(), String.raw`D:\My_AI\Proyectos`, String.raw`D:\My_AI`];
  const target = path.resolve(String(p || ''));
  if (!allowed.some((a) => target === a || target.startsWith(path.resolve(a) + path.sep))) return { ok: false, error: 'Carpeta fuera de las rutas permitidas de MY_IA.' };
  await shell.openPath(target);
  return { ok: true };
});

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) { app.quit(); }
app.on('second-instance', () => { if (mainWindow) { if (mainWindow.isMinimized()) mainWindow.restore(); mainWindow.focus(); } });

app.whenReady().then(async () => {
  if (!(await healthCheck())) {
    startApi();
    const ok = await waitHealthy();
    if (!ok) dialog.showErrorBox('MY_IA', 'El backend local no arrancó. Cierra MY_IA si quedó abierto y reintenta.');
  }
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('quit', () => { try { apiChild?.kill(); } catch { /* noop */ } });
