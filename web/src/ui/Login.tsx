import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { Auth, LoginResult } from '../jmap/auth';
import { t } from '../strings';
import { Icon } from './icons';
import { loginErrorText } from './loginError';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
type Step = 'email' | 'password' | 'totp';

export function Login({ auth }: { auth: Pick<Auth, 'login'> }) {
  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [show, setShow] = useState(false);
  const [fieldErr, setFieldErr] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const mfa = useRef<((code: string) => Promise<LoginResult>) | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => input.current?.focus(), [step, busy]);

  function handle(r: LoginResult, wrongMessage: string) {
    switch (r.kind) {
      case 'ok':
        setPassword('');
        return;
      case 'mfa':
        mfa.current = r.submit;
        setPassword(''); // le mot de passe ne vit plus que dans la fermeture du second essai
        setStep('totp');
        return;
      case 'invalid':
        setError(wrongMessage);
        if (step === 'totp') setCode('');
        else setPassword('');
        return;
      case 'rate-limited':
        setError(t.login.errRateLimited);
        return;
      default:
        setError(loginErrorText(r.message));
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setFieldErr(null);
    const em = email.trim().toLowerCase();
    if (step === 'email') {
      if (!em) return setFieldErr(t.login.errEmailEmpty);
      if (!EMAIL_RE.test(em)) return setFieldErr(t.login.errEmailInvalid);
      setEmail(em);
      return setStep('password');
    }
    if (step === 'password' && !password) return setFieldErr(t.login.errPasswordEmpty);
    if (step === 'totp' && !/^\d{6}$/.test(code)) return setFieldErr(t.login.errTotpFormat);
    setBusy(true);
    try {
      if (step === 'password') handle(await auth.login(em, password), t.login.errInvalid);
      else handle(await mfa.current!(code), t.login.errTotp);
    } finally {
      setBusy(false);
    }
  }

  const back = () => {
    if (busy) return;
    setStep('email');
    setPassword('');
    setCode('');
    setError(null);
    setFieldErr(null);
    mfa.current = null;
  };

  const alert = error && (
    <div className="aa-alert auth" role="alert">
      <Icon name="alert" size={17} />
      <div className="aa-alert-tx"><span>{error}</span></div>
    </div>
  );
  const fieldError = fieldErr && <span className="aa-err" id="aa-ferr">{fieldErr}</span>;

  return (
    <section className="aa" aria-labelledby="aa-t">
      <div className="aa-body scroll">
        <div className="aa-stack">
          <form className={'aa-card' + (busy ? ' busy' : '')} onSubmit={submit} noValidate>
            <div className="aa-bar" aria-hidden="true" />
            <div className="aa-steps" aria-hidden="true">
              <span className="on" />
              <span className={step !== 'email' ? 'on' : ''} />
            </div>
            {step === 'email' && (
              <div className="aa-pane" key="email">
                <h1 className="aa-t" id="aa-t">{t.login.title}</h1>
                <p className="aa-d">{t.login.subtitle}</p>
                {alert}
                <div className="aa-field">
                  <input ref={input} className={'aa-line' + (fieldErr ? ' err' : '')} type="email" autoComplete="username"
                    inputMode="email" aria-label={t.login.email} placeholder={t.login.email} value={email}
                    aria-invalid={!!fieldErr} aria-describedby="aa-ferr" onChange={(e) => setEmail(e.target.value)} />
                  {fieldError}
                </div>
                <div className="aa-actions">
                  <button type="submit" className="btn-primary aa-submit">{t.login.next}</button>
                </div>
              </div>
            )}
            {step !== 'email' && (
              <div className="aa-pane" key={step}>
                <button type="button" className="aa-chip" onClick={back} disabled={busy} aria-label={t.login.editEmail} title={t.login.editEmail}>
                  <Icon name="chevLeft" size={15} />
                  <span>{email}</span>
                </button>
                <h1 className="aa-t" id="aa-t">{step === 'password' ? t.login.passwordTitle : t.login.totpTitle}</h1>
                {step === 'totp' && <p className="aa-d">{t.login.totpHelp}</p>}
                {alert}
                <div className="aa-field">
                  {step === 'password' ? (
                    <span className="aa-pwd">
                      <input ref={input} className={'aa-line' + (fieldErr || error ? ' err' : '')} type={show ? 'text' : 'password'}
                        autoComplete="current-password" aria-label={t.login.password} placeholder={t.login.password}
                        value={password} disabled={busy} aria-invalid={!!fieldErr} aria-describedby="aa-ferr"
                        onChange={(e) => setPassword(e.target.value)} />
                      <button type="button" className="aa-eye" onClick={() => setShow((s) => !s)} disabled={busy}
                        aria-label={show ? t.login.hide : t.login.show} title={show ? t.login.hide : t.login.show}>
                        <Icon name={show ? 'eyeOff' : 'eye'} size={16} />
                      </button>
                    </span>
                  ) : (
                    <input ref={input} className={'aa-line' + (fieldErr || error ? ' err' : '')} inputMode="numeric"
                      autoComplete="one-time-code" maxLength={6} aria-label={t.login.totp} placeholder="123456" value={code}
                      disabled={busy} aria-invalid={!!fieldErr} aria-describedby="aa-ferr"
                      onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
                  )}
                  {fieldError}
                </div>
                <div className="aa-actions">
                  <button type="button" className="aa-cancel" onClick={back} disabled={busy}>{t.login.back}</button>
                  <button type="submit" className="btn-primary aa-submit" disabled={busy}>
                    {busy ? <><span className="aa-spin" /> {t.login.signingIn}</> : step === 'password' ? t.login.signIn : t.login.verify}
                  </button>
                </div>
              </div>
            )}
          </form>
        </div>
      </div>
    </section>
  );
}
