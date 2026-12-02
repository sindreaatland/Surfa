import * as THREE from 'three';
import { CONFIG } from '../config';
import type { InputState } from '../input/Input';
import type { World } from '../world/World';
import { SurferModel, type SurferAnim } from './SurferModel';
import { PaddlingState } from './states/PaddlingState';
import type { SurferState, SurferStateId } from './states/SurferState';
import { WalkingState } from './states/WalkingState';

/**
 * Surferen: posisjon, fart og en tilstandsmaskin som bestemmer hvordan han oppfører seg.
 * Tilstandene (states/) flytter ham og setter animasjonsmål; denne klassen plasserer figuren i scenen.
 */
export class Surfer {
  /** Føttene når han går, brettet når han padler. */
  readonly position = new THREE.Vector3();
  /** Retningen han peker: 0 = ut mot havet (+z), økende mot +x (venstre når man ser utover). */
  heading = 0;
  /** Fart langs bakken/vannflaten (m/s). */
  velocityX = 0;
  velocityZ = 0;
  /** Normalen på flaten han står/ligger på. */
  readonly surfaceNormal = new THREE.Vector3(0, 1, 0);
  /** Hvor hardt han svinger akkurat nå (−1 … 1, positiv = mot høyre for ham selv). */
  turning = 0;
  readonly anim: SurferAnim = { prone: 0, walkCycle: 0, walkAmount: 0, armCycle: [0, 0] };
  readonly model = new SurferModel();
  readonly world: World;

  private readonly states: Record<SurferStateId, SurferState> = {
    walking: new WalkingState(),
    paddling: new PaddlingState(),
  };
  private state: SurferState = this.states.walking;

  // Myk versjon av høyde og helning, så figuren ikke hopper ved tilstandsbytte eller småkrusning.
  private visualY = 0;
  private readonly visualUp = new THREE.Vector3(0, 1, 0);
  private lean = 0;
  private readonly basisX = new THREE.Vector3();
  private readonly basisZ = new THREE.Vector3();
  private readonly matrix = new THREE.Matrix4();
  private readonly roll = new THREE.Quaternion();

  constructor(world: World) {
    this.world = world;
    this.position.set(0, 0, -11);
    this.position.y = world.bathymetry.height(this.position.x, this.position.z);
    this.visualY = this.position.y;
    this.state.enter(this);
    this.updateModel(0, 0);
  }

  get stateId(): SurferStateId {
    return this.state.id;
  }

  setState(id: SurferStateId): void {
    if (id === this.state.id) return;
    this.state = this.states[id];
    this.state.enter(this);
  }

  /**
   * Skjermrelativ styring: spaken peker dit han skal. Han dreier mot den retningen (høyst turnRate)
   * og funksjonen returnerer hvor mye «fram» som gjenstår (0–1) når han ikke peker riktig vei ennå.
   * Kameraet er fast (camera.yawDeg): opp på skjermen er innover i bildet, høyre er til høyre.
   */
  steer(input: InputState, turnRate: number, dt: number): number {
    const strength = Math.min(1, Math.hypot(input.moveX, input.moveY));
    if (strength < 0.15) {
      this.turning = 0;
      return 0;
    }
    const yaw = (CONFIG.camera.yawDeg * Math.PI) / 180;
    const worldX = Math.sin(yaw) * input.moveY - Math.cos(yaw) * input.moveX;
    const worldZ = Math.cos(yaw) * input.moveY + Math.sin(yaw) * input.moveX;
    let delta = (Math.atan2(worldX, worldZ) - this.heading) % (Math.PI * 2);
    if (delta > Math.PI) delta -= Math.PI * 2;
    if (delta < -Math.PI) delta += Math.PI * 2;
    const step = Math.max(-turnRate * dt, Math.min(turnRate * dt, delta));
    this.heading += step;
    this.turning = Math.max(-1, Math.min(1, -delta * 2));
    return strength * Math.max(0, Math.cos(delta));
  }

  update(dt: number, input: InputState): void {
    this.state.update(this, dt, input);

    const w = CONFIG.world;
    this.position.x = Math.min(w.playXMax, Math.max(w.playXMin, this.position.x));
    this.position.z = Math.min(w.playZMax, Math.max(w.playZMin, this.position.z));

    this.updateModel(dt, this.state.id === 'paddling' ? this.turning : 0);
  }

  /** Plasserer figuren: mykt i høyden, rettet etter flatenormalen, og litt krenging i svinger. */
  private updateModel(dt: number, turn: number): void {
    const paddle = CONFIG.surfer.paddle;
    if (dt === 0) {
      this.visualY = this.position.y;
    } else {
      this.visualY += (this.position.y - this.visualY) * (1 - Math.exp(-14 * dt));
      this.visualUp.lerp(this.surfaceNormal, 1 - Math.exp(-paddle.tiltResponse * dt)).normalize();
      this.lean += (turn * 0.14 - this.lean) * (1 - Math.exp(-5 * dt));
    }

    const up = this.visualUp;
    const forwardX = Math.sin(this.heading);
    const forwardZ = Math.cos(this.heading);
    const dot = forwardX * up.x + forwardZ * up.z;
    this.basisZ.set(forwardX - up.x * dot, -up.y * dot, forwardZ - up.z * dot).normalize();
    this.basisX.crossVectors(up, this.basisZ);
    this.matrix.makeBasis(this.basisX, up, this.basisZ);

    const root = this.model.root;
    root.quaternion.setFromRotationMatrix(this.matrix);
    // Krenging: rotasjon rundt brettets lengdeakse.
    root.quaternion.multiply(this.roll.set(0, 0, Math.sin(this.lean / 2), Math.cos(this.lean / 2)));
    root.position.set(this.position.x, this.visualY, this.position.z);
    this.model.update(dt, this.anim);
  }
}
