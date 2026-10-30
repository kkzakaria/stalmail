// Destinataires en pastilles : découpage et recomposition de la chaîne du champ.

// Parties séparées par virgule ou point-virgule hors guillemets, rognées, vides comprises (la dernière est le texte en cours).
export function splitRecipients(value: string): string[] {
  const parts: string[] = [];
  let cur = '';
  let quoted = false;
  for (const ch of value) {
    if (ch === '"') quoted = !quoted;
    if ((ch === ',' || ch === ';') && !quoted) {
      parts.push(cur.trim());
      cur = '';
    } else cur += ch;
  }
  parts.push(cur.trim());
  return parts;
}

export const joinChips = (chips: string[], text: string) => [...chips, ...(text ? [text] : [])].join(', ');
