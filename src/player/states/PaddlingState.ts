import { CONFIG } from '../../config';
import type { InputState } from '../../input/Input';
import { createWaveSample } from '../../world/ocean/WaveModel';
import { bySkill, type Surfer } from '../Surfer';
import type { SurferState } from './SurferState';

/**
 * Ligger på brettet og padler. Fart kommer i padletak (ikke en jevn motor), vannmotstand bremser,
 * og brettet ligger i vannflaten og følger bølgenormalen.
 */
export class PaddlingState implements SurferState {
  readonly id = 'paddling' as const;
  private readonly sample = createWaveSample();
  /** Hvilken arm som tar neste tak når begge hviler (0 = venstre, 1 = høyre). */
  private nextArm = 0;
  private idleTime = 0;

  enter(surfer: Surfer): void {
    surfer.anim.prone = 1;
    surfer.anim.sit = 0;
    surfer.anim.ride = 0;
    this.idleTime = 0;
    surfer.anim.armCycle[0] = 0;
    surfer.anim.armCycle[1] = 0;
    surfer.anim.walkAmount = 0;
    surfer.pitch = 0;
    surfer.roll = 0;
  }

  update(surfer: Surfer, dt: number, input: InputState): void {
    const c = CONFIG.surfer;
    const p = c.paddle;
    const pos = surfer.position;

    const push = surfer.steer(input, p.turnRate, dt);
    const forwardX = Math.sin(surfer.heading);
    const forwardZ = Math.cos(surfer.heading);

    // Padletak: fram = begge armer annenhver gang. Bare sving = den ytre armen padler alene.
    const forward = push > 0.15;
    const turnOnly = !forward && Math.abs(surfer.turning) > 0.3;
    const wants = [forward || (turnOnly && surfer.turning > 0), forward || (turnOnly && surfer.turning < 0)];
    const effort = forward ? Math.max(0.5, push) : 0.35;
    const cycles = surfer.anim.armCycle;
    let pull = 0;
    for (let i = 0; i < 2; i++) {
      const other = cycles[1 - i];
      let cycle = cycles[i];
      if (cycle === 0 && wants[i]) {
        // En arm starter når den andre er halvveis (eller hviler og det er denne armens tur).
        const otherResting = other === 0;
        const myTurn = this.nextArm === i || !wants[1 - i];
        if ((otherResting && myTurn) || other >= 0.5) {
          cycle = 1e-4;
          this.nextArm = 1 - i;
        }
      }
      if (cycle > 0) {
        cycle += dt / p.strokeCycle;
        if (cycle >= 1) cycle = 0;
      }
      // Selve taket er første halvdel av syklusen, sterkest midt i.
      if (cycle > 0 && cycle < 0.5) pull += Math.sin((cycle / 0.5) * Math.PI);
      cycles[i] = cycle;
    }
    const thrust = pull * p.strokeAccel * effort;

    // Vannet her: høyde, normal og strøm fra bølgemodellen.
    const water = surfer.world.waves.sample(pos.x, pos.z, this.sample);
    const flowX = water.flowX * p.flowInfluence;
    const flowZ = water.flowZ * p.flowInfluence;

    // Motstand regnes mot vannet (ikke bunnen), så strømmen i bølgene tar tak i brettet.
    const relativeX = surfer.velocityX - flowX;
    const relativeZ = surfer.velocityZ - flowZ;
    const along = relativeX * forwardX + relativeZ * forwardZ;
    const sideways = relativeX * forwardZ - relativeZ * forwardX;
    const accelAlong = thrust - p.dragLinear * along - p.dragQuadratic * along * Math.abs(along);
    const accelSideways = -p.lateralDrag * sideways;

    // Tyngdekraften drar brettet nedover langs vannflaten (det som senere lar ham ta en bølge).
    const slope = (p.slopeGravity * CONFIG.waves.gravity) / water.ny;

    surfer.velocityX += (accelAlong * forwardX + accelSideways * forwardZ + slope * water.nx) * dt;
    surfer.velocityZ += (accelAlong * forwardZ - accelSideways * forwardX + slope * water.nz) * dt;
    pos.x += surfer.velocityX * dt;
    pos.z += surfer.velocityZ * dt;
    pos.y = water.height - p.draft;
    surfer.surfaceNormal.set(water.nx, water.ny, water.nz);

    if (surfer.world.waterDepth(pos.x, pos.z) < c.exitPaddleDepth) {
      surfer.setState('walking');
      return;
    }

    if (surfer.checkWipeout(water)) return;

    // Uten styring en stund setter han seg opp på brettet og venter.
    const idle = Math.abs(input.moveX) < 0.15 && input.moveY < 0.15;
    const speed = Math.hypot(surfer.velocityX, surfer.velocityZ);
    this.idleTime = idle && speed < c.sit.idleSpeed ? this.idleTime + dt : 0;
    if (this.idleTime > c.sit.idleTime) {
      surfer.setState('sitting');
      return;
    }

    // Har han fått bølgen? Han ligger på forsiden, peker med den og har fått opp farten.
    const k = c.catch;
    const alignment = forwardX * water.faceDirX + forwardZ * water.faceDirZ;
    const speedWithWave = surfer.velocityX * water.faceDirX + surfer.velocityZ * water.faceDirZ;
    surfer.canPopUp =
      water.faceHeight >= k.minHeight &&
      water.facePhase > k.phaseMin &&
      water.facePhase < 0 &&
      alignment > k.minAlignment &&
      speedWithWave > bySkill(k.speedRatio) * water.faceSpeed;

    if (!input.actionPressed) return;
    if (surfer.canPopUp) {
      // For sent: leppa har alt landet på ham, og han går over ende.
      if (water.faceFoam > k.lateFoam && water.foam > k.lateFoam) {
        surfer.hitHeight = water.faceHeight;
        surfer.setState('wipeout');
      } else {
        surfer.setState('popUp');
      }
    } else if (surfer.duckCooldown <= 0) {
      surfer.setState('duckDiving');
    }
  }
}
