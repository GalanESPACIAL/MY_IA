import JSZip from 'jszip';
import zlib from 'node:zlib';

// PNG sólido mínimo (para texturas Minecraft 16x16 sin dependencias)
const CRC_TABLE = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(buf) { let c = 0xffffffff; for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
export function solidPng(size, rgb) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.alloc(size * (size * 3 + 1));
  for (let y = 0; y < size; y++) { const row = y * (size * 3 + 1); raw[row] = 0; for (let x = 0; x < size; x++) { const o = row + 1 + x * 3; raw[o] = rgb[0]; raw[o + 1] = rgb[1]; raw[o + 2] = rgb[2]; } }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
// Pixel-art procedural determinista (piel/pelaje/armadura): base + variantes de sombra y brillo + moteado.
export function pixelArtPng(size = 64, palette = [[64, 160, 255]], seed = 7) {
  const px = (x, y) => {
    let s = (seed * 73856093 ^ x * 19349663 ^ y * 83492791) >>> 0;
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.alloc(size * (size * 3 + 1));
  const shade = (c, f) => c.map((v) => Math.max(0, Math.min(255, Math.round(v * f))));
  for (let y = 0; y < size; y++) {
    const row = y * (size * 3 + 1); raw[row] = 0;
    for (let x = 0; x < size; x++) {
      const base = palette[Math.floor(px(x >> 3, y >> 3) * palette.length) % palette.length];
      const v = px(x, y);
      const grad = 0.72 + 0.5 * (1 - y / size);
      let c = shade(base, grad * (0.88 + 0.24 * v));
      if (v > 0.955) c = shade(base, 1.55); // brillos
      else if (v < 0.06) c = shade(base, 0.45); // sombras profundas
      const o = row + 1 + x * 3;
      raw[o] = c[0]; raw[o + 1] = c[1]; raw[o + 2] = c[2];
    }
  }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const HEX = /^#?([0-9a-f]{6})$/i;
export const hexRgb = (hex, fallback = [64, 160, 255]) => { const m = String(hex || '').match(HEX); return m ? [parseInt(m[1].slice(0, 2), 16), parseInt(m[1].slice(2, 4), 16), parseInt(m[1].slice(4, 6), 16)] : fallback; };
const uuid = () => globalThis.crypto.randomUUID();

export async function buildMinecraftAddon({ name, creatureName, identifier, health = 20, damage = 3, color = '#4080ff', hostile = true, color2 = '', textureSize = 64, geometry = 'creature' }) {
  const bpId = uuid(), rpId = uuid(), modId = uuid();
  const texSize = Math.max(16, Math.min(64, Number(textureSize) || 64));
  const palette = [hexRgb(color), hexRgb(color2 || '#22c55e'), hexRgb('#1b1f2a')];
  const geoId = `geometry.myia.${identifier}`;
  const bp = new JSZip(), rp = new JSZip();
  const bpManifest = { format_version: 2, header: { name: `${name} BP`, description: `Behaviour pack generado por MY_IA: ${creatureName}`, uuid: bpId, version: [1, 0, 0], min_engine_version: [1, 20, 0] }, modules: [{ type: 'data', uuid: modId, version: [1, 0, 0] }], dependencies: [{ uuid: rpId, version: [1, 0, 0] }] };
  const rpManifest = { format_version: 2, header: { name: `${name} RP`, description: `Resource pack generado por MY_IA: ${creatureName}`, uuid: rpId, version: [1, 0, 0], min_engine_version: [1, 20, 0] }, modules: [{ type: 'resources', uuid: uuid(), version: [1, 0, 0] }] };
  bp.file('manifest.json', JSON.stringify(bpManifest, null, 2));
  rp.file('manifest.json', JSON.stringify(rpManifest, null, 2));
  const entityId = `myia:${identifier}`;
  bp.file(`entities/${identifier}.entity.json`, JSON.stringify({
    format_version: '1.21.0',
    'minecraft:entity': {
      description: { identifier: entityId, is_spawnable: true, is_summonable: true, is_experimental: false },
      components: {
        'minecraft:type_family': { family: ['myia_creature', hostile ? 'monster' : 'animal'] },
        'minecraft:health': { value: health, max: health },
        'minecraft:attack': { damage: damage },
        ...(hostile ? { 'minecraft:behavior.melee_attack': { priority: 4, speed_multiplier: 1.1, track_target: true }, 'minecraft:behavior.nearest_attackable_target': { priority: 2, must_see: true } } : { 'minecraft:behavior.random_stroll': { priority: 6, speed_multiplier: 0.8 } }),
        'minecraft:movement': { value: 0.25 },
        'minecraft:navigation.walk': { can_path_over_water: false },
        'minecraft:physics': {},
        'minecraft:collision_box': { width: 0.6, height: 1.2 },
      },
    },
  }, null, 2));
  // Huevo de aparición (item) + receta
  bp.file(`items/${identifier}_spawn_egg.json`, JSON.stringify({ format_version: '1.21.0', 'minecraft:item': { description: { identifier: `myia:${identifier}_spawn_egg`, menu_category: 'spawn_eggs' }, components: { 'minecraft:spawn_egg': { entity: entityId, base_color: color, overlay_color: '#ffffff' } } } }, null, 2));
  bp.file(`recipes/${identifier}_spawn_egg.json`, JSON.stringify({ format_version: '1.20.80', 'minecraft:recipe_shaped': { description: { identifier: `myia:${identifier}_spawn_egg_recipe` }, tags: ['crafting_table'], pattern: [' X ', 'XYX', ' X '], key: { X: { item: 'minecraft:bone' }, Y: { item: 'minecraft:egg' } }, result: { item: `myia:${identifier}_spawn_egg`, count: 1 } } }, null, 2));
  rp.file(`textures/entity/${identifier}.png`, pixelArtPng(texSize, palette, identifier.length + texSize));
  // Geometría Bedrock real (.geo.json) referenciada por la entidad cliente
  const cube = (origin, size, uv) => ({ origin, size, uv });
  rp.file(`models/entity/${identifier}.geo.json`, JSON.stringify({
    format_version: '1.12.0',
    'minecraft:geometry': [{
      description: { identifier: geoId, texture_width: texSize, texture_height: texSize, visible_bounds_width: 3, visible_bounds_height: 3.5, visible_bounds_offset: [0, 1.5, 0] },
      bones: [
        { name: 'body', pivot: [0, 12, 0], cubes: [cube([-4, 6, -2], [8, 6, 4], [0, 16])] },
        { name: 'head', parent: 'body', pivot: [0, 12, 0], cubes: [cube([-3, 12, -3], [6, 6, 6], [0, 0])] },
        { name: 'arm_right', parent: 'body', pivot: [4, 11, 0], cubes: [cube([4, 5, -1.5], [2, 6, 3], [32, 16])] },
        { name: 'arm_left', parent: 'body', pivot: [-4, 11, 0], cubes: [cube([-6, 5, -1.5], [2, 6, 3], [40, 16])] },
        { name: 'leg_right', parent: 'body', pivot: [2, 6, 0], cubes: [cube([0.5, 0, -1.5], [3, 6, 3], [0, 32])] },
        { name: 'leg_left', parent: 'body', pivot: [-2, 6, 0], cubes: [cube([-3.5, 0, -1.5], [3, 6, 3], [12, 32])] },
      ],
    }],
  }, null, 2));
  rp.file(`animations/${identifier}.animation.json`, JSON.stringify({
    format_version: '1.10.0',
    animations: {
      [`animation.myia.${identifier}_idle`]: {
        loop: true, animation_length: 4,
        bones: {
          body: { rotation: { '0.0': [0, 0, 0], '2.0': [0, 8, 0], '4.0': [0, 0, 0] } },
          head: { rotation: { '0.0': [0, 0, 0], '1.0': [-12, 18, 0], '2.0': [0, 0, 0], '3.0': [10, -18, 0], '4.0': [0, 0, 0] } },
          arm_right: { rotation: { '0.0': [0, 0, 0], '2.0': [0, 0, -22], '4.0': [0, 0, 0] } },
          arm_left: { rotation: { '0.0': [0, 0, 0], '2.0': [0, 0, 22], '4.0': [0, 0, 0] } },
        },
      },
    },
  }, null, 2));
  rp.file(`entity/${identifier}.entity.json`, JSON.stringify({ format_version: '1.10.0', 'minecraft:client_entity': { description: { identifier: entityId, geometry: { default: geoId }, materials: { default: 'entity_alphatest' }, textures: { default: `textures/entity/${identifier}` }, render_controllers: ['controller.render.default'], animations: { idle: `animation.myia.${identifier}_idle` }, scripts: { animate: ['idle'] } } } }, null, 2));
  rp.file('pack_icon.png', solidPng(64, hexRgb(color)));
  bp.file('pack_icon.png', solidPng(64, hexRgb(color)));
  bp.file('README_MYIA.txt', `Complemento Bedrock generado por MY_IA.\nCriatura: ${creatureName} (${entityId})\nSalud: ${health} · Daño: ${damage} · Hostil: ${hostile}\nValidación: manifiestos format_version 2, dependencias BP->RP presentes.\nInstala el .mcaddon en Minecraft Bedrock (toca/abre el archivo con el juego instalado).`);
  const rpBuf = await rp.generateAsync({ type: 'nodebuffer' });
  const addon = new JSZip();
  addon.folder('bp').file('manifest.json', JSON.stringify(bpManifest, null, 2));
  // .mcaddon = ZIP con BP y RP dentro; se incluye el RP como carpeta rp/
  const bpBuf = await bp.generateAsync({ type: 'nodebuffer' });
  addon.file(`${identifier}_bp.mcpack`, bpBuf);
  addon.file(`${identifier}_rp.mcpack`, rpBuf);
  rp.file('README.txt', 'Resource pack MY_IA');
  return { mcaddon: await addon.generateAsync({ type: 'nodebuffer' }), mcpack: rpBuf, bpManifest, rpManifest };
}

const REQ = {
  '2d': { min: 'Windows 10/11 · 4 GB RAM · GPU integrada (Intel HD 520 o equiv.) · 500 MB', rec: 'Windows 10/11 · 8 GB RAM · GTX 1050 / RX 560 o superior · SSD' },
  '3d': { min: 'Windows 10/11 · 8 GB RAM · GTX 1050 / RX 560 2 GB · 2 GB', rec: 'Windows 10/11 · 16 GB RAM · RTX 2060 / RX 5700 6 GB · SSD' },
  'rpg': { min: 'Windows 10/11 · 8 GB RAM · GTX 1050 2 GB · 3 GB', rec: 'Windows 10/11 · 16 GB RAM · RTX 3060 8 GB · SSD NVMe' },
  default: { min: 'Windows 10/11 · 4 GB RAM · GPU integrada · 500 MB', rec: 'Windows 10/11 · 8 GB RAM · GTX 1650 / RX 580 · SSD' },
};

export async function buildSkeleton({ projectName, engine, genre, controls = [], players = 1 }) {
  const zip = new JSZip();
  const req = REQ[genre] || REQ.default;
  const controlsText = (controls.length ? controls : ['teclado']).join(', ');
  const report = `# Informe de requisitos — ${projectName}\n\nMotor: ${engine}\nGénero: ${genre}\nControles: ${controlsText}\nJugadores: ${players}\n\n## Mínimos\n${req.min}\n\n## Recomendados\n${req.rec}\n\nResolución objetivo: 1920x1080 (perfiles configurables).\nNota: la compatibilidad 32/64 bits depende del motor y las dependencias; Unity 6 puede exportar Windows 64-bit. Este esqueleto no promete builds que el motor no soporte.\n`;
  zip.file('README_MYIA.md', report);
  if (engine === 'unity') {
    zip.file('Assets/Scripts/MyIA/PlayerController.cs.txt', `// MY_IA · ${projectName}\n// Renombra a .cs y colócalo en Assets/Scripts en Unity 6.\nusing UnityEngine;\n\n[RequireComponent(typeof(Rigidbody))]\npublic class PlayerController : MonoBehaviour\n{\n    [Header("Controles (${controlsText}) · Jugadores: ${players}")]\n    public float speed = 6f;\n    public float jumpForce = 7f;\n    private Rigidbody rb; private bool grounded;\n\n    void Awake() => rb = GetComponent<Rigidbody>();\n    void Update()\n    {\n        float h = Input.GetAxisRaw("Horizontal");\n        float v = Input.GetAxisRaw("Vertical");\n        rb.velocity = new Vector3(h * speed, rb.velocity.y, v * speed);\n        if (Input.GetKeyDown(KeyCode.Space) && grounded) { rb.AddForce(Vector3.up * jumpForce, ForceMode.Impulse); grounded = false; }\n        if (Input.GetKeyDown(KeyCode.Mouse0)) Attack();\n    }\n    void Attack() { /* MY_IA: implementa tu ataque aquí */ }\n    void OnCollisionEnter(Collision c) { if (c.gameObject.CompareTag("Ground")) grounded = true; }\n}\n`);
    zip.file('Assets/Scripts/MyIA/GameManager.cs.txt', `using UnityEngine;\n\npublic class GameManager : MonoBehaviour\n{\n    public static GameManager Instance { get; private set; }\n    void Awake() => Instance = this;\n    void Start() => Debug.Log("MY_IA · ${projectName} iniciado");\n}\n`);
    zip.file('GUIA_UNITY.txt', '1) Crea un proyecto Unity 6 (6000.6.12f1).\n2) Copia Assets/ a la carpeta del proyecto.\n3) Crea escena, suelo (tag Ground), cubo/personaje con Rigidbody + PlayerController.\n4) Juego > Play.\nPara exportar: File > Build Settings > Windows x64.');
  } else if (engine === 'android') {
    zip.file('settings.gradle', `pluginManagement { repositories { google(); mavenCentral(); gradlePluginPortal() } }\ninclude ':app'\n`);
    zip.file('build.gradle', `// MY_IA · ${projectName} (plantilla Gradle)\nplugins {\n    id 'com.android.application' version '8.5.2' apply false\n}\n`);
    zip.file('app/build.gradle', `plugins { id 'com.android.application' }\nandroid {\n    namespace 'com.myia.app'\n    compileSdk 35\n    defaultConfig { applicationId 'com.myia.app'; minSdk 26; targetSdk 35; versionCode 1; versionName '1.0' }\n}\ndependencies { implementation 'androidx.appcompat:appcompat:1.7.0' }\n`);
    zip.file('app/src/main/AndroidManifest.xml', `<?xml version="1.0" encoding="utf-8"?>\n<manifest xmlns:android="http://schemas.android.com/apk/res/android">\n    <application android:label="@string/app_name" android:theme="@style/Theme.AppCompat.Light.NoActionBar">\n        <activity android:name=".MainActivity" android:exported="true">\n            <intent-filter><action android:name="android.intent.action.MAIN" /><category android:name="android.intent.category.LAUNCHER" /></intent-filter>\n        </activity>\n    </application>\n</manifest>\n`);
    zip.file('app/src/main/java/com/myia/app/MainActivity.java', `package com.myia.app;\nimport android.os.Bundle;\nimport android.widget.TextView;\nimport androidx.appcompat.app.AppCompatActivity;\npublic class MainActivity extends AppCompatActivity {\n    @Override protected void onCreate(Bundle b) { super.onCreate(b); TextView t = new TextView(this); t.setText("MY_IA · ${projectName}"); setContentView(t); }\n}\n`);
    zip.file('app/src/main/res/values/strings.xml', `<?xml version="1.0" encoding="utf-8"?><resources><string name="app_name">${projectName}</string></resources>\n`);
    zip.file('README_ANDROID.md', `# MY_IA · Proyecto Android (APK) — ${projectName}\n\n## Compilar el APK\n1. Instala Android Studio (o solo SDK de línea de comandos) y genera el Gradle wrapper: \`gradle wrapper\` (requiere Gradle instalado) o abre el proyecto en Android Studio.\n2. Compila: \`gradlew assembleDebug\` (APK de depuración en app/build/outputs/apk/debug/).\n3. Instala en un dispositivo SOLO con tu confirmación: activa Depuración USB y usa \`adb install app-debug.apk\`.\n\n## AOSP / ROM personalizadas (arquitectura, no atajos)\n- AOSP exige Linux, decenas de GB de checkout y un dispositivo con árbol de dispositivo (device tree) y kernel compatibles; no es un "APK" ni funciona en cualquier teléfono.\n- MY_IA **no desbloquea bootloaders ni flashea** dispositivos automáticamente. Antes de cualquier cambio de sistema: identifica fabricante/modelo/arquitectura (pestaña Inyectar Código), haz copia de seguridad de tus datos y confirma expresamente.\n- No prometemos acelerar un teléfono borrando apps: mide con herramientas de rendimiento y revisa qué se puede deshabilitar sin romper el sistema.\n`);
  } else {
    zip.file('index.html', `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${projectName}</title><style>body{margin:0;background:#050b1a;color:#e6f6ff;font-family:system-ui}canvas{display:block;margin:12px auto;border:2px solid #22d3ee;border-radius:12px}#hud{text-align:center}</style></head><body><div id="hud">MY_IA · ${projectName} — Controles: ${controlsText} · Jugadores: ${players} · WASD/flechas + ratón para disparar</div><canvas id="g" width="960" height="540"></canvas><script src="game.js"></script></body></html>\n`);
    zip.file('game.js', `// MY_IA · ${projectName} — minijuego web jugable (canvas)\nconst c=document.getElementById('g'),x=c.getContext('2d');\nconst p={x:80,y:430,w:36,h:52,s:4};const keys={};const shots=[];let score=0;\naddEventListener('keydown',e=>keys[e.key.toLowerCase()]=1);addEventListener('keyup',e=>keys[e.key.toLowerCase()]=0);\nc.addEventListener('click',e=>{const r=c.getBoundingClientRect();shots.push({x:p.x+18,y:p.y+10,vx:(e.clientX-r.left-(p.x+18))*.06,vy:(e.clientY-r.top-(p.y+10))*.06});});\nfunction loop(){x.fillStyle='#071224';x.fillRect(0,0,960,540);x.fillStyle='#22d3ee';x.fillRect(0,500,960,40);\n if(keys['a']||keys['arrowleft'])p.x-=p.s; if(keys['d']||keys['arrowright'])p.x+=p.s;\n if((keys['w']||keys['arrowup'])&&p.y>=420)p.y-=140; p.y=Math.min(448,p.y+4);\n x.fillStyle='#f472b6';x.fillRect(p.x,p.y,p.w,p.h);\n shots.forEach(s=>{s.x+=s.vx;s.y+=s.vy;x.fillStyle='#fff';x.fillRect(s.x,s.y,6,6)});\n x.fillStyle='#e6f6ff';x.font='18px system-ui';x.fillText('Puntos: '+score+'  ·  Recoge disparando a los círculos (próximo paso)',14,26);\n requestAnimationFrame(loop);} loop();\n`);
    zip.file('LEEME.txt', 'Abre index.html en el navegador. Sin dependencias.');
  }
  if (engine !== 'android') zip.file('STEAM_PREPARACION.txt', `MY_IA · Preparación para Steam (guía, sin publicar nada)
Proyecto: ${projectName} · Motor: ${engine}

1) Cuenta Steamworks (partner.steampowered.com) y pago de la cuota de publicación que exija Valve en su momento (no gestionado por MY_IA).
2) Estructura de contenido (depot): un build Windows x64 probado (Unity Build Settings > Windows > x64, o el ejecutable de tu motor).
3) Imágenes de cápsula y capturas según las especificaciones vigentes de Steamworks (revisa la guía oficial al subirlas; no se fijan tamaños aquí para no quedar obsoletos).
4) Logros/estadísticas: vía Steamworks SDK si tu juego los usa (no incluido en este esqueleto).
5) Prueba el build en una máquina limpia antes de subirlo a un depot de pruebas; genera también una versión ZIP portable de respaldo.
6) Informe de requisitos de este proyecto: ver README_MYIA.md.
`);
  return { buffer: await zip.generateAsync({ type: 'nodebuffer' }), report };
}

export function electricalCalc({ voltage, current, resistance } = {}) {
  const V = voltage !== '' && voltage != null ? Number(voltage) : null;
  const I = current !== '' && current != null ? Number(current) : null;
  const R = resistance !== '' && resistance != null ? Number(resistance) : null;
  const given = [V, I, R].filter((v) => v !== null && Number.isFinite(v));
  if (given.length < 2) return { error: 'Faltan valores: introduce al menos dos de tensión (V), corriente (A) o resistencia (Ω). MY_IA no inventa valores eléctricos.' };
  let v = V, i = I, r = R;
  if (v === null) v = i * r;
  if (i === null) i = v / r;
  if (r === null) r = v / i;
  if (![v, i, r].every((n) => Number.isFinite(n))) return { error: 'Valores no válidos (división por cero).' };
  const power = v * i;
  return {
    voltage_V: +v.toFixed(4), current_A: +i.toFixed(4), resistance_ohm: +r.toFixed(4), power_W: +power.toFixed(4),
    formulas: ['P = V · I  →  Potencia (W)', 'V = I · R  (ley de Ohm)  →  Tensión (V)', 'I = V / R  →  Corriente (A)', 'R = V / I  →  Resistencia (Ω)'],
    warnings: ['Diseño generado por software: NO está validado físicamente.', 'Verifica calibre de cables, protecciones (fusibles/magnetotérmicos) y puesta a tierra antes de conectar a red.', 'Trabajos con tensión de red: hazlos con la instalación sin energía o por personal cualificado.'],
  };
}

export function arduinoSketch({ board = 'Arduino Uno', title = 'Proyecto MY_IA', ledPin = 13, sensorPin = 'A0', sensorType = 'analógico', baud = 9600, intervalMs = 500 } = {}) {
  const isEsp = /esp32/i.test(board);
  return {
    filename: `${title.toLowerCase().replace(/[^a-z0-9]+/g, '_') || 'myia'}.ino`,
    content: `/* MY_IA · ${title}\n   Placa: ${board}\n   Sensor/entrada: ${sensorType} en pin ${sensorPin}\n   SEGURIDAD: confirma el voltaje de tu placa (Arduino Uno 5V · ESP32 3.3V) antes de conectar.\n   No conectes 230V a pines sin aislamiento/optoacoplador y protección. */\n${isEsp ? '#include <Arduino.h>\n' : ''}const int LED_PIN = ${Number(ledPin) || 13};\nconst int SENSOR_PIN = ${/^\d+$/.test(String(sensorPin)) ? String(sensorPin) : `'${sensorPin}'`};\nconst unsigned long INTERVAL_MS = ${Number(intervalMs) || 500};\nunsigned long last = 0;\n\nvoid setup() {\n  Serial.begin(${Number(baud) || 9600});\n  pinMode(LED_PIN, OUTPUT);\n  ${isEsp ? '' : 'pinMode(SENSOR_PIN, INPUT);'}\n  Serial.println("MY_IA listo: ${title}");\n}\n\nvoid loop() {\n  unsigned long t = millis();\n  if (t - last >= INTERVAL_MS) {\n    last = t;\n    int lectura = analogRead(SENSOR_PIN);\n    Serial.print("Lectura ${sensorType}: ");\n    Serial.println(lectura);\n    digitalWrite(LED_PIN, lectura > 200 ? HIGH : LOW);\n  }\n}\n`,
  };
}
