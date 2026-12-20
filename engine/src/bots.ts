import { heuristicMove, policyMove } from './heuristic';
import { IsmctsOptions, ismctsMove } from './ismcts';
import { InferenceOptions } from './inference';
import { Observation, legalMovesObs, sampleState } from './observation';
import { Move } from './rules';
import { Rng, pick } from './rng';

export interface Bot {
  name: string;
  choose(obs: Observation, rng: Rng): Move;
}

export const randomBot: Bot = {
  name: 'random',
  choose: (obs, rng) => pick(rng, legalMovesObs(obs)),
};

export const heuristicBot: Bot = {
  name: 'heuristic',
  // L'euristica legge solo le informazioni note a `me`, quindi le carte
  // nascoste campionate a caso non influenzano la scelta.
  choose: (obs, rng) => heuristicMove(sampleState(obs, rng), obs.me),
};

export function ismctsBot(options: Partial<IsmctsOptions> = {}, name = 'ismcts'): Bot {
  return {
    name,
    choose: (obs, rng) => ismctsMove(obs, rng, options),
  };
}

/**
 * Crea un bot da una stringa:
 *   "random", "heuristic", "ismcts", "ismcts:2000", "ismcts:2000:inf",
 *   "ismcts:2000:inf:c=0.5:eps=0.2:pool=800:sharp=2:noise=0.3"
 */
export function botFromSpec(spec: string): Bot {
  const [kind, ...parts] = spec.split(':');
  switch (kind) {
    case 'random':
      return randomBot;
    case 'heuristic':
      return heuristicBot;
    case 'heuristic2':
      return {
        name: 'heuristic2',
        choose: (obs, rng) => policyMove(sampleState(obs, rng), obs.me, 2),
      };
    case 'ismcts': {
      const o: Partial<IsmctsOptions> = {};
      const inf: Partial<InferenceOptions> = {};
      let useInf = false;
      for (const part of parts) {
        const [key, value] = part.split('=');
        const v = Number(value);
        if (value === undefined && /^\d+$/.test(key)) o.iterations = Number(key);
        else if (key === 'inf') useInf = true;
        else if (key === 'noinf') o.inference = false;
        else if (key === 'c') o.exploration = v;
        else if (key === 'eps') o.rolloutEpsilon = v;
        else if (key === 'pol') o.policy = v as 1 | 2;
        else if (key === 'exact') o.exactBelow = v;
        else if (key === 'opp') o.opponentModel = value as 'tree' | 'policy';
        else if (key === 'pool') (inf.poolSize = v), (useInf = true);
        else if (key === 'sharp') (inf.declarationSharpness = v), (useInf = true);
        else if (key === 'noise') (inf.playNoise = v), (useInf = true);
        else throw new Error(`Opzione sconosciuta in "${spec}": ${part}`);
      }
      if (useInf) o.inference = inf;
      return ismctsBot(o, spec);
    }
    default:
      throw new Error(`Bot sconosciuto: ${spec}`);
  }
}
