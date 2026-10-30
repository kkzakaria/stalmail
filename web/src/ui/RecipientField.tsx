// Champ de destinataires en pastilles avec auto-complétion (spec contacts §4).
// Le Composer garde une chaîne : value = pastilles + texte en cours, recomposés par joinChips.
import { useRef, useState, type ChangeEvent, type ClipboardEvent, type KeyboardEvent } from 'react';
import { joinChips, splitRecipients } from '../jmap/chips';
import { formatAddress, parseRecipients } from '../jmap/compose';
import type { Address } from '../jmap/mail';
import { pick, type Suggestion } from '../jmap/suggest';
import { t } from '../strings';
import { Avatar, colorFor } from './bits';
import { Icon } from './icons';

export interface RecipientFieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  suggest: (q: string, exclude: string[]) => Suggestion[];
  autoFocus?: boolean;
}

interface State { value: string; chips: string[]; text: string }
const fromValue = (value: string): State => ({ value, chips: splitRecipients(value).filter(Boolean), text: '' });
const emailsOf = (chips: string[]) => chips.flatMap((c) => parseRecipients(c).valid.map((a) => a.email.toLowerCase()));

export function RecipientField({ id, label, value, onChange, suggest, autoFocus }: RecipientFieldProps) {
  const [state, setState] = useState(() => fromValue(value));
  const [active, setActive] = useState(0);
  const [moved, setMoved] = useState(false); // suggestion choisie avec ↑/↓
  const [focused, setFocused] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  // Lu par les gestionnaires (perte du focus juste après Tab) : état courant, pas celui du rendu.
  const cur = useRef(state);
  if (state.value !== value) {
    // Valeur changée de l'extérieur : pastilles recalculées.
    const next = fromValue(value);
    cur.current = next;
    setState(next);
  }
  const { chips, text } = cur.current;

  const update = (chips: string[], text: string) => {
    const next = { value: joinChips(chips, text), chips, text };
    const changed = next.value !== cur.current.value;
    cur.current = next;
    setState(next);
    setActive(0);
    setMoved(false);
    setDismissed(false);
    if (changed) onChange(next.value);
  };
  const commitText = () => {
    const { chips, text } = cur.current;
    if (text.trim()) update([...chips, text.trim()], '');
  };

  const list = focused && !dismissed && text.trim() ? suggest(text.trim(), emailsOf(chips)) : [];
  const act = Math.min(active, list.length - 1);

  // Groupe : une pastille par membre, sauf ceux déjà présents.
  const choose = (s: Suggestion) => {
    const { chips } = cur.current;
    const seen = new Set(emailsOf(chips));
    const add: Address[] = s.kind === 'group' ? (s.members ?? []) : [{ name: s.name === s.email ? '' : s.name, email: s.email }];
    const fresh = add.filter((a) => !seen.has(a.email.toLowerCase()) && !!seen.add(a.email.toLowerCase()));
    update([...chips, ...fresh.map(formatAddress)], '');
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    const plainEnter = e.key === 'Enter' && !e.ctrlKey && !e.metaKey;
    if (list.length) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        setActive((act + (e.key === 'ArrowDown' ? 1 : list.length - 1)) % list.length);
        setMoved(true);
        return;
      }
      if (plainEnter || (e.key === 'Tab' && !e.shiftKey)) {
        if (plainEnter) e.preventDefault(); // Tab : la suggestion (ou le texte) est prise et le focus avance
        const s = pick(text, list, act, moved);
        if (s) choose(s);
        else commitText();
        return;
      }
      if (e.key === 'Escape') {
        e.stopPropagation(); // ferme la liste, pas l'éditeur
        setDismissed(true);
        return;
      }
    }
    if (plainEnter && text.trim()) {
      e.preventDefault();
      commitText();
    } else if (e.key === 'Backspace' && !text && chips.length) {
      e.preventDefault();
      update(chips.slice(0, -1), '');
    }
  };

  const onInput = (e: ChangeEvent<HTMLInputElement>) => {
    const v = e.target.value;
    const parts = splitRecipients(v);
    update([...chips, ...parts.slice(0, -1).filter(Boolean)], parts.length > 1 ? parts[parts.length - 1] : v);
  };

  const onPaste = (e: ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text');
    if (!/[,;\n]/.test(pasted)) return;
    e.preventDefault(); // ponytail: collé en fin de texte, pas au curseur
    update([...chips, ...splitRecipients((text + pasted).replace(/\n/g, ',')).filter(Boolean)], '');
  };

  const edit = (i: number) => {
    const { chips, text } = cur.current;
    const rest = chips.filter((_, j) => j !== i);
    update(text.trim() ? [...rest, text.trim()] : rest, chips[i]);
    input.current?.focus();
  };

  const listId = `${id}-list`;
  return (
    <>
      <label htmlFor={id}>{label}</label>
      <div className="rcpt" onClick={(e) => e.target === e.currentTarget && input.current?.focus()}>
        {chips.map((c, i) => {
          const a = parseRecipients(c).valid[0];
          const shown = a ? a.name || a.email : c;
          return (
            <span key={i + c} className={'chip' + (a ? '' : ' invalid')} aria-invalid={!a || undefined} title={a?.email ?? c} onDoubleClick={() => edit(i)}>
              {a && <Avatar name={shown} color={colorFor(a.email)} size="sm" />}
              {shown}
              <button type="button" tabIndex={-1} className="chip-x" aria-label={t.compose.removeRecipient(shown)} title={t.compose.removeRecipient(shown)} onClick={() => update(chips.filter((_, j) => j !== i), cur.current.text)}>
                <Icon name="x" size={11} />
              </button>
            </span>
          );
        })}
        <input
          ref={input}
          id={id}
          autoComplete="off"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={list.length > 0}
          aria-controls={listId}
          aria-activedescendant={list.length ? `${id}-opt-${act}` : undefined}
          placeholder={chips.length ? undefined : t.compose.recipientsPlaceholder}
          autoFocus={autoFocus}
          value={text}
          onChange={onInput}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false);
            commitText();
          }}
        />
        {list.length > 0 && (
          <div className="rcpt-list" role="listbox" id={listId} aria-label={t.compose.suggestions}>
            {list.map((s, i) => (
              <div
                key={s.key}
                id={`${id}-opt-${i}`}
                role="option"
                aria-selected={i === act}
                className={'rcpt-opt' + (i === act ? ' on' : '')}
                onMouseDown={(e) => e.preventDefault()} // garde le focus dans le champ
                onMouseEnter={() => setActive(i)}
                onClick={() => choose(s)}
              >
                <Avatar name={s.name || s.email} color={s.kind === 'recent' && !s.name ? 'var(--faint)' : colorFor(s.email || s.name)} size="sm" />
                <span className="rcpt-txt">
                  <span className="nm">{s.name || '—'}</span>
                  <span className="em">{s.kind === 'group' ? (s.members ?? []).map((m) => m.name || m.email).join(', ') : s.email}</span>
                </span>
                <span className="rcpt-tag">
                  {s.favorite && '★ '}
                  {s.kind === 'recent' ? t.compose.tagRecent : s.kind === 'group' ? t.compose.tagGroup(s.members?.length ?? 0) : t.compose.tagContact}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
