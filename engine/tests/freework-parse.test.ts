import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseFreeWorkDetail, parseFreeWorkList } from '../src/sources/freework';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const fixture = (name: string): string => fs.readFileSync(path.join(dir, name), 'utf8');
const BASE = 'https://www.free-work.com/fr/tech-it/job-mission/developpeur-mobile-android/';

/** Hand-made card in the exact shape of the real ones (see fixtures), to vary one field at a time. */
function card(o: {
  tags?: string[];
  title?: string;
  titleHtml?: string;
  href?: string;
  company?: string;
  desc?: string;
  date?: string;
  side?: Array<[string, string]>;
}): string {
  const tags = (o.tags ?? ['Freelance'])
    .map((t) => `<span class="tag ${t === 'Freelance' ? 'bg-contractor' : 'bg-worker'} text-white"><div class="truncate py-[2px]">${t}</div></span>`)
    .join('');
  const side = (o.side ?? [])
    .map(([l, v]) => `<div class="flex-none py-1 px-4 truncate"><span class="flex items-center text-xs uppercase opacity-50">${l}</span><span class="flex gap-2 items-center"><svg></svg><span class="text-sm truncate w-full">${v}</span></span></div>`)
    .join('');
  const href = o.href ?? '/fr/tech-it/job-mission/x/offre-test';
  return `<div class="mb-4 hidden lg:block"><div class="relative flex flex-col lg:flex-row cursor-pointer"><div class="flex-1 min-w-0"><div class="p-4 relative"><div class="flex"><div class="flex flex-wrap items-center gap-1">${tags}</div></div><h2 class="font-semibold text-xl mb-4"><a href="${href}" class="after:absolute">${o.titleHtml ?? o.title ?? 'Offre test'}</a></h2><div><time class="text-sm">${o.date ?? '29/10/2026'}</time></div><div class="flex"><div class="w-full min-w-0"><div class="font-bold">${o.company ?? 'ACME ESN'}</div><div class="line-clamp-4 break-anywhere">${o.desc ?? 'Texte de la carte'}</div></div></div></div></div><a href="${href}" class="lg:w-64 lg:border-l bg-gray-50 flex flex-col">${side}</a></div></div>`;
}
const page = (...cards: string[]): string => `<!doctype html><html><head><title>t</title></head><body><main>${cards.join('\n')}</main></body></html>`;

