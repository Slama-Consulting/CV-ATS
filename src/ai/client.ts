import type Anthropic from '@anthropic-ai/sdk';
import { AiError, type ContentPart } from '../types';

type Sdk = typeof import('@anthropic-ai/sdk').default;

export type SdkImporter = () => Promise<Sdk>;

// The SDK is loaded on the first API call, outside the main bundle (it is only
// needed once a key is set and a call is made).
const importSdk: SdkImporter = () => import('@anthropic-ai/sdk').then((m) => m.default);

// One in-flight/settled load per importer. A failed load (offline blip, stale
// chunk after a deploy) is forgotten so the next call retries: the key lives in
// memory only, and a cached rejection would force a reload that loses it.
const sdkLoads = new Map<SdkImporter, Promise<Sdk>>();
function loadSdk(importer: SdkImporter): Promise<Sdk> {
  let p = sdkLoads.get(importer);
  if (!p) {
    p = importer().catch((e: unknown) => {
      sdkLoads.delete(importer);
      throw e;
    });
    sdkLoads.set(importer, p);
  }
  return p;
}

// Cheapest model that is sufficient for structured JSON output. Haiku 4.5 is
// listed in the SDK's model types and its pricing is known (USD 1 in / 5 out
// per million tokens). A newer haiku-5-5 exists in the SDK types but its
// pricing is not verified, so we stay on 4.5 until it is.
export const MODEL = 'claude-haiku-4-5';

const USD_IN_PER_MTOK = 1;
const USD_OUT_PER_MTOK = 5;
const EUR_PER_USD = 0.92;
export const CHARS_PER_TOKEN = 3.5;

export interface CompleteOpts {
  system: string;
  user: string | ContentPart[];
  schemaName?: string;
  maxTokens: number;
}

export interface AiClient {
  complete(opts: CompleteOpts): Promise<string>;
  probe(): Promise<void>;
  estimateCostEur(inputChars: number, outputTokens: number): number;
}

type ImageMedia = 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp';

function toBlocks(user: string | ContentPart[]): Anthropic.ContentBlockParam[] {
  if (typeof user === 'string') return [{ type: 'text', text: user }];
  return user.map((p): Anthropic.ContentBlockParam => {
    if (p.type === 'text') return { type: 'text', text: p.text };
    const m = /^data:(image\/[a-z+]+);base64,(.*)$/s.exec(p.dataUrl);
    if (!m) throw new AiError('bad_response', 'invalid image data URL');
    return {
      type: 'image',
      source: { type: 'base64', media_type: m[1] as ImageMedia, data: m[2] },
    };
  });
}

function mapError(e: unknown, SdkClass: Sdk | undefined): AiError {
  if (e instanceof AiError) return e;
  if (SdkClass && e instanceof SdkClass.APIError && typeof e.status === 'number') {
    const msg = (e.message ?? '').toLowerCase();
    if (e.status === 401 || e.status === 403) return new AiError('invalid_key', e.message);
    if (e.status === 402) return new AiError('no_credit', e.message);
    if (e.status === 400 && msg.includes('credit')) return new AiError('no_credit', e.message);
    if (e.status === 429) return new AiError('rate_limit', e.message);
    return new AiError('bad_response', e.message);
  }
  return new AiError('network', e instanceof Error ? e.message : String(e));
}

/** `importer` is injectable for tests; the default loads the bundled SDK chunk. */
export function createClient(apiKey: string, importer: SdkImporter = importSdk): AiClient {
  // The key lives only in this closure (memory); it is never persisted.
  let SdkClass: Sdk | undefined;
  let sdk: Anthropic | undefined;

  async function complete(opts: CompleteOpts): Promise<string> {
    const system = opts.schemaName
      ? `${opts.system}\n\nRéponds uniquement par un JSON valide conforme au schéma "${opts.schemaName}", sans texte autour.`
      : opts.system;
    try {
      SdkClass ??= await loadSdk(importer);
      sdk ??= new SdkClass({
        apiKey,
        dangerouslyAllowBrowser: true,
        maxRetries: 0,
      });
      const res = await sdk.messages.create({
        model: MODEL,
        max_tokens: opts.maxTokens,
        system,
        messages: [{ role: 'user', content: toBlocks(opts.user) }],
      });
      const text = res.content
        .map((b) => (b.type === 'text' ? b.text : ''))
        .join('');
      if (!text.trim()) throw new AiError('bad_response', 'empty response');
      return text;
    } catch (e) {
      throw mapError(e, SdkClass);
    }
  }

  return {
    complete,
    async probe() {
      await complete({ system: 'Réponds "ok".', user: 'ping', maxTokens: 8 });
    },
    estimateCostEur(inputChars, outputTokens) {
      const inTok = inputChars / CHARS_PER_TOKEN;
      const usd =
        (inTok * USD_IN_PER_MTOK + outputTokens * USD_OUT_PER_MTOK) / 1_000_000;
      return usd * EUR_PER_USD;
    },
  };
}
