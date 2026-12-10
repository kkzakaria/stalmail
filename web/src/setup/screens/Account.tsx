import { useState } from 'react';
import { call } from '../api';
import { localPartError, passwordError } from '../steps';
import { Alert, Field, Frame, useAction, type ScreenProps } from '../ui';

export function Account({ state, refresh, onError, onBack }: ScreenProps) {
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
        <>
          {onBack && (
            <button type="button" className="btn-ghost back" onClick={onBack} disabled={busy}>
              Retour
            </button>
          )}
          <button type="submit" form="f-account" className="btn-primary" disabled={busy || !ready}>
            Continuer
          </button>
        </>
      }
    >
      <form id="f-account" onSubmit={go}>
        <Alert>{state.error}</Alert>
        <Field label="Votre nom" name="nom" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" autoFocus required />
        {/* Gestionnaires de mots de passe : l'identifiant est l'adresse entière (champ caché, comme le recommande
            Chrome pour un formulaire de création), pas le début d'adresse ci-dessous qui n'en est qu'un morceau. */}
        <input type="email" name="identifiant" autoComplete="username" value={local.trim() ? `${local.trim()}@${domain}` : ''} readOnly hidden />
        <label className="field">
          <span className="lbl">Adresse mail</span>
          <span className="suffixed">
            <input
              id="debut-adresse"
              name="debut-adresse"
              value={local}
              onChange={(e) => setLocal(e.target.value)}
              placeholder="vous"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              inputMode="email"
              data-lpignore="true"
              data-1p-ignore=""
              data-bwignore=""
              data-form-type="other"
              required
            />
            <span className="suffix">@{domain}</span>
          </span>
          {localErr && <small className="alert" role="alert">{localErr}</small>}
        </label>
        <Field
          label="Mot de passe"
          hint="12 caractères au moins. Notez-le : il ne vous sera pas rappelé."
          name="nouveau-mot-de-passe"
          type={show ? 'text' : 'password'}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="new-password"
          required
        />
        <Field
          label="Confirmez le mot de passe"
          name="confirmation-mot-de-passe"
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
