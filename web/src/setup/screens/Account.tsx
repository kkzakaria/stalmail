import { useState } from 'react';
import { call } from '../api';
import { localPartError, passwordError } from '../steps';
import { Alert, Field, Frame, useAction, type ScreenProps } from '../ui';

export function Account({ state, refresh, onError }: ScreenProps) {
  const domain = state.answers.domain ?? '';
  const [name, setName] = useState(state.answers.name ?? '');
  // Seul le début de l'adresse se saisit ; le domaine est imposé (le serveur le vérifie aussi).
  const [local, setLocal] = useState((state.answers.email ?? '').split('@')[0]);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const { busy, err, run } = useAction(onError);
  const localErr = localPartError(local.trim());
  const pwErr = passwordError(password, confirm);
  const ready = name.trim() && local.trim() && !localErr && !pwErr && password.length >= 12 && confirm === password;

  const go = (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!ready) return;
    return run(async () => {
      await call('POST', '/account', { name: name.trim(), email: `${local.trim()}@${domain}`, password });
      await refresh();
    });
  };

  return (
    <Frame
      step="account"
      title="Votre première adresse"
      intro="Cette adresse sera celle de l’administrateur, vous."
      actions={
        <button type="submit" form="f-account" className="btn-primary" disabled={busy || !ready}>
          Continuer
        </button>
      }
    >
      <form id="f-account" onSubmit={go}>
        <Alert>{state.error}</Alert>
        <Field label="Votre nom" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" autoFocus required />
        <label className="field">
          <span className="lbl">Adresse mail</span>
          <span className="suffixed">
            <input value={local} onChange={(e) => setLocal(e.target.value)} placeholder="vous" autoComplete="off" required />
            <span className="suffix">@{domain}</span>
          </span>
          {localErr && <small className="alert" role="alert">{localErr}</small>}
        </label>
        <Field
          label="Mot de passe"
          hint="12 caractères au moins. Notez-le : il ne vous sera pas rappelé."
          type={show ? 'text' : 'password'}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="new-password"
          required
        />
        <Field
          label="Confirmez le mot de passe"
          type={show ? 'text' : 'password'}
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          autoComplete="new-password"
          required
        />
        <label className="check">
          <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} /> Afficher
        </label>
        <Alert>{pwErr}</Alert>
        <Alert>{err}</Alert>
      </form>
    </Frame>
  );
}
