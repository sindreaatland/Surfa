import * as THREE from 'three';
import { CONFIG } from '../config';
import { COLORS } from '../render/palette';
import { createToonMaterial } from '../render/shading';

/** Det tilstandene bestemmer om hvordan figuren skal se ut. Modellen glatter overgangene selv. */
export interface SurferAnim {
  /** 0 = står oppreist med brettet under armen, 1 = ligger på brettet. */
  prone: number;
  /** 0 = ligger på brettet, 1 = sitter overskrevs på det (bare når prone = 1). */
  sit: number;
  /** 1 = står på brettet i surfestilling (bare når prone = 0). */
  ride: number;
  /** Gangsyklusen (radianer) og hvor kraftig han går (0–1). */
  walkCycle: number;
  walkAmount: number;
  /** Padlesyklusen for venstre og høyre arm (0–1). 0 er hvilestilling med hendene i vannet foran. */
  armCycle: [number, number];
}

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Armens vinkel i hvilestilling når han ligger: fram og ned i vannet. */
const ARM_REST = -2.64;
/** Andelen av armens sirkel som er selve taket (resten er armen tilbake gjennom lufta). */
const ARM_PULL_SWEEP = 0.39;

/**
 * Surferen bygget av bokser. Modellen peker mot +z, med føttene (eller brettet) i origo.
 * Venstre side er +x.
 */
export class SurferModel {
  readonly root = new THREE.Group();

  private readonly board = new THREE.Group();
  private readonly body = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly arms: [THREE.Group, THREE.Group];
  private readonly legs: [THREE.Group, THREE.Group];

  private prone = 0;
  private sit = 0;
  private ride = 0;

