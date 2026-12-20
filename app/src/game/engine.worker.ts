/// <reference lib="webworker" />
import { IsmctsOptions, MoveStats, Observation, ismctsSearch, mulberry32 } from '@danilobot/engine';

export interface SearchRequest {
  id: number;
  obs: Observation;
  options: Partial<IsmctsOptions>;
}

export interface SearchResponse {
  id: number;
  stats?: MoveStats[];
  error?: string;
}

self.onmessage = (e: MessageEvent<SearchRequest>) => {
  const { id, obs, options } = e.data;
  try {
    const rng = mulberry32((Math.random() * 2 ** 32) >>> 0);
    const stats = ismctsSearch(obs, rng, options);
    self.postMessage({ id, stats } satisfies SearchResponse);
  } catch (err) {
    self.postMessage({ id, error: String(err) } satisfies SearchResponse);
  }
};
