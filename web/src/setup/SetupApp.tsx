import { useCallback, useEffect, useState } from 'react';
import { ApiError, call } from './api';
import { Account } from './screens/Account';
import { Checks } from './screens/Checks';
import { Code } from './screens/Code';
import { Dns } from './screens/Dns';
import { Domain } from './screens/Domain';
import { Done } from './screens/Done';
import { Install } from './screens/Install';
import type { Step } from './steps';
import { Alert, Frame, message, type State } from './ui';

export function SetupApp() {
  const [state, setState] = useState<State | null>(null);
  const [needCode, setNeedCode] = useState(false);
  const [fatal, setFatal] = useState('');
  // « Retour » : écran affiché avant l'étape du serveur, qui reste l'autorité (effacé à chaque relecture de l'état).
  const [back, setBack] = useState<Step | null>(null);

  const onError = useCallback((e: unknown) => {
    if (e instanceof ApiError && e.status === 401) {
      setNeedCode(true);
      setState(null);
    } else setFatal(message(e));
  }, []);
  const refresh = useCallback(async () => {
    try {
      setState(await call<State>('GET', '/state'));
      setBack(null);
      setNeedCode(false);
    } catch (e) {
      onError(e);
    }
  }, [onError]);
  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (fatal)
    return (
      <Frame
        title="Un problème est survenu"
        actions={
          <button type="button" className="btn-primary" onClick={() => location.reload()}>
            Recharger la page
          </button>
        }
      >
        <Alert>{fatal}</Alert>
      </Frame>
    );
  if (needCode || (state && state.step === 'welcome')) return <Code onLogged={refresh} />;
  if (!state) return <Frame title="Chargement…" />;
  const p = { state, refresh, onError };
  switch (back ?? state.step) {
    case 'domain':
      return <Domain {...p} />;
    case 'account':
      return <Account {...p} onBack={() => setBack('domain')} />;
    case 'checks':
      return <Checks {...p} onBack={() => setBack('account')} />;
    case 'install':
      return <Install {...p} />;
    case 'dns':
      return <Dns {...p} />;
    default:
      return <Done {...p} />;
  }
}
