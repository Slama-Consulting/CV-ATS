// Which parts of the candidate's answers SUPPORT a skill (C-1). An answer that names
// a skill only to deny it ("Je n'ai jamais utilisé Kubernetes", "kubernetes no") must
// not authorise the writer to claim it. Shared by the skill guard and the writer's
// <missing_keywords> list, so both agree.
//
// Each answer is split into clauses on . ; , ! ? and line breaks, and before the
// contrast connectors mais / but / however / sauf / except. A clause containing a
// FR/EN negation contributes nothing. A clause that is ONLY a negation ("Non", "No")
// also silences the clauses after it, until one says "oui" / "yes" ("Non, mais
// Kubernetes me plaît" stays unsupported), and withdraws the clause just before it
// in the same answer, unless that clause says "oui" / "yes" ("Kubernetes? Non." or
// "Kubernetes, no" support nothing). Over-blocking is the safe side. Heuristic.

const SPLIT = /[.;,!?\n\r]+|(?=\b(?:mais|but|however|sauf|except)\b)/i;

// Accents kept: \b is ASCII-only, so words are matched with explicit letter guards.
const W = (alts: string) => new RegExp(`(?<![\\p{L}\\d])(?:${alts})(?![\\p{L}\\d])`, 'iu');
const NEGATION = [
  W('non|pas|jamais|aucun|aucune|aucuns|aucunes|ni|ne|rien|sans|no|not|never|none|nothing|neither|nor|without|nope|lack|lacks|lacking|lacked|unfamiliar|inexperienced'),
  /(?<![\p{L}])n['’]\s*(?=\p{L})/iu, // n'ai, n’est
  /n['’]t(?![\p{L}])/iu, // don't, haven't, didn't
];
const BARE_NEGATION = /^\s*(?:non|no|nope|jamais|never|pas du tout|not at all|aucun|aucune|none)\s*$/iu;
const AFFIRMATION = W('oui|yes|yep');

function negated(clause: string): boolean {
  return NEGATION.some((re) => re.test(clause));
}

/** The positive (supporting) clauses of every answer, joined by line breaks. */
export function answerSupportText(answers: Record<string, string>): string {
  const out: string[] = [];
  for (const answer of Object.values(answers)) {
    let silenced = false;
    /** The previous clause of this answer, if it was kept as support. */
    let previous: { text: string; at: number } | undefined;
    for (const clause of answer.split(SPLIT)) {
      if (!clause || !clause.trim()) continue;
      if (BARE_NEGATION.test(clause)) {
        // "Kubernetes? Non." — the "Non" answers the mention just before it.
        if (previous && !AFFIRMATION.test(previous.text)) out.splice(previous.at, 1);
        previous = undefined;
        silenced = true;
        continue;
      }
      if (AFFIRMATION.test(clause)) silenced = false;
      if (silenced || negated(clause)) {
        previous = undefined;
        continue;
      }
      previous = { text: clause, at: out.length };
      out.push(clause.trim());
    }
  }
  return out.join('\n');
}
