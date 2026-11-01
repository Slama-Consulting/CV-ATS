import { describe, it, expect } from 'vitest';
import { runAtsChecks } from '../../src/core/atsChecks';
import type { ExtractedDoc } from '../../src/types';
import { fr } from '../../src/i18n/fr';
import { en } from '../../src/i18n/en';

const filler = (n: number) =>
  Array.from({ length: n }, (_, i) => `mot${i}`).join(' ');

function doc(text: string, pages = 1): ExtractedDoc {
  return { text, pages, hasText: true };
}

const CLEAN = `Claire Martin
Développeuse web
claire.martin@example.com | 06 12 34 56 78 | Lyon

Profil
Développeuse web avec cinq ans d'expérience dans la conception d'applications pour des équipes produit, attentive à la qualité du code et à la maintenabilité.

Expérience
Développeuse web, Acme SAS
Janvier 2021 - Présent
Conception d'une application de réservation utilisée par quarante mille clients chaque mois.
Réduction du temps de chargement des pages de moitié grâce à une refonte du cache.
Encadrement de deux stagiaires et revue du code de l'équipe au quotidien.

Développeuse junior, Beta Studio
2018 - 2020
Développement de sites vitrines et de fonctionnalités sur mesure pour une vingtaine de clients.
Mise en place des tests automatisés et de l'intégration continue sur tous les projets.

Formation
Master Informatique, Université de Lyon, 2018
Licence Informatique, Université de Lyon, 2016

Compétences
JavaScript, TypeScript, React, Node.js, SQL, Git, Docker

Langues
Français : langue maternelle. Anglais : courant, utilisé au quotidien dans un contexte professionnel.
${filler(40)}`;

const CLEAN_EN = `John Smith
Software Engineer
john.smith@example.com | +44 20 7946 0958 | London

Summary
Software engineer with six years of experience building web platforms for teams that care about reliability and about shipping useful features quickly.

Work Experience
Senior Engineer, Acme Ltd
March 2020 - Present
Led the migration of a monolith to services serving two million requests per day.
Cut deployment time from one hour to ten minutes by rebuilding the delivery pipeline.
Mentored four engineers and ran weekly design reviews for the whole team.

Engineer, Beta Corp
2017 - 2020
Built internal tools used by the finance and operations teams across three countries.
Introduced automated testing which reduced production incidents significantly.

Education
BSc Computer Science, University of Leeds, 2017

Skills
TypeScript, Python, PostgreSQL, AWS, Docker, Kubernetes

Languages
English: native. French: intermediate, used in meetings with partners abroad.
${filler(40)}`;

