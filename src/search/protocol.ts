import type { Listing } from './types';

export type EngineEvent =
  | { type: 'source_started'; sourceId: string }
  | { type: 'listing'; listing: Listing }
  | { type: 'source_done'; sourceId: string; count: number }
  | { type: 'source_error'; sourceId: string; reason: 'blocked' | 'timeout' | 'changed' | 'forbidden' }
  | { type: 'done' };

export interface SearchRequest {
  titles: string[];
  sourceIds: string[];
  maxPerSource: number;
  zone: string;
}
