import type { InputState } from '../../input/Input';
import type { Surfer } from '../Surfer';

/**
 * Tilstandene surferen kan være i. Fase 1 har de to første.
 * Senere faser legger til: 'duckDiving' | 'catchingWave' | 'popUp' | 'riding' | 'wipeout'.
 */
export type SurferStateId = 'walking' | 'paddling';

/** Én tilstand i surferens tilstandsmaskin. Tilstanden eier fysikken og animasjonsmålene mens den er aktiv. */
export interface SurferState {
  readonly id: SurferStateId;
  /** Kalles når surferen går inn i tilstanden. */
  enter(surfer: Surfer): void;
  /** Kalles hvert bilde. Bytter tilstand med surfer.setState(...) når det er på tide. */
  update(surfer: Surfer, dt: number, input: InputState): void;
}