  private readonly carryPosition = new THREE.Vector3(-0.43, 0.9, 0.08);
  private readonly carryRotation = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.16, 0, Math.PI / 2));
  private readonly pronePosition = new THREE.Vector3(0, 0.01, 0);
  private readonly proneRotation = new THREE.Quaternion();

  constructor() {
    const skin = createToonMaterial(COLORS.skin);
    const hair = createToonMaterial(COLORS.hair);
    const shorts = createToonMaterial(COLORS.shorts);
    const boardMaterial = createToonMaterial(COLORS.board);
    const stripe = createToonMaterial(COLORS.boardStripe);
    const fin = createToonMaterial(COLORS.wetsuit);

    const box = (
      parent: THREE.Object3D,
      material: THREE.Material,
      w: number,
      h: number,
      d: number,
      x: number,
      y: number,
      z: number,
    ): THREE.Mesh => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
      mesh.position.set(x, y, z);
      parent.add(mesh);
      return mesh;
    };

    // Brettet: dekk, en smalere nese som bøyer litt opp, hale, stripe og finne.
    const b = CONFIG.surfer.board;
    const deckLength = b.length * 0.76;
    box(this.board, boardMaterial, b.width, b.thickness, deckLength, 0, 0, -0.04 * b.length);
    const nose = box(this.board, boardMaterial, b.width * 0.7, b.thickness * 0.9, b.length * 0.16, 0, 0.012, 0.41 * b.length);
    nose.rotation.x = -0.13;
    box(this.board, boardMaterial, b.width * 0.74, b.thickness * 0.9, b.length * 0.1, 0, 0, -0.455 * b.length);
    box(this.board, stripe, b.width * 0.2, 0.012, deckLength * 0.96, 0, b.thickness / 2, -0.04 * b.length);
    box(this.board, fin, 0.03, 0.17, 0.22, 0, -b.thickness / 2 - 0.08, -0.38 * b.length);

    // Kroppen har origo i hofta.
    box(this.body, shorts, 0.42, 0.27, 0.25, 0, -0.04, 0);
    box(this.body, skin, 0.4, 0.5, 0.22, 0, 0.33, 0);
    this.head.position.set(0, 0.6, 0);
    box(this.head, skin, 0.23, 0.23, 0.23, 0, 0.13, 0);
    box(this.head, hair, 0.26, 0.1, 0.26, 0, 0.27, -0.005);
    box(this.head, hair, 0.26, 0.17, 0.08, 0, 0.17, -0.1);
    this.body.add(this.head);

    const limb = (x: number, y: number, w: number, length: number, material: THREE.Material): THREE.Group => {
      const pivot = new THREE.Group();
      pivot.position.set(x, y, 0);
      pivot.rotation.order = 'YXZ';
      box(pivot, material, w, length, w, 0, -length / 2 + 0.03, 0);
      this.body.add(pivot);
      return pivot;
    };
    this.arms = [limb(0.26, 0.53, 0.11, 0.58, skin), limb(-0.26, 0.53, 0.11, 0.58, skin)];
    this.legs = [limb(0.11, -0.1, 0.155, 0.84, skin), limb(-0.11, -0.1, 0.155, 0.84, skin)];

    this.root.add(this.board, this.body);
    this.update(0, { prone: 0, sit: 0, ride: 0, walkCycle: 0, walkAmount: 0, armCycle: [0, 0] });
  }

  /** Armens vinkel rundt skuldra for et punkt i padlesyklusen. Taket er første halvdel. */
  private static armAngle(cycle: number): number {
    const turn = cycle < 0.5 ? (cycle / 0.5) * ARM_PULL_SWEEP : ARM_PULL_SWEEP + ((cycle - 0.5) / 0.5) * (1 - ARM_PULL_SWEEP);
    return ARM_REST + turn * Math.PI * 2;
  }

  update(dt: number, anim: SurferAnim): void {
    this.prone += (anim.prone - this.prone) * (1 - Math.exp(-7 * dt));
    if (dt === 0) this.prone = anim.prone;
    const p = this.prone * this.prone * (3 - 2 * this.prone);
    this.sit += (anim.sit - this.sit) * (1 - Math.exp(-5 * dt));
    if (dt === 0) this.sit = anim.sit;
    const s = this.sit * this.sit * (3 - 2 * this.sit) * p;
    const standing = 1 - p;
    this.ride += (anim.ride - this.ride) * (1 - Math.exp(-8 * dt));
    if (dt === 0) this.ride = anim.ride;
    const r = this.ride * this.ride * (3 - 2 * this.ride) * standing;

    const swing = Math.sin(anim.walkCycle) * 0.7 * anim.walkAmount * standing;
    const bob = Math.abs(Math.cos(anim.walkCycle)) * 0.04 * anim.walkAmount * standing;

    // Kroppen: oppreist, eller liggende med brystet litt løftet.
    this.body.position.set(0, lerp(0.92 + bob, lerp(0.21, 0.16, s), p), lerp(0, lerp(-0.3, -0.38, s), p));
    this.body.rotation.x = lerp(0.07 * anim.walkAmount, lerp(1.4, 0.12, s), p);
    // Surfestilling: sidelengs på brettet, lett sammenkrøpet, med blikket framover.
    this.body.position.y -= 0.1 * r;
    this.body.position.z -= 0.12 * r;
    this.body.rotation.x += 0.12 * r;
    this.body.rotation.y = swing * 0.12 + 1.25 * r;
    this.head.rotation.y = -1.1 * r;
    this.head.rotation.x = lerp(0, lerp(-1.0, 0, s), p);

    // Beina: pendler når han går, ligger rett bakover (med et lite spark) når han padler.
    const kick = 0.07 * Math.sin(anim.armCycle[0] * Math.PI * 2);
    // Sittende henger de ned i vannet på hver side av brettet.
    this.legs[0].rotation.x = swing + p * lerp(0.17 + kick, -0.55, s);
    this.legs[1].rotation.x = -swing + p * lerp(0.17 - kick, -0.55, s);
    this.legs[0].rotation.z = 0.5 * s + 0.42 * r;
    this.legs[1].rotation.z = -0.5 * s - 0.42 * r;

    // Armene: venstre pendler fritt, høyre holder brettet. Liggende går de i padlesirkel, vinklet ut forbi brettet.
    const standX = [-swing * 0.85, 0.14];
    const standZ = [0.09, -0.44];
    for (let i = 0; i < 2; i++) {
      const outward = i === 0 ? 1 : -1;
      const arm = this.arms[i];
      // Sittende hviler hendene på lårene.
      arm.rotation.x = lerp(standX[i], lerp(SurferModel.armAngle(anim.armCycle[i]), -0.45, s), p);
      arm.rotation.y = outward * 0.5 * p * (1 - s);
      arm.rotation.z = lerp(standZ[i], outward * 1.05, r) * standing;
      arm.rotation.x *= 1 - r;
    }

    // Brettet: under høyre arm når han står, under kroppen når han ligger.
    const onBoard = Math.max(p, r);
    this.board.position.lerpVectors(this.carryPosition, this.pronePosition, onBoard);
    this.board.position.y += bob * 0.6 * (1 - r) + Math.sin(onBoard * Math.PI) * 0.12;
    this.board.quaternion.slerpQuaternions(this.carryRotation, this.proneRotation, onBoard);
    // Sittende synker halen og nesa løfter seg.
    this.board.rotateX(-0.2 * s);
    this.board.position.y -= 0.05 * s;
  }
}
