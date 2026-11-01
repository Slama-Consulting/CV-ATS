// Results screen: before/after gauges, honesty notice, the rewritten CV (read-only
// preview), worst findings, missing keyword chips, writer status and actions.
// Quotes, problems, labels and the CV come from the CV, the offer or the model:
// textContent only (the CV goes through the safe Markdown renderer).
import type { ScoreResult } from '../../core/score';
import { t } from '../../i18n';
import { h } from '../dom';
import { nestUnderPageHeading, renderMarkdown } from '../markdown';
import type { RunState, ScreenView } from '../state';

export interface ResultsActions {
  download(): void;
  edit(): void;
  restart(): void;
}

const WORST = 5;

function gauge(labelKey: string, s: ScoreResult): HTMLElement {
  const label = t(labelKey);
  // Never render "NaN": a missing or non-finite total shows as 0.
  const total = Number(s.total);
  const pct = Number.isFinite(total) ? Math.max(0, Math.min(100, Math.round(total))) : 0;
  const tag = t(s.kind === 'partial' ? 'ui.results.partialTag' : 'ui.results.fullTag');
  return h(
    'div',
    { class: `gauge gauge--${s.kind}` },
    h('p', { class: 'gauge__label' }, label, ' ', h('span', { class: `tag tag--${s.kind}` }, tag)),
    h(
      'p',
      { class: 'gauge__value' },
      h('span', { class: 'gauge__num' }, String(pct)),
      ' ',
      h('span', { class: 'gauge__of' }, t('ui.results.outOf')),
    ),
    h(
      'div',
      { class: 'gauge__bar', role: 'img', 'aria-label': `${t('ui.results.gaugeLabel', { label, n: pct })} (${tag})` },
      h('span', { class: 'gauge__fill', style: `width:${pct}%` }),
    ),
  );
}

function who(name: string): string {
  if (name === 'ats') return t('ui.results.by.ats');
  if (name === 'keywords') return t('ui.results.by.keywords');
  return name;
}

export function renderResults(run: RunState, actions: ResultsActions): ScreenView {
  const res = run.result!;
  const hasCv = res.cv.trim() !== '';
  const heading = h('h1', { id: 'results-heading', class: 'screen__title' }, t('ui.results.title'));

  const gauges = h('div', { class: 'gauges' });
  if (hasCv) gauges.append(gauge('ui.results.before', res.before), gauge('ui.results.after', res.score));
  else gauges.append(gauge('ui.results.score', res.before));

  const anyPartial = res.before.kind === 'partial' || (hasCv && res.score.kind === 'partial');
  const scoreCard = h(
    'section',
    { class: 'card score-card', 'aria-labelledby': 'score-title' },
    h('h2', { id: 'score-title', class: 'card__title' }, t('ui.results.scoreTitle')),
    gauges,
    anyPartial ? h('p', { class: 'hint' }, t('ui.results.partialExplain')) : null,
    hasCv && res.score.kind !== res.before.kind
      ? h('p', { id: 'not-comparable', class: 'note note--warn' }, t('ui.results.notComparable'))
      : null,
    // No model ran without a key: say so instead of "opinions of language models".
    h('p', { id: 'honesty', class: 'note note--info honesty' }, t(run.hasKey ? 'app.honesty' : 'app.honestyPartial')),
  );

  const preview = hasCv
    ? h(
        'section',
        { id: 'cv-result', class: 'card cv-result', 'aria-labelledby': 'cv-result-title' },
        h(
          'div',
          { class: 'cv-result__head' },
          h('h2', { id: 'cv-result-title', class: 'card__title' }, t('ui.results.previewTitle')),
          h('button', { id: 'preview-edit', type: 'button', class: 'btn btn--ghost', onclick: () => actions.edit() }, t('ui.results.edit')),
        ),
        h(
          'div',
          { class: 'cv-sheet cv-result__sheet', role: 'region', 'aria-label': t('ui.results.previewTitle'), tabindex: 0 },
          nestUnderPageHeading(renderMarkdown(res.cv)),
        ),
      )
    : null;

  const notes = h('div', { class: 'notes' });
  if (run.titleOnly) notes.append(h('p', { class: 'note note--warn' }, t('ui.results.titleOnly')));
  if (run.roomErrors.length > 0) {
    notes.append(
      h('p', { class: 'note note--warn' }, t('ui.results.roomErrors', { reason: t(`scene.error.${run.roomErrors[0]}`) })),
    );
  }
  if (!hasCv) {
    const text = run.writerError
      ? t('ui.results.writerFailed', { reason: t(`scene.error.${run.writerError}`) })
      : run.hasKey
        ? t('ui.results.writerFailed', { reason: t('scene.error.bad_response') })
        : t('ui.results.noCvPartial');
    notes.append(h('p', { id: 'writer-note', class: 'note note--warn' }, text));
  }

  const worst = run.findings.slice(0, WORST);
  const findings = h(
    'section',
    { class: 'card', 'aria-labelledby': 'findings-title' },
    h('h2', { id: 'findings-title', class: 'card__title' }, t('ui.results.findingsTitle')),
    worst.length === 0
      ? h('p', { class: 'hint' }, t('ui.results.noFindings'))
      : h(
          'ol',
          { id: 'findings', class: 'findings' },
          ...worst.map((f) =>
            h(
              'li',
              { class: `finding finding--s${f.severity}` },
              f.quote ? h('blockquote', { class: 'finding__quote' }, f.quote) : null,
              h('p', { class: 'finding__problem' }, f.problem),
              h('p', { class: 'finding__by' }, t('ui.results.flaggedBy', { who: f.flaggedBy.map(who).join(', ') })),
            ),
          ),
        ),
  );

  const keywords = h(
    'section',
    { class: 'card', 'aria-labelledby': 'keywords-title' },
    h('h2', { id: 'keywords-title', class: 'card__title' }, t('ui.results.keywordsTitle')),
    run.missingLabels.length === 0
      ? h('p', { class: 'hint' }, t('ui.results.noKeywords'))
      : h('ul', { id: 'missing-keywords', class: 'chips' }, ...run.missingLabels.map((l) => h('li', { class: 'chip' }, l))),
  );

  const actionsBar = h(
    'div',
    { class: 'actions actions--end' },
    hasCv
      ? h('button', { id: 'download-pdf', type: 'button', class: 'btn btn--primary', onclick: () => actions.download() }, t('ui.results.download'))
      : null,
    hasCv
      ? h('button', { id: 'edit-cv', type: 'button', class: 'btn btn--ghost', onclick: () => actions.edit() }, t('ui.results.edit'))
      : null,
    h(
      'button',
      { id: 'start-over', type: 'button', class: hasCv ? 'btn btn--link' : 'btn btn--ghost', onclick: () => actions.restart() },
      t('ui.results.restart'),
    ),
  );

  const el = h(
    'section',
    { class: 'screen screen--results', 'aria-labelledby': 'results-heading' },
    h('div', { class: 'screen__head' }, heading),
    scoreCard,
    notes,
    preview,
    h('div', { class: 'results-grid' }, findings, keywords),
    actionsBar,
  );
  return { el, heading };
}
