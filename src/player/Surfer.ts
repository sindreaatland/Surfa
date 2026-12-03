import * as THREE from 'three';
import { CONFIG } from '../config';
import type { InputState } from '../input/Input';
import type { World } from '../world/World';
import type { WaveSample } from '../world/ocean/WaveModel';
import { SurferModel, type SurferAnim } from './SurferModel';
import { DuckDivingState } from './states/DuckDivingState';
import { PaddlingState } from './states/PaddlingState';
import { PopUpState, RidingState } from './states/RidingState';
import { SittingState } from './states/SittingState';
import type { SurferState, SurferStateId } from './states/SurferState';
import { WalkingState } from './states/WalkingState';
import { WipeoutState } from './states/WipeoutState';

/** Verdien for ferdighetsnivået: values = [nybegynner, proff]. */
export function bySkill(values: number[]): number {
  return values[0] + (values[1] - values[0]) * CONFIG.surfer.skill;
}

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
  /** Ekstra stup (nesa ned) og rulling av figuren, brukt av duck dive og wipeout (radianer). */
  pitch = 0;
  roll = 0;
  /** Sekunder til han kan dukke igjen, og til han kan veltes igjen. */
  duckCooldown = 0;
  wipeoutImmunity = 0;
  /** Høyden på bølgen som veltet ham sist (settes av PaddlingState før wipeout). */
  hitHeight = 0;
  /** Sann mens han padler og har fått bølgen: nå kan han reise seg. */
  canPopUp = false;
  readonly anim: SurferAnim = { prone: 0, sit: 0, ride: 0, walkCycle: 0, walkAmount: 0, armCycle: [0, 0] };
  readonly model = new SurferModel();
  readonly world: World;

  private readonly states: Record<SurferStateId, SurferState> = {
    walking: new WalkingState(),
    sitting: new SittingState(),
    paddling: new PaddlingState(),
    duckDiving: new DuckDivingState(),
    wipeout: new WipeoutState(),
    popUp: new PopUpState(),
    riding: new RidingState(),
  };
  private state: SurferState = this.states.sitting;

  // Myk versjon av høyde og helning, så figuren ikke hopper ved tilstandsbytte eller småkrusning.
  private visualY = 0;
  private readonly visualUp = new THREE.Vector3(0, 1, 0);
  private lean = 0;
  private readonly basisX = new THREE.Vector3();
  private readonly basisZ = new THREE.Vector3();
  private readonly matrix = new THREE.Matrix4();
  private readonly rollQuat = new THREE.Quaternion();
  private readonly euler = new THREE.Euler();

  constructor(world: World) {
    this.world = world;
    const start = CONFIG.surfer.start;
    this.position.set(start.x, 0, start.z);
    this.position.y = world.waves.height(start.x, start.z);
    this.visualY = this.position.y;
    this.state.enter(this);
    this.updateModel(0, 0);
  }

  get stateId(): SurferStateId {
    return this.state.id;
  }

  setState(id: SurferStateId): void {
    if (id === this.state.id) return;
    this.canPopUp = false;
    this.state = this.states[id];
    this.state.enter(this);
  }

  /**
   * Styring sett fra surferen selv: venstre/høyre snur ham rundt sin egen akse (turnRate), opp går
   * framover dit han peker. Han vender seg altså ikke mot retningen man trykker.
   * Returnerer hvor mye «fram» som er bedt om (0–1).
   */
  steer(input: InputState, turnRate: number, dt: number): number {
    const turn = Math.abs(input.moveX) < 0.15 ? 0 : Math.max(-1, Math.min(1, input.moveX));
    // heading øker mot +x, som er til venstre for ham når heading = 0 – derfor minus.
    this.heading -= turn * turnRate * dt;
    this.turning = turn;
    return Math.max(0, Math.min(1, input.moveY));
  }

  /** Velter ham hvis skumveggen her er høy nok og treffer hardt (ikke når han alt følger med den). */
  checkWipeout(water: WaveSample): boolean {
    const wipe = CONFIG.surfer.wipeout;
    const relativeSpeed = Math.hypot(this.velocityX - water.flowX, this.velocityZ - water.flowZ);
    if (
      this.wipeoutImmunity > 0 ||
      water.foam <= wipe.minFoam ||
      water.boreHeight <= bySkill(wipe.minHeight) ||
      relativeSpeed <= wipe.minRelativeSpeed
    ) {
      return false;
    }
    this.hitHeight = water.boreHeight;
    this.setState('wipeout');
    return true;
  }

  update(dt: number, input: InputState): void {
    this.duckCooldown = Math.max(0, this.duckCooldown - dt);
    this.wipeoutImmunity = Math.max(0, this.wipeoutImmunity - dt);
    this.state.update(this, dt, input);

    const w = CONFIG.world;
    this.position.x = Math.min(w.playXMax, Math.max(w.playXMin, this.position.x));
    this.position.z = Math.min(w.playZMax, Math.max(w.playZMin, this.position.z));

    const id = this.state.id;
    const standing = id === 'riding' || id === 'popUp';
    const lean = standing ? CONFIG.surfer.ride.lean / 0.14 : id === 'paddling' || id === 'sitting' ? 1 : 0;
    this.updateModel(dt, this.turning * lean);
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
    root.quaternion.multiply(this.rollQuat.setFromEuler(this.euler.set(this.pitch, 0, this.lean + this.roll)));
    root.position.set(this.position.x, this.visualY, this.position.z);
    this.model.update(dt, this.anim);
  }
}
