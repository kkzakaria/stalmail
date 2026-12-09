import { useEffect, useState } from 'react';
import { ApiError, call } from '../api';
import { RESUME_HASH, codeInput } from '../steps';
import { Alert, Field, Frame, message } from '../ui';

export function Code({ onLogged }: { onLogged: () => void }) {
  const [code, setCode] = useState('');
  const [wait, setWait] = useState(0);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  // Arrivée après la bascule (fragment #suite) : seul le texte change, pour ne pas faire croire à un nouveau départ.
  const [resume] = useState(() => location.hash === RESUME_HASH);

  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setBusy(true);
    setErr('');
    try {
      await call('POST', '/login', { code });
      if (resume) history.replaceState(null, '', location.pathname + location.search);
      onLogged();
    } catch (e) {
      if (e instanceof ApiError && e.status === 429) setWait(e.retryAfter ?? 30);
      else setErr(e instanceof ApiError && e.status === 401 ? 'Ce code n’est pas le bon. Vérifiez-le dans le terminal.' : message(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Frame
      step={resume ? 'install' : 'welcome'}
      title={resume ? 'Nouvelle adresse' : 'Bienvenue'}
      intro={
        resume
          ? 'Votre serveur a changé d’adresse. Saisissez de nouveau le code d’accès affiché dans le terminal pour reprendre là où vous en étiez.'
          : 'Pour commencer, saisissez le code affiché dans le terminal de votre serveur.'
      }
      actions={
        <button type="submit" form="f-code" className="btn-primary" disabled={busy || wait > 0 || code.length < 11}>
          Continuer
        </button>
      }
    >
      <form id="f-code" onSubmit={submit}>
        <Field
          label="Code d’accès"
          value={code}
          onChange={(e) => setCode(codeInput(e.target.value))}
          placeholder="XXXXX-XXXXX"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          className="mono"
          autoFocus
          inputMode="text"
        />
        <Alert>{err}</Alert>
        {wait > 0 && <Alert>Trop d’essais. Patientez {wait} s avant de réessayer.</Alert>}
      </form>
    </Frame>
  );
}
