// Lecteur de conversation : état vide ici, lecteur complet à la tâche 6 (même interface).
import type { ViewActions } from '../app/actions';
import type { Action } from '../jmap/mail';
import type { ThreadState } from '../jmap/store';
import { t } from '../strings';
import type { Label } from './bits';
import { Icon } from './icons';
import type { Download } from './MessageBody';

export interface ReaderProps {
  thread: ThreadState | null;
  labels: Label[];
  touch: boolean;
  acts: ViewActions;
  download: Download;
  onAct: (a: Action, threadIds: string[]) => void;
  onBack: () => void;
}

export function Reader(_props: ReaderProps) {
  return (
    <section className="reader">
      <div className="empty">
        <div>
          <div className="glyph"><Icon name="mailOpen" size={28} /></div>
          <h3>{t.reader.empty}</h3>
          <p>{t.reader.emptyHint}</p>
        </div>
      </div>
    </section>
  );
}
