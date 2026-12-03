import { CONFIG } from '../../config';
import type { InputState } from '../../input/Input';
import { createWaveSample } from '../../world/ocean/WaveModel';
import { bySkill, type Surfer } from '../Surfer';
import type { SurferState } from './SurferState';

/**
 * Duck dive: han presser brettet ned med nesa først, glir under bølgen og kommer opp bak den.
 * Jo mer fart han har inn i dykket, jo dypere kommer han – og jo dypere, jo mindre tar skumveggen tak.
 * Timingen er opp til spilleren: dykket varer en fast tid, og er dypest midt i.
 */
export class DuckDivingState implements SurferState {
  readonly id = 'duckDiving' as const;
  private readonly sample = createWaveSample();
  private time = 0;
  private maxDepth = 0;

  enter(surfer: Surfer): void {
    const d = CONFIG.surfer.duckDive;
    this.time = 0;
    const speed = surfer.velocityX * Math.sin(surfer.heading) + surfer.velocityZ * Math.cos(surfer.heading);
    const drive = Math.min(1, Math.max(0, speed / d.fullSpeed));
    const slow = bySkill(d.depthSlow);
    this.maxDepth = slow + (bySkill(d.depthFast) - slow) * drive;
    surfer.anim.armCycle[0] = 0;
    surfer.anim.armCycle[1] = 0;
  }

  update(surfer: Surfer, dt: number, _input: InputState): void {
    const c = CONFIG.surfer;
    const p = c.paddle;
    const d = c.duckDive;
    const pos = surfer.position;
    this.time += dt;
    const t = Math.min(1, this.time / d.duration);

    const water = surfer.world.waves.sample(pos.x, pos.z, this.sample);
    // Han kan ikke dukke dypere enn bunnen tillater.
    const room = Math.max(0, surfer.world.waterDepth(pos.x, pos.z) - 0.25);
    const depth = Math.min(room, this.maxDepth) * Math.sin(Math.PI * t);
    // Under vann slipper strømmen og helningen taket; helt i ly ved shelterDepth.
    const exposed = 1 - Math.min(1, depth / d.shelterDepth);

    const forwardX = Math.sin(surfer.heading);
    const forwardZ = Math.cos(surfer.heading);
    const flowX = water.flowX * p.flowInfluence * exposed;
    const flowZ = water.flowZ * p.flowInfluence * exposed;
    const relativeX = surfer.velocityX - flowX;
    const relativeZ = surfer.velocityZ - flowZ;
    const along = relativeX * forwardX + relativeZ * forwardZ;
    const sideways = relativeX * forwardZ - relativeZ * forwardX;
    // Lite motstand langs brettet under vann, så farten inn i dykket bærer ham gjennom.
    const accelAlong = -0.5 * p.dragLinear * along;
    const accelSideways = -p.lateralDrag * sideways;
    const slope = ((p.slopeGravity * CONFIG.waves.gravity) / water.ny) * exposed;

    surfer.velocityX += (accelAlong * forwardX + accelSideways * forwardZ + slope * water.nx) * dt;
    surfer.velocityZ += (accelAlong * forwardZ - accelSideways * forwardX + slope * water.nz) * dt;
    pos.x += surfer.velocityX * dt;
    pos.z += surfer.velocityZ * dt;
    pos.y = water.height - p.draft - depth;
    surfer.surfaceNormal.set(0, 1, 0);
    // Nesa ned på vei ned, opp igjen på vei opp.
    surfer.pitch = d.pitch * Math.sin(2 * Math.PI * t) * (this.maxDepth > 0 ? Math.min(1, room / this.maxDepth) : 0);
    surfer.turning = 0;

    if (t >= 1) {
      surfer.pitch = 0;
      surfer.duckCooldown = bySkill(d.cooldown);
      surfer.setState('paddling');
    }
  }
}
