import { api } from './api';

let currentAudio: HTMLAudioElement | null = null;

export function stopSpeaking() {
  try { currentAudio?.pause(); } catch { /* noop */ }
  try { window.speechSynthesis?.cancel(); } catch { /* noop */ }
}

function browserSpeak(text: string): string {
  if (!('speechSynthesis' in window)) return 'sin-voz';
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'es-ES'; u.rate = 1; u.pitch = 1.05;
  const voices = window.speechSynthesis.getVoices();
  const pick = voices.find((v) => /^es/i.test(v.lang) && /elena|lucia|laura|maria|monica|paulina|female|femenina/i.test(v.name))
    || voices.find((v) => /^es[-_]/i.test(v.lang) && !/male|hombre|pablo|jorge/i.test(v.name))
    || voices.find((v) => /^es/i.test(v.lang));
  if (pick) u.voice = pick;
  window.speechSynthesis.speak(u);
  return pick ? `navegador: ${pick.name}` : 'navegador (voz del sistema)';
}

/** Voz femenina de Airi: Kokoro local si responde; si no, voz del navegador (etiquetado). */
export async function speak(text: string, voice?: string, onMode?: (mode: string) => void): Promise<string> {
  stopSpeaking();
  const blob = await api.ttsBlob(text, voice);
  if (blob && blob.size > 100) {
    currentAudio = new Audio(URL.createObjectURL(blob));
    try { await currentAudio.play(); const mode = 'Kokoro-82M (local)'; onMode?.(mode); return mode; } catch { /* cae al navegador */ }
  }
  const mode = browserSpeak(text);
  onMode?.(mode);
  return mode;
}
export function browserVoices(): SpeechSynthesisVoice[] {
  try { return window.speechSynthesis?.getVoices() || []; } catch { return []; }
}
