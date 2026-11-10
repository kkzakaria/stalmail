// @vitest-environment jsdom
import { createElement } from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

const forget = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('./reminders', () => ({ forgetReminders: forget }));
vi.mock('../ui/Login', () => ({ Login: () => null }));
vi.mock('./MailApp', () => ({ MailApp: () => null }));
const { App } = await import('./App');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Auth simulée : pas de jeton (page de connexion), session stockée qu'on efface comme le ferait auth.ts.
function fakeAuth(stored: boolean) {
  const listeners = new Set<() => void>();
  const a = {
    access: false, stored,
    subscribe: (l: () => void) => (listeners.add(l), () => void listeners.delete(l)),
    isAuthenticated: () => a.access,
    hasStoredSession: () => a.stored,
    logout: () => {},
    drop() { a.stored = false; listeners.forEach((l) => l()); },
  };
  return a;
}
const reset = { reset: () => {} };

async function mount(auth: ReturnType<typeof fakeAuth>) {
  const root = createRoot(document.createElement('div'));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await act(async () => root.render(createElement(App, { auth, client: reset, store: reset, contacts: reset, calendar: reset } as any)));
  return root;
}

afterEach(() => forget.mockClear());

describe('App : oubli des rappels', () => {
  it('renouvellement lent puis invalid_grant (session effacée sans changement de connexion) : oubli', async () => {
    const auth = fakeAuth(true);
    const root = await mount(auth);
    expect(forget).not.toHaveBeenCalled(); // session encore stockée : on attend
    await act(async () => auth.drop()); // invalid_grant après les 3 s de main.tsx
    expect(forget).toHaveBeenCalledTimes(1);
    root.unmount();
  });
  it('page de connexion, déconnexion dans un autre onglet (évènement storage) : oubli', async () => {
    const auth = fakeAuth(true);
    const root = await mount(auth);
    await act(async () => auth.drop()); // auth.onStorage émet maintenant même sans jeton
    expect(forget).toHaveBeenCalledTimes(1);
    root.unmount();
  });
  it('sans session au chargement : oubli immédiat', async () => {
    const root = await mount(fakeAuth(false));
    expect(forget).toHaveBeenCalledTimes(1);
    root.unmount();
  });
});
