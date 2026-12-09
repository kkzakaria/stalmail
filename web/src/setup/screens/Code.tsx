import { useEffect, useState } from 'react';
import { ApiError, call } from '../api';
import { codeInput } from '../steps';
import { Alert, Field, Frame, message } from '../ui';

export function Code({ onLogged }: { onLogged: () => void }) {
  const [code, setCode] = useState('');
  const [wait, setWait] = useState(0);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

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
      step="welcome"
      title="Bienvenue"
      intro="Pour commencer, saisissez le code affiché dans le terminal de votre serveur."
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
