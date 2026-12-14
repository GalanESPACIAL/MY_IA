// MY_IA · Relay Web ↔ Setup PC mediante Supabase Realtime (broadcast).
// La página web (estática, p. ej. GitHub Pages) NO puede entrar a este PC:
// publica órdenes en el canal `myia-control`; este backend —que se conecta
// SALIENTE por WebSocket a Supabase con la clave de servidor— las recibe,
// aplica activar/desactivar en sus preferencias locales y responde con el
// estado real de los modelos. Sin SUPABASE_URL + service role en .env, el
// relay queda en `configured:false` y no se abre ninguna conexión.
// Seguridad: las órdenes deben venir de usuarios autenticados de Supabase;
// aplica las políticas de `realtime.messages` de supabase/migrations/0002_realtime.sql
// antes de activar el canal en un proyecto real.
import { cfg } from './lib.mjs';

export function relayConfig() {
  const raw = (process.env.SUPABASE_URL || cfg.supabaseUrl || '').trim().replace(/\/$/, '');
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || cfg.supabaseService || '').trim();
  if (!raw || !key) return { configured: false };
  const wsBase = raw.replace(/^https:/, 'wss:').replace(/^http:/, 'ws:');
  return { configured: true, wsBase: `${wsBase}/realtime/v1/websocket?apikey=${encodeURIComponent(key)}&vsn=2.0.0` };
}

export function createRelay({ onCommand, getState }) {
  const conf = relayConfig();
  const state = { configured: conf.configured, connected: false };
  let ws = null, stopped = false, timer = null, ref = 0;
  const joinRef = '1';
  const nextRef = () => String(++ref);
  function send(obj) { try { if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); } catch { /* noop */ } }
  function broadcastState() {
    if (!state.connected) return;
    send({ event: 'broadcast', topic: 'realtime:myia-control', ref: nextRef(), join_ref: joinRef, payload: { type: 'broadcast', event: 'state', payload: { models: getState(), at: new Date().toISOString() } } });
  }
  function schedule() { if (!stopped) { clearTimeout(timer); timer = setTimeout(connect, 10000); } }
  function connect() {
    if (!conf.configured || stopped) return;
    try { ws = new WebSocket(conf.wsBase); } catch { schedule(); return; }
    ws.onopen = () => {
      state.connected = true;
      send({ event: 'phx_join', topic: 'realtime:myia-control', ref: joinRef, join_ref: joinRef, payload: { config: { broadcast: { ack: true, self: false }, presence: { enabled: false }, private: true } } });
    };
    ws.onmessage = (ev) => {
      let msg; try { msg = JSON.parse(typeof ev.data === 'string' ? ev.data : ''); } catch { return; }
      if (msg.event === 'phx_reply' && msg.payload?.response?.status === 'ok') { broadcastState(); return; }
      if (msg.event === 'broadcast' && msg.payload?.event === 'toggle') {
        try { onCommand(msg.payload.payload || {}); } catch { /* noop */ }
        broadcastState();
      }
      if (msg.event === 'broadcast' && msg.payload?.event === 'request-state') broadcastState();
    };
    ws.onclose = () => { state.connected = false; schedule(); };
    ws.onerror = () => { try { ws.close(); } catch { /* noop */ } };
  }
  const heartbeat = setInterval(() => { if (state.connected) send({ event: 'heartbeat', topic: 'phoenix', ref: nextRef(), payload: {} }); }, 30000);
  if (conf.configured) connect();
  return {
    state,
    broadcastState,
    stop() { stopped = true; clearInterval(heartbeat); clearTimeout(timer); try { ws?.close(); } catch { /* noop */ } },
  };
}
