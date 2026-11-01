import { describe, expect, it } from 'vitest';
import { AI_ERROR_KINDS } from '../../src/types';
import { fr } from '../../src/i18n/fr';
import { en } from '../../src/i18n/en';
import { setLang } from '../../src/i18n';
import { errorLabel } from '../../src/scene/rooms';

// Every place that turns an AiErrorKind into text: the scene/results label and the key-test message.
const MAPS = ['scene.error', 'ui.key.error'];

describe('AiErrorKind labels', () => {
  it('lists the new kinds', () => {
    expect(AI_ERROR_KINDS).toEqual(
      expect.arrayContaining(['truncated', 'overloaded', 'timeout', 'invalid_key', 'network', 'bad_response']),
    );
  });

  it('every kind has a label in every key→label map, in both languages', () => {
    for (const dict of [fr, en] as Record<string, string>[]) {
      for (const map of MAPS) {
        for (const kind of AI_ERROR_KINDS) expect(dict[`${map}.${kind}`], `${map}.${kind}`).toBeTruthy();
      }
    }
  });

  it('the scene label of each kind is its own, not the generic fallback', () => {
    for (const lang of ['fr', 'en'] as const) {
      setLang(lang);
      const dict = (lang === 'fr' ? fr : en) as Record<string, string>;
      for (const kind of AI_ERROR_KINDS) expect(errorLabel(kind)).toBe(dict[`scene.error.${kind}`]);
    }
  });

  it('wording of the new kinds', () => {
    expect(fr['scene.error.overloaded']).toMatch(/surchargé/);
    expect(fr['scene.error.timeout']).toMatch(/délai dépassé/);
    expect(en['scene.error.overloaded']).toMatch(/overloaded/);
    expect(en['scene.error.timeout']).toMatch(/timed out|time/);
  });
});
