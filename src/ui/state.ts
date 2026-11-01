import type { ScoreResult } from '../core/score';
import type { LetterInputs } from '../dossier/letter';
import type { SearchResult } from '../search/orchestrator';
import type { LinkSource } from '../search/sources';
import type { Decision, ScoredListing, SearchProfile } from '../search/types';
import type { AiErrorKind, ExtractedDoc, Finding, Lang, Offer } from '../types';

export type Screen = 'input' | 'running' | 'results' | 'editor' | 'history' | 'titles' | 'searching' | 'offers' | 'dossiers';
export type Tab = 'analyze' | 'model' | 'jobs';

/**
 * One dossier of screen 6, in memory only (it holds the CV: never saved). `idle` = not started
 * (or cancelled), `pending` = queued or running, `done` = buildDossier answered (a part may
 * still carry its error), `error` = nothing could be written.
 */
export interface DossierState {
  status: 'idle' | 'pending' | 'done' | 'error';
  cv?: string;
  letter?: string;
  inputs: LetterInputs;
  cvError?: AiErrorKind;
  letterError?: AiErrorKind;
  /** The document tab shown (screen state, kept across a language switch). */
  tab?: 'cv' | 'letter';
}

export type OffersSort = 'score' | 'rate' | 'date';

/** Screen 4 choices (filter, sort, open reports): kept when the screen is rebuilt (language switch). */
export interface OffersUi {
  /** Decisions shown (all by default). */
  decisions: Decision[];
  sort: OffersSort;
  /** Ids of the listings whose report region is open. */
  expanded: string[];
}

/** The "find missions" journey: screens 2 to 6 keep their choices here (language switch, Back, Start over). */
export interface JobsState {
  profile: SearchProfile;
  /** Titles shown as checkboxes (profile titles ∪ suggestions ∪ added), at most 10; checked = profile.titles. */
  titlesSuggested: string[];
  customSources: LinkSource[];
  /** Set when the local engine answered; absent = link and paste mode. */
  engine?: { sources: { id: string; label: string }[] };
  listings: ScoredListing[];
  selected: string[];
  dossiers: Record<string, DossierState>;
  searchResult?: SearchResult;
  // --- screen state (not saved) ---
  /** The CV text resolved by "Continue". */
  cvText: string;
  /** The CV document resolved by "Continue" (file or pasted text): the one the dossiers are built from. */
  cvDoc?: ExtractedDoc;
  engineCheck: 'idle' | 'checking' | 'done';
  /** The title list was built from the CV (once, on the first Continue). */
  titlesReady: boolean;
  refining: boolean;
  titlesMsg?: Msg;
  siteMsg?: Msg;
  launchMsg?: Msg;
  formError?: Msg & { field?: string };
  drafts: { title: string; siteLabel: string; siteUrl: string };
  offersUi: OffersUi;
}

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
  jobs?: JobsState;
}

/** What every screen returns to the shell. */
export interface ScreenView {
  el: HTMLElement;
  /** Receives focus when the screen appears. */
  heading: HTMLElement;
  destroy?(): void;
}
