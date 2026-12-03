import { CONFIG } from '../../config';
import type { InputState } from '../../input/Input';
import { createWaveSample, type WaveSample } from '../../world/ocean/WaveModel';
import { bySkill, type Surfer } from '../Surfer';
import type { SurferState } from './SurferState';

/**
 * Fysikken når han står på brettet. Brettet ligger i vannflaten, tyngdekraften drar det nedover langs
 * bølgeflaten, og railene holder det på kurs. Siden bølgeflaten selv vandrer innover, finner brettet en
 * likevekt på forsiden: kjører han ut på flata, bremser han og bølgen tar ham igjen; svinger han langs
 * bølgen, får han mer fart enn bølgen selv.
 */
function ridePhysics(surfer: Surfer, dt: number, brake: number, water: WaveSample): void {
  const r = CONFIG.surfer.ride;
  const pos = surfer.position;
  const forwardX = Math.sin(surfer.heading);
  const forwardZ = Math.cos(surfer.heading);
  const along = surfer.velocityX * forwardX + surfer.velocityZ * forwardZ;
  const sideways = surfer.velocityX * forwardZ - surfer.velocityZ * forwardX;
  const accelAlong = -(r.dragLinear + r.brake * brake) * along - r.dragQuadratic * along * Math.abs(along);
  const accelSideways = -r.grip * sideways;
  const slope = (r.slopeGravity * CONFIG.waves.gravity) / water.ny;

  surfer.velocityX += (accelAlong * forwardX + accelSideways * forwardZ + slope * water.nx) * dt;
  surfer.velocityZ += (accelAlong * forwardZ - accelSideways * forwardX + slope * water.nz) * dt;
  pos.x += surfer.velocityX * dt;
  pos.z += surfer.velocityZ * dt;
  pos.y = water.height;
  surfer.surfaceNormal.set(water.nx, water.ny, water.nz);
}

/** Pop-up: han spretter opp fra liggende til stående. Brettet glir videre uten styring imens. */
export class PopUpState implements SurferState {
  readonly id = 'popUp' as const;
  private readonly sample = createWaveSample();
  private time = 0;

  enter(surfer: Surfer): void {
    this.time = 0;
    surfer.anim.prone = 0;
    surfer.anim.sit = 0;
    surfer.anim.ride = 1;
    surfer.anim.walkAmount = 0;
    surfer.anim.armCycle[0] = 0;
    surfer.anim.armCycle[1] = 0;
    surfer.turning = 0;
  }

  update(surfer: Surfer, dt: number, _input: InputState): void {
    const pos = surfer.position;
    const water = surfer.world.waves.sample(pos.x, pos.z, this.sample);
    ridePhysics(surfer, dt, 0, water);
    this.time += dt;
    if (this.time >= bySkill(CONFIG.surfer.catch.popUpTime)) surfer.setState('riding');
  }
}

/** Står på brettet og rir bølgen: venstre/høyre svinger, ned bremser. */
export class RidingState implements SurferState {
  readonly id = 'riding' as const;
  private readonly sample = createWaveSample();
  private slowTime = 0;

  enter(surfer: Surfer): void {
    this.slowTime = 0;
    surfer.anim.prone = 0;
    surfer.anim.ride = 1;
  }

  update(surfer: Surfer, dt: number, input: InputState): void {
    const c = CONFIG.surfer;
    const r = c.ride;
    const pos = surfer.position;

    surfer.steer(input, r.turnRate, dt);
    const water = surfer.world.waves.sample(pos.x, pos.z, this.sample);
    ridePhysics(surfer, dt, Math.max(0, -input.moveY), water);

    if (surfer.world.waterDepth(pos.x, pos.z) < c.exitPaddleDepth) {
      surfer.setState('walking');
      return;
    }

    // Skumveggen tar ham hvis den treffer brettet på tvers; rett foran skummet kan han ri det inn.
    const alignment = Math.sin(surfer.heading) * water.faceDirX + Math.cos(surfer.heading) * water.faceDirZ;
    if (water.foam > c.wipeout.minFoam && water.boreHeight > bySkill(c.wipeout.minHeight) && alignment < r.foamAlignment) {
      surfer.hitHeight = water.boreHeight;
      surfer.setState('wipeout');
      return;
    }

    // Uten fart synker brettet, og han legger seg ned igjen.
    const speed = Math.hypot(surfer.velocityX, surfer.velocityZ);
    this.slowTime = speed < r.endSpeed ? this.slowTime + dt : 0;
    if (this.slowTime > r.endTime) surfer.setState('paddling');
  }
}
