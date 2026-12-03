import { CONFIG } from '../../config';
import type { InputState } from '../../input/Input';
import { createWaveSample } from '../../world/ocean/WaveModel';
import type { Surfer } from '../Surfer';
import type { SurferState } from './SurferState';

/**
 * Sitter overskrevs på brettet og venter på bølger. Han kan snu seg raskt på stedet, og legger seg ned
 * og padler så snart spilleren ber om fart framover. Brettet ligger dypt og driver med vannet.
 */
export class SittingState implements SurferState {
  readonly id = 'sitting' as const;
  private readonly sample = createWaveSample();

  enter(surfer: Surfer): void {
    surfer.anim.prone = 1;
    surfer.anim.sit = 1;
    surfer.anim.ride = 0;
    surfer.anim.walkAmount = 0;
    surfer.anim.armCycle[0] = 0;
    surfer.anim.armCycle[1] = 0;
    surfer.pitch = 0;
    surfer.roll = 0;
  }

  update(surfer: Surfer, dt: number, input: InputState): void {
    const c = CONFIG.surfer;
    const p = c.paddle;
    const pos = surfer.position;

    const forward = surfer.steer(input, c.sit.turnRate, dt);

    const water = surfer.world.waves.sample(pos.x, pos.z, this.sample);
    const pull = 1 - Math.exp(-c.sit.drag * dt);
    surfer.velocityX += (water.flowX * p.flowInfluence - surfer.velocityX) * pull;
    surfer.velocityZ += (water.flowZ * p.flowInfluence - surfer.velocityZ) * pull;
    pos.x += surfer.velocityX * dt;
    pos.z += surfer.velocityZ * dt;
    pos.y = water.height - p.draft;
    surfer.surfaceNormal.set(water.nx, water.ny, water.nz);

    if (surfer.world.waterDepth(pos.x, pos.z) < c.exitPaddleDepth) {
      surfer.setState('walking');
      return;
    }
    if (surfer.checkWipeout(water)) return;
    if (forward > 0.15) surfer.setState('paddling');
  }
}
