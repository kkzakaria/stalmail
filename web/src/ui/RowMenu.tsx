// Menu d'une conversation (portage de design/mail-app.jsx : clic droit, appui long, bouton « Étiqueter »).
import { useState } from 'react';
import type { ViewActions } from '../app/actions';
import type { Action, ListItem } from '../jmap/mail';
import { t } from '../strings';
import type { Label } from './bits';
import { Icon } from './icons';
import { LabelMenu } from './LabelMenu';
import { Popover, Sheet, type Point } from './Popover';
import { blockTarget, canBlock } from '../app/block';

export function RowMenu({ item, labels, acts, touch, at, folder, mine, shared, onClose, onOpen, onSelect, onAct, onCreateLabel, onBlock, onAccept, onFilter }: {
  item: ListItem;
  labels: Label[];
  acts: ViewActions;
  touch: boolean;
  at: Point;
  folder: string | null;
  mine: string[];
  shared: boolean;
  onClose: () => void;
  onOpen: (threadId: string) => void;
  onSelect: (threadId: string) => void;
  onAct: (a: Action, threadIds: string[]) => void;
  onCreateLabel: (name: string, color: string, threadIds: string[]) => void;
  onBlock: (target: string, threadId: string) => void;
  onAccept: (target: string, threadId: string) => void;
  onFilter: (target: string) => void;
}) {
  const [tab, setTab] = useState<'actions' | 'labels'>('actions');
  const ids = [item.threadId];
  const target = blockTarget([item], mine); // seul l'email de tête est connu
  const mayBlock = mine.length > 0 && canBlock(folder, target, shared); // `mine` vide : identités pas encore chargées
  const flagged = !!item.keywords.$flagged;
  const active = labels.filter((l) => item.mailboxIds[l.id]).map((l) => l.id);
  const run = (f: () => void) => () => {
    f();
    onClose();
  };
  const labelMenu = <LabelMenu labels={labels} active={active} onToggle={(id, on) => onAct({ type: 'label', id, on }, ids)} onCreate={(n, c) => onCreateLabel(n, c, ids)} />;
  const actions = (
    <>
      <button type="button" className="pop-item" onClick={run(() => onOpen(item.threadId))}>
        <Icon name="mailOpen" size={16} className="ico" /> {t.act.open}
      </button>
      <button type="button" className="pop-item" onClick={run(() => onSelect(item.threadId))}>
        <Icon name="check" size={16} className="ico" /> {t.act.select}
      </button>
      {acts.organize && (
        <button type="button" className="pop-item" onClick={run(() => onAct({ type: 'flag', on: !flagged }, ids))}>
          <Icon name={flagged ? 'star-fill' : 'star'} size={16} className="ico" /> {flagged ? t.act.unstar : t.act.star}
        </button>
      )}
      {acts.primary && (
        <button type="button" className="pop-item" onClick={run(() => onAct(acts.primary!.a, ids))}>
          <Icon name={acts.primary.icon} size={16} className="ico" /> {acts.primary.label}
        </button>
      )}
      {!acts.organize ? null : touch ? (
        <button type="button" className="pop-item sheet-nav" onClick={() => setTab('labels')}>
          <Icon name="tag" size={16} className="ico" /> {t.act.label}
          <span className="sheet-nav-end">
            {active.length > 0 && <span className="sheet-nav-val">{active.length}</span>}
            <Icon name="chevRight" size={17} className="sheet-nav-caret" />
          </span>
        </button>
      ) : (
        <>
          <div className="um-sep" />
          <div className="ph">{t.labels.apply}</div>
          {labelMenu}
        </>
      )}
      {mayBlock && (
        <>
          <div className="um-sep" />
          {folder === 'junk' ? (
            <button type="button" className="pop-item" onClick={run(() => onAccept(target!, item.threadId))}>
              <Icon name="check" size={16} className="ico" /> {t.block.accept}
            </button>
          ) : (
            <button type="button" className="pop-item" onClick={run(() => onBlock(target!, item.threadId))}>
              <Icon name="ban" size={16} className="ico" /> {t.block.block}
            </button>
          )}
          <button type="button" className="pop-item" onClick={run(() => onFilter(target!))}>
            <Icon name="filter" size={16} className="ico" /> {t.block.similar}
          </button>
        </>
      )}
      <div className="um-sep" />
      <button type="button" className="pop-item danger" onClick={run(() => onAct(acts.del.a, ids))}>
        <Icon name="trash2" size={16} className="ico" /> {acts.del.label}
      </button>
    </>
  );
  if (touch) {
    return (
      <Sheet title={tab === 'labels' ? t.act.label : item.subject || t.list.noSubject} onClose={onClose}>
        {tab === 'labels' ? labelMenu : actions}
      </Sheet>
    );
  }
  return (
    <Popover at={at} width={248} onClose={onClose}>
      {actions}
    </Popover>
  );
}
