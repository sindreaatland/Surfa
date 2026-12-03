import { CONFIG } from '../../config';
import type { InputState } from '../../input/Input';
import { createWaveSample } from '../../world/ocean/WaveModel';
import { bySkill, type Surfer } from '../Surfer';
import type { SurferState } from './SurferState';

/**
 * Wipeout: skumveggen har tatt ham. Han tumler rundt uten kontroll og dras med det brutte vannet
 * til han kommer opp igjen. Større bølge og lavere ferdighet gir lengre tur i vaskemaskinen.
 */
export class WipeoutState implements SurferState {
  readonly id = 'wipeout' as const;
  private readonly sample = createWaveSample();
  private time = 0;
  private duration = 0;
  private spin = 0;

  enter(surfer: Surfer): void {
    const w = CONFIG.surfer.wipeout;
    this.time = 0;
    this.duration = bySkill(w.duration) + w.durationPerHeight * surfer.hitHeight;
    // Rulleretningen følger hvilken side bølgen traff ham på.
    this.spin = Math.sin(surfer.heading) >= 0 ? 1 : -1;
    surfer.anim.armCycle[0] = 0;
    surfer.anim.armCycle[1] = 0;
    surfer.turning = 0;
    surfer.anim.sit = 0;
    surfer.anim.ride = 0;
    surfer.anim.prone = 1;
  }

  update(surfer: Surfer, dt: number, _input: InputState): void {
    const c = CONFIG.surfer;
    const w = c.wipeout;
    const pos = surfer.position;
    this.time += dt;
    const t = Math.min(1, this.time / this.duration);
    // Volden avtar mot slutten, så han flyter rolig opp.
    const violence = 1 - t * t;

    const water = surfer.world.waves.sample(pos.x, pos.z, this.sample);
    const pull = 1 - Math.exp(-w.drag * dt);
    surfer.velocityX += (water.flowX - surfer.velocityX) * pull;
    surfer.velocityZ += (water.flowZ - surfer.velocityZ) * pull;
    pos.x += surfer.velocityX * dt;
    pos.z += surfer.velocityZ * dt;

    const room = Math.max(0, surfer.world.waterDepth(pos.x, pos.z) - 0.2);
    const depth = Math.min(room, (0.25 + 0.2 * Math.sin(this.time * 5)) * Math.sin(Math.PI * t));
    pos.y = water.height - c.paddle.draft - depth;
    surfer.surfaceNormal.set(0, 1, 0);

    surfer.roll += this.spin * 7 * violence * dt;
    surfer.pitch = 0.5 * Math.sin(this.time * 6) * violence;
    surfer.heading += this.spin * 0.25 * violence * dt;

    if (t >= 1) {
      surfer.roll = 0;
      surfer.pitch = 0;
      surfer.wipeoutImmunity = w.immunity;
      surfer.setState(room < c.exitPaddleDepth ? 'walking' : 'paddling');
    }
  }
}