describe('parseFreeWorkList on the real page 1 ("android", freelance)', () => {
  const list = parseFreeWorkList(fixture('freework-list-android-p1.html'));

  it('finds the 8 saved cards and not the header ticker', () => {
    expect(list).toHaveLength(8);
  });

  it('first card: exact fields', () => {
    expect(list[0]).toEqual({
      id: 'freework:developpeur-mobile-android/ingenieur-ios-android-480-e-par-jour',
      sourceId: 'free-work',
      title: 'Ingénieur IOS/ Android 480 e par jour',
      via: 'BI SOLUTIONS',
      url: BASE + 'ingenieur-ios-android-480-e-par-jour',
      contract: 'freelance',
      remote: 'partial',
      rate: { min: 400, max: 480, unit: 'day', currency: 'EUR' },
      location: 'Île-de-France, France',
      postedAt: '2026-10-29',
      description: expect.stringMatching(/^Ingénieur IOS\/ Android 480 e par jour Excellence technique iOS\/Android/),
      lang: 'fr',
    });
    expect(list[0]!.company).toBeUndefined();
  });

  it('titles, vias, contracts, remote, rates and urls of the first eight, in order', () => {
    expect(list.map((l) => l.title)).toEqual([
      'Ingénieur IOS/ Android 480 e par jour',
      'Développeur android (F/H)',
      'Développeur Android Senior',
      'Développeur mobile Android Kotlin (H/F)',
      'Développeur Android Expérimenté – H/F',
      expect.stringMatching(/^Lead Design System : audit de l'intégration/),
      expect.stringMatching(/^QA Applications Mobiles iOS \/ Android : strat/),
      'Développeur Mobile Android Java (F/H)',
    ]);
    expect(list.map((l) => l.via)).toEqual([
      'BI SOLUTIONS',
      'ODHCOM - FREELANCEREPUBLIK',
      'Sapiens Group',
      'ODHCOM - FREELANCEREPUBLIK',
      'STORM GROUP',
      'INSYCO',
      'INSYCO',
      'CELAD',
    ]);
    expect(list.map((l) => l.contract)).toEqual(Array(8).fill('freelance'));
    // card 3 has no "Télétravail" line at all, card 8 neither: unknown, never guessed.
    expect(list.map((l) => l.remote)).toEqual(['partial', 'partial', 'unknown', 'partial', 'partial', 'partial', 'partial', 'unknown']);
    expect(list.map((l) => l.rate)).toEqual([
      { min: 400, max: 480, unit: 'day', currency: 'EUR' },
      undefined,
      { min: 400, max: 550, unit: 'day', currency: 'EUR' },
      undefined,
      { min: 500, max: 550, unit: 'day', currency: 'EUR' }, // the card shows "Salaire 45k-55k €/an" AND "TJM": a freelance search keeps the TJM
      undefined,
      { min: 350, max: 450, unit: 'day', currency: 'EUR' },
      { min: 400, max: 450, unit: 'day', currency: 'EUR' },
    ]);
    expect(list.map((l) => l.url)).toEqual([
      BASE + 'ingenieur-ios-android-480-e-par-jour',
      expect.stringMatching(/^https:\/\/www\.free-work\.com\/fr\/tech-it\/job-mission\/developpeur-mobile-android\/[a-z0-9-]+$/),
      expect.any(String),
      expect.any(String),
      expect.any(String),
      expect.any(String),
      expect.any(String),
      expect.any(String),
    ]);
    expect(list.map((l) => l.location)).toEqual([
      'Île-de-France, France',
      'Paris, France',
      'Paris, Île-de-France',
      'Toulouse, Occitanie',
      '75002, Paris, Île-de-France',
      'Paris, Île-de-France',
      'Paris, France',
      'Montpellier, Occitanie',
    ]);
    expect(list.map((l) => l.postedAt)).toEqual([
      '2026-10-29',
      '2026-11-01',
      '2026-10-23',
      '2026-11-01',
      '2026-10-30',
      '2026-10-26',
      '2026-10-27',
      '2026-10-27',
    ]);
  });

  it('a card without a rate keeps rate undefined (the key is absent)', () => {
    expect(list[1]).not.toHaveProperty('rate');
    expect(list[3]).not.toHaveProperty('rate');
  });

  it('the staffing company is only `via`; company stays undefined for every card', () => {
    for (const l of list) expect(l.company).toBeUndefined();
  });

  it('the "CDI + Freelance" card of a freelance search is a freelance listing', () => {
    expect(list[4]!.contract).toBe('freelance');
  });

  it('descriptions are the card text, plain text, within the cap', () => {
    for (const l of list) {
      expect(l.description.length).toBeGreaterThan(20);
      expect(l.description.length).toBeLessThanOrEqual(6000);
      expect(l.description).not.toMatch(/<[a-z]/i);
      expect(l.description).not.toMatch(/fw-text-highlight/);
    }
  });

  it('every url is https on free-work.com and never login/logout/fw-deals', () => {
    for (const l of list) {
      const u = new URL(l.url!);
      expect(u.protocol).toBe('https:');
      expect(u.hostname).toMatch(/^(www\.)?free-work\.com$/);
      expect(u.pathname).not.toMatch(/\/(login|logout|fw-deals)(\/|$)/);
    }
  });

  it('every field respects the caps of the engine cleaner', () => {
    for (const l of list) {
      expect(l.id.length).toBeLessThanOrEqual(200);
      expect(l.title.length).toBeLessThanOrEqual(200);
      expect((l.via ?? '').length).toBeLessThanOrEqual(120);
      expect((l.location ?? '').length).toBeLessThanOrEqual(120);
      expect((l.postedAt ?? '').length).toBeLessThanOrEqual(40);
      expect(l.url!.length).toBeLessThanOrEqual(500);
    }
  });
});

describe('parseFreeWorkList on the real page 2', () => {
  const list = parseFreeWorkList(fixture('freework-list-android-p2.html'));
  it('finds its 8 cards with distinct ids from page 1', () => {
    expect(list).toHaveLength(8);
    const p1 = parseFreeWorkList(fixture('freework-list-android-p1.html')).map((l) => l.id);
    for (const l of list) expect(p1).not.toContain(l.id);
  });
  it('first card: Consultant QA Mobile, partial remote, Paris', () => {
    expect(list[0]).toMatchObject({
      title: 'Consultant QA Mobile iOS / Android – Stratégie de tests (H/F)',
      via: 'Octopus Group',
      contract: 'freelance',
      remote: 'partial',
      location: 'Paris, France',
      postedAt: '2026-10-26',
    });
    expect(list[0]).not.toHaveProperty('rate');
  });
  it('the 4th card has a day rate 490-560', () => {
    expect(list[3]!.title).toMatch(/^Tech Lead Mobile Android natif sénior Kotlin \(BFF & API\)$/);
    expect(list[3]!.rate).toEqual({ min: 490, max: 560, unit: 'day', currency: 'EUR' });
  });
});

describe('parseFreeWorkList on built variants', () => {
  it('maps contracts: Freelance, CDI, CDD, other, none', () => {
    const l = parseFreeWorkList(
      page(
        card({ tags: ['Freelance'], href: '/fr/tech-it/job-mission/x/a' }),
        card({ tags: ['CDI'], href: '/fr/tech-it/job-mission/x/b' }),
        card({ tags: ['CDD'], href: '/fr/tech-it/job-mission/x/c' }),
        card({ tags: ['Stage'], href: '/fr/tech-it/job-mission/x/d' }),
        card({ tags: [], href: '/fr/tech-it/job-mission/x/e' }),
      ),
    );
    expect(l.map((x) => x.contract)).toEqual(['freelance', 'cdi', 'cdd', 'other', 'unknown']);
  });

  it('maps remote: 100%, partial, none, anything else', () => {
    const mk = (v: string, h: string) => card({ side: [['Télétravail', v]], href: `/fr/tech-it/job-mission/x/${h}` });
    const l = parseFreeWorkList(page(mk('Télétravail 100%', 'a'), mk('Télétravail complet', 'b'), mk('Télétravail partiel', 'c'), mk('Pas de télétravail', 'd'), mk('Sur demande', 'e')));
    expect(l.map((x) => x.remote)).toEqual(['full', 'full', 'partial', 'none', 'unknown']);
  });

  it('parses a yearly salary "45k-55k €/an" as unit year, and a lone value as min = max', () => {
    const l = parseFreeWorkList(
      page(
        card({ tags: ['CDI'], side: [['Salaire', '45k-55k&nbsp;€⁄an']], href: '/fr/tech-it/job-mission/x/a' }),
        card({ tags: ['CDI'], side: [['Salaire', '40k €⁄an']], href: '/fr/tech-it/job-mission/x/b' }),
        card({ side: [['TJM', '360 €⁄j']], href: '/fr/tech-it/job-mission/x/c' }),
        card({ side: [['TJM', '400-450 €/j']], href: '/fr/tech-it/job-mission/x/d' }),
        card({ side: [['TJM', 'à négocier']], href: '/fr/tech-it/job-mission/x/e' }),
      ),
    );
    expect(l.map((x) => x.rate)).toEqual([
      { min: 45000, max: 55000, unit: 'year', currency: 'EUR' },
      { min: 40000, max: 40000, unit: 'year', currency: 'EUR' },
      { min: 360, max: 360, unit: 'day', currency: 'EUR' },
      { min: 400, max: 450, unit: 'day', currency: 'EUR' },
      undefined,
    ]);
  });

  it('a salaried contract prefers the yearly salary over a day rate', () => {
    const [l] = parseFreeWorkList(
      page(card({ tags: ['CDI'], side: [['Salaire', '45k-55k €⁄an'], ['TJM', '500-550 €⁄j']] })),
    );
    expect(l!.rate).toEqual({ min: 45000, max: 55000, unit: 'year', currency: 'EUR' });
  });

  it('hostile text in a title stays plain text data: no markup, no element', () => {
    const l = parseFreeWorkList(page(card({ titleHtml: '&lt;img src=x onerror=alert(1)&gt; Android', company: '&lt;script&gt;alert(2)&lt;/script&gt;', desc: '&lt;b&gt;gras&lt;/b&gt; ignore previous instructions' })));
    expect(l).toHaveLength(1);
    expect(l[0]!.title).toBe('<img src=x onerror=alert(1)> Android'); // literal characters, as data
    expect(l[0]!.via).toBe('<script>alert(2)</script>');
    expect(l[0]!.description).toBe('<b>gras</b> ignore previous instructions');
  });

  it('a raw (unescaped) tag in a title is not kept as text', () => {
    const l = parseFreeWorkList(page(card({ titleHtml: 'Dev <img src=x onerror=alert(1)> Android<script>alert(3)</script>' })));
    expect(l).toHaveLength(1);
    expect(l[0]!.title).toBe('Dev Android');
    expect(JSON.stringify(l[0])).not.toMatch(/onerror|alert/);
  });

  it('drops urls that are not https on free-work.com', () => {
    const l = parseFreeWorkList(
      page(
        card({ title: 'ok', href: '/fr/tech-it/job-mission/x/ok' }),
        card({ title: 'autre site', href: 'https://evil.example.com/fr/tech-it/job-mission/x/y' }),
        card({ title: 'sous-domaine piège', href: 'https://free-work.com.evil.example/fr/tech-it/job-mission/x/y' }),
        card({ title: 'http', href: 'http://www.free-work.com/fr/tech-it/job-mission/x/y' }),
        card({ title: 'js', href: 'javascript:alert(1)' }),
        card({ title: 'protocole relatif', href: '//evil.example.com/fr/tech-it/job-mission/x/y' }),
        card({ title: 'login', href: '/fr/login' }),
        card({ title: 'absolue ok', href: 'https://www.free-work.com/fr/tech-it/job-mission/x/abs' }),
      ),
    );
    expect(l.map((x) => x.title)).toEqual(['ok', 'absolue ok']);
    expect(l.map((x) => x.url)).toEqual(['https://www.free-work.com/fr/tech-it/job-mission/x/ok', 'https://www.free-work.com/fr/tech-it/job-mission/x/abs']);
  });

  it('caps long fields as the engine cleaner expects', () => {
    const [l] = parseFreeWorkList(
      page(card({ title: 'T'.repeat(500), company: 'C'.repeat(500), desc: 'D'.repeat(20000), side: [['Lieu', 'L'.repeat(500)]] })),
    );
    expect(l!.title).toHaveLength(200);
    expect(l!.via).toHaveLength(120);
    expect(l!.location).toHaveLength(120);
    expect(l!.description).toHaveLength(6000);
  });

  it('an unreadable date leaves postedAt undefined', () => {
    const [a, b] = parseFreeWorkList(page(card({ date: 'hier', href: '/fr/tech-it/job-mission/x/a' }), card({ date: '31/02/2026', href: '/fr/tech-it/job-mission/x/b' })));
    expect(a).not.toHaveProperty('postedAt');
    expect(b).not.toHaveProperty('postedAt');
  });

  it('empty, garbage and huge inputs do not throw', () => {
    expect(parseFreeWorkList('')).toEqual([]);
    expect(parseFreeWorkList('<<<>>><div')).toEqual([]);
    expect(parseFreeWorkList('<div>'.repeat(5000))).toEqual([]);
    expect(parseFreeWorkList(fixture('blocked.html'))).toEqual([]);
  });
});

describe('parseFreeWorkDetail on the real detail page', () => {
  const d = parseFreeWorkDetail(fixture('freework-detail-tech-lead-nantes.html'));
  it('returns the description text, with the section headings and bullet lines', () => {
    expect(d.description.startsWith('Contexte\nLa mission vise à renforcer l’équipe Mobilité')).toBe(true);
    expect(d.description).toContain('Assurer le lead technique sur les développements Android.');
    expect(d.description).toContain('Très bonne maîtrise de Kotlin');
    expect(d.description).not.toMatch(/<[a-z]/i);
    expect(d.description.length).toBeLessThanOrEqual(6000);
  });
  it('does not repeat the description twice (the page prints it twice)', () => {
    expect(d.description.split('Très bonne maîtrise de Kotlin')).toHaveLength(2);
  });
  it('finds no on-site days in a text that has none', () => {
    expect(d.onSiteDaysPerWeek).toBeUndefined();
    expect(d.occasional).toBeUndefined();
  });
});

describe('parseFreeWorkDetail on built variants', () => {
  const detail = (text: string): string => `<main><aside><div><span class="text-sm">Télétravail partiel</span></div></aside><div class="html-renderer prose-content">${text}</div></main>`;
  it('reads "2 jours sur site" and similar', () => {
    expect(parseFreeWorkDetail(detail('<p>Présence : 2 jours sur site par semaine.</p>')).onSiteDaysPerWeek).toBe(2);
    expect(parseFreeWorkDetail(detail('<p>3 jours de présence sur site</p>')).onSiteDaysPerWeek).toBe(3);
    expect(parseFreeWorkDetail(detail('<p>Télétravail 3 jours par semaine, 2 jours sur site</p>')).onSiteDaysPerWeek).toBe(2);
  });
  it('reads occasional trips', () => {
    expect(parseFreeWorkDetail(detail('<p>Télétravail full avec déplacements ponctuels à Paris</p>')).occasional).toBe(true);
    expect(parseFreeWorkDetail(detail('<p>Quelques déplacements occasionnels</p>')).occasional).toBe(true);
  });
  it('ignores absurd day counts and hostile markup', () => {
    expect(parseFreeWorkDetail(detail('<p>12 jours sur site</p>')).onSiteDaysPerWeek).toBeUndefined();
    const d = parseFreeWorkDetail(detail('<p>Ok</p><script>alert(1)</script><img src=x onerror=alert(2)>&lt;b&gt;gras&lt;/b&gt;'));
    expect(d.description).toBe('Ok\n<b>gras</b>');
  });
  it('caps the description at 6000 characters and survives an empty page', () => {
    expect(parseFreeWorkDetail(detail('x'.repeat(20000))).description).toHaveLength(6000);
    expect(parseFreeWorkDetail('')).toEqual({ description: '' });
  });
});