describe('runAtsChecks', () => {
  it('a clean reference CV yields no issues and a score of exactly 30', () => {
    const r = runAtsChecks(doc(CLEAN), 'fr');
    expect(r.issues).toEqual([]);
    expect(r.scoreOutOf30).toBe(30);
  });

  it('a realistic EN CV yields no issues', () => {
    const r = runAtsChecks(doc(CLEAN_EN), 'en');
    expect(r.issues).toEqual([]);
    expect(r.scoreOutOf30).toBe(30);
  });

  it('text without email or phone raises contact_missing', () => {
    const text = CLEAN.replace('claire.martin@example.com | 06 12 34 56 78 | Lyon', 'Lyon');
    const ids = runAtsChecks(doc(text), 'fr').issues.map((i) => i.id);
    expect(ids).toContain('contact_missing');
  });

  it('an email alone is enough for contact', () => {
    const text = CLEAN.replace(' | 06 12 34 56 78', '');
    const ids = runAtsChecks(doc(text), 'fr').issues.map((i) => i.id);
    expect(ids).not.toContain('contact_missing');
  });

  it('no recognised date raises dates_unclear', () => {
    const text = CLEAN.replace(/20\d\d|19\d\d|Présent/g, 'x').replace(/Janvier/g, 'x');
    const ids = runAtsChecks(doc(text), 'fr').issues.map((i) => i.id);
    expect(ids).toContain('dates_unclear');
  });

  it('a non-standard section quotes the offending line', () => {
    const text = `Paul Durand
Chef de projet
paul@example.com 06 11 22 33 44

Mon parcours de vie
Né en 1990 à Nantes, j'ai toujours aimé les ordinateurs et les voyages en train à travers toute l'Europe.
${filler(160)}
2015`;
    const r = runAtsChecks(doc(text), 'fr');
    const issue = r.issues.find((i) => i.id === 'section_name_unusual');
    expect(issue).toBeDefined();
    expect(issue?.line).toBe('Mon parcours de vie');
  });

  it('mixed-column text (alternating very short lines) raises layout_columns_suspected', () => {
    const lines: string[] = [];
    for (let i = 0; i < 8; i++) {
      lines.push('Python');
      lines.push('Responsable de la conception et du déploiement de la plateforme interne');
    }
    const text = `${CLEAN}\n${lines.join('\n')}`;
    const issue = runAtsChecks(doc(text), 'fr').issues.find(
      (i) => i.id === 'layout_columns_suspected',
    );
    expect(issue).toBeDefined();
    expect(issue?.line).toBe('Python');
  });

  it('more than 2 pages raises length', () => {
    const ids = runAtsChecks(doc(CLEAN, 3), 'fr').issues.map((i) => i.id);
    expect(ids).toContain('length');
  });

  it('fewer than 150 words raises length', () => {
    const ids = runAtsChecks(doc('Claire\nclaire@example.com\nExpérience 2020'), 'fr').issues.map(
      (i) => i.id,
    );
    expect(ids).toContain('length');
  });

  it('recognises FR and EN section names, accents and case insensitive', () => {
    for (const heading of ['Expérience', 'EXPERIENCE', 'experience', 'Formation', 'Education', 'COMPÉTENCES', 'Skills']) {
      const text = `Nom\na@b.co 0612345678\n\n${heading}\n2020 chose\n${filler(160)}`;
      const ids = runAtsChecks(doc(text), 'fr').issues.map((i) => i.id);
      expect(ids, heading).not.toContain('section_name_unusual');
    }
  });

  it('score is 30 minus 2 x severity per issue, floored at 0', () => {
    const r = runAtsChecks(doc('x'), 'en');
    const penalty = r.issues.reduce((s, i) => s + 2 * i.severity, 0);
    expect(r.scoreOutOf30).toBe(Math.max(0, 30 - penalty));
  });

  it('every messageKey exists in both dictionaries and never promises compatibility', () => {
    const r = runAtsChecks(doc('x'), 'en');
    const all = [
      ...r.issues.map((i) => i.messageKey),
      'ats.contact_missing', 'ats.dates_unclear', 'ats.section_name_unusual',
      'ats.layout_columns_suspected', 'ats.length_long', 'ats.length_short',
    ];
    for (const k of all) {
      expect(fr[k], k).toBeTruthy();
      expect(en[k], k).toBeTruthy();
      expect(fr[k]).not.toMatch(/100\s?%|top\s?3/i);
      expect(en[k]).not.toMatch(/100\s?%|top\s?3/i);
    }
  });

  it('clean CV minus Formation and Compétences raises no section_name_unusual', () => {
    const text = CLEAN.replace(/Formation\n[^\n]*\n[^\n]*\n\n/, '').replace(/Compétences\n[^\n]*\n\n/, '');
    expect(text).not.toContain('Compétences');
    expect(text).not.toContain('Formation');
    const ids = runAtsChecks(doc(text), 'fr').issues.map((i) => i.id);
    expect(ids).not.toContain('section_name_unusual');
  });

  it('clean CV plus a "Mon parcours de vie" heading flags that exact line', () => {
    const text = CLEAN.replace('Langues\n', 'Mon parcours de vie\n');
    const issue = runAtsChecks(doc(text), 'fr').issues.find((i) => i.id === 'section_name_unusual');
    expect(issue?.line).toBe('Mon parcours de vie');
  });

  it('a job-title line right under the name is never flagged', () => {
    const text = `Claire Martin\nDéveloppeuse web\n\nclaire@example.com\n\n${CLEAN.split('\n').slice(4).join('\n')}`;
    const issues = runAtsChecks(doc(text), 'fr').issues;
    expect(issues.find((i) => i.line === 'Développeuse web')).toBeUndefined();
  });

  it('lines of years only, no real contact, still raise contact_missing', () => {
    const text = CLEAN.replace('claire.martin@example.com | 06 12 34 56 78 | Lyon', '2018\n2019\n2020\n2021\n2022');
    const ids = runAtsChecks(doc(text), 'fr').issues.map((i) => i.id);
    expect(ids).toContain('contact_missing');
  });

  it('phone-only contact passes, including +33 format', () => {
    for (const phone of ['06 12 34 56 78', '+33 6 12 34 56 78']) {
      const text = CLEAN.replace('claire.martin@example.com | 06 12 34 56 78 | Lyon', phone);
      const ids = runAtsChecks(doc(text), 'fr').issues.map((i) => i.id);
      expect(ids, phone).not.toContain('contact_missing');
    }
  });
});
