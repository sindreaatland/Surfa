import { CONFIG } from '../../config';
import type { InputState } from '../../input/Input';
import type { Surfer } from '../Surfer';
import type { SurferState } from './SurferState';

/** Går på stranden (og vader i grunt vann) med brettet under armen. */
export class WalkingState implements SurferState {
  readonly id = 'walking' as const;
  private speed = 0;

  enter(surfer: Surfer): void {
    const c = CONFIG.surfer;
    surfer.anim.prone = 0;
    surfer.anim.sit = 0;
    surfer.anim.ride = 0;
    // Ta med farten fra padlingen inn i de første stegene.
    const along = surfer.velocityX * Math.sin(surfer.heading) + surfer.velocityZ * Math.cos(surfer.heading);
    this.speed = Math.max(-c.walkSpeed, Math.min(c.walkSpeed, along));
  }

  update(surfer: Surfer, dt: number, input: InputState): void {
    const c = CONFIG.surfer;
    const world = surfer.world;
    const pos = surfer.position;

    const forward = surfer.steer(input, c.walkTurnRate, dt);

    // Jo dypere han vader, jo tregere går det.
    const depth = world.waterDepth(pos.x, pos.z);
    const wading = Math.min(1, Math.max(0, depth / c.enterPaddleDepth));
    const slowdown = 1 - (1 - c.wadeSlowdown) * wading;
    const target = forward * c.walkSpeed * slowdown;
    const change = target - this.speed;
    const maxChange = c.walkAccel * dt;
    this.speed += Math.max(-maxChange, Math.min(maxChange, change));

    surfer.velocityX = Math.sin(surfer.heading) * this.speed;
    surfer.velocityZ = Math.cos(surfer.heading) * this.speed;
    pos.x += surfer.velocityX * dt;
    pos.z += surfer.velocityZ * dt;
    pos.y = world.bathymetry.height(pos.x, pos.z);
    surfer.surfaceNormal.set(0, 1, 0);

    surfer.anim.walkCycle += this.speed * dt * 3.6;
    surfer.anim.walkAmount = Math.min(1, Math.abs(this.speed) / (c.walkSpeed * 0.8));

    if (world.waterDepth(pos.x, pos.z) > c.enterPaddleDepth) surfer.setState('paddling');
  }
}
