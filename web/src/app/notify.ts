// Arrivée de messages (spec §7.4 Notifications) : toast « Nouveau message », notification système quand
// l'onglet est en arrière-plan, son discret. Rien ne part vers l'extérieur (son synthétisé, pas de fichier).
import type { NewMail } from '../jmap/store';
import { t } from '../strings';
import { nameOf } from '../ui/bits';

export function summary(list: NewMail[]): { title: string; body: string } {
  if (list.length === 1) return { title: t.notify.one(nameOf(list[0].from?.[0]) || t.notify.unknown), body: list[0].subject || t.list.noSubject };
  return { title: t.notify.many(list.length), body: list.map((e) => nameOf(e.from?.[0])).filter(Boolean).slice(0, 3).join(', ') };
}

export const canNotify = () => typeof Notification !== 'undefined';

// Notification système : seulement si autorisée et si l'onglet n'est pas au premier plan (sinon le toast suffit).
export function systemNotify(list: NewMail[], onOpen: (threadId?: string) => void) {
  if (!canNotify() || Notification.permission !== 'granted' || document.visibilityState === 'visible') return;
  const { title, body } = summary(list);
  try {
    const n = new Notification(title, { body, tag: list.length === 1 ? list[0].threadId : 'stalmail-new' });
    n.onclick = () => {
      window.focus();
      onOpen(list.length === 1 ? list[0].threadId : undefined);
      n.close();
    };
  } catch {
    // constructeur indisponible (Android Chrome : « Illegal constructor ») : le toast et le son suffisent
  }
}

let audio: AudioContext | null = null;
// À appeler depuis un geste de l'utilisateur (Safari/iOS n'autorise le son qu'après un geste).
export function unlockAudio() {
  try {
    audio ??= new AudioContext();
    void audio.resume();
  } catch {
    // audio indisponible
  }
}
// À appeler au premier geste de la page si le son est activé (Safari/iOS : contexte audio bloqué après un rechargement).
export function unlockOnFirstGesture() {
  const once = () => {
    unlockAudio();
    window.removeEventListener('pointerdown', once);
    window.removeEventListener('keydown', once);
  };
  window.addEventListener('pointerdown', once);
  window.addEventListener('keydown', once);
  return once;
}

let lastChime = 0;
const CHIME_GAP_MS = 10_000; // une rafale d'arrivées ne sonne qu'une fois

export function chime() {
  if (Date.now() - lastChime < CHIME_GAP_MS) return;
  try {
    audio ??= new AudioContext();
    void audio.resume();
    if (audio.state !== 'running') return; // pas de son différé en rafale quand le contexte se débloque
    lastChime = Date.now(); // compté seulement si le son joue
    const o = audio.createOscillator();
    const g = audio.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(880, audio.currentTime);
    o.frequency.exponentialRampToValueAtTime(660, audio.currentTime + 0.18);
    g.gain.setValueAtTime(0.0001, audio.currentTime);
    g.gain.exponentialRampToValueAtTime(0.12, audio.currentTime + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + 0.3);
    o.connect(g).connect(audio.destination);
    o.start();
    o.stop(audio.currentTime + 0.32);
  } catch {
    // audio indisponible (politique d'autoplay, navigateur) : silence
  }
}
