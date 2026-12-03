import type { InputState } from '../../input/Input';
import type { Surfer } from '../Surfer';

/**
 * Tilstandene surferen kan være i.
 * Å ta bølgen er ikke en egen tilstand: PaddlingState setter surfer.canPopUp når han har fått den.
 */
export type SurferStateId = 'walking' | 'sitting' | 'paddling' | 'duckDiving' | 'wipeout' | 'popUp' | 'riding';

/** Én tilstand i surferens tilstandsmaskin. Tilstanden eier fysikken og animasjonsmålene mens den er aktiv. */
export interface SurferState {
  readonly id: SurferStateId;
  /** Kalles når surferen går inn i tilstanden. */
  enter(surfer: Surfer): void;
  /** Kalles hvert bilde. Bytter tilstand med surfer.setState(...) når det er på tide. */
  update(surfer: Surfer, dt: number, input: InputState): void;
}
