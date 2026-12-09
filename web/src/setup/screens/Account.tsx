import { useState } from 'react';
import { call } from '../api';
import { Alert, Field, Frame, useAction, type ScreenProps } from '../ui';

export function Account({ state, refresh, onError }: ScreenProps) {
  const [name, setName] = useState(state.answers.name ?? '');
  const [email, setEmail] = useState(state.answers.email ?? '');
  const [own, setOwn] = useState(false);
  const [password, setPassword] = useState('');
  const { busy, err, run } = useAction(onError);
  const bad = own && password.length < 12;

  const go = (ev: React.FormEvent) => {
    ev.preventDefault();
    return run(async () => {
      await call('POST', '/account', { name: name.trim(), email: email.trim(), password: own ? password : null });
      await refresh();
    });
  };

  return (
    <Frame step="account" title="Votre première adresse">
      <form onSubmit={go}>
        <p>Cette adresse sera celle de l’administrateur, vous.</p>
        <Alert>{state.error}</Alert>
        <Field label="Votre nom" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" autoFocus required />
        <Field
          label="Adresse mail"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder={`vous@${state.answers.domain ?? 'exemple.fr'}`}
          autoComplete="off"
          required
        />
        <label className="check">
          <input type="checkbox" checked={own} onChange={(e) => setOwn(e.target.checked)} /> Choisir mon mot de passe
        </label>
        {own ? (
          <Field
            label="Mot de passe"
            hint="12 caractères au moins."
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="new-password"
          />
        ) : (
          <p className="muted">Sinon, nous en créons un solide pour vous ; il vous sera montré à la fin.</p>
        )}
        <Alert>{err}</Alert>
        <button type="submit" disabled={busy || bad || !name.trim() || !email.trim()}>
          Continuer
        </button>
      </form>
    </Frame>
  );
}
