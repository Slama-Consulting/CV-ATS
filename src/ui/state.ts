import type { ScoreResult } from '../core/score';
import type { AiErrorKind, ExtractedDoc, Finding, Lang, Offer } from '../types';

export type Screen = 'input' | 'running' | 'results' | 'editor' | 'history';
export type Tab = 'analyze' | 'model';

/** A translatable message: re-rendered in the current language on every toggle. */
export interface Msg {
  key: string;
  vars?: Record<string, string | number>;
}

export interface CvFileState {
  name: string;
  status: 'reading' | 'ok' | 'error';
  doc?: ExtractedDoc;
  error?: 'too_long' | 'too_big' | 'unsupported' | 'failed';
  pages?: number;
}

export interface RunState {
  cv: ExtractedDoc;
  offer: Offer;
  hasKey: boolean;
  titleOnly: boolean;
  degraded: boolean;
  missingLabels: string[];
  findings: Finding[];
  roomErrors: AiErrorKind[];
  writerError?: AiErrorKind;
  result?: { score: ScoreResult; before: ScoreResult; cv: string };
}

export interface AppState {
  screen: Screen;
  tab: Tab;
  key: string;
  remember: boolean;
  keyStatus?: { tone: 'ok' | 'err' | 'busy'; msg: Msg };
  cvFile?: CvFileState;
  cvText: string;
  offerText: string;
  offerLink: string;
  outLang: Lang;
  outLangTouched: boolean;
  formError?: Msg & { field?: string };
  run?: RunState;
  editorText: string;
}

/** What every screen returns to the shell. */
export interface ScreenView {
  el: HTMLElement;
  /** Receives focus when the screen appears. */
  heading: HTMLElement;
  destroy?(): void;
}
