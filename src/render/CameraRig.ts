import * as THREE from 'three';
import { CONFIG } from '../config';

const deg = Math.PI / 180;

/**
 * Kameraet ser på skrå ovenfra i en FAST vinkel (ortografisk, ingen perspektiv) og følger surferen
 * mykt ved å flytte seg – det roterer aldri. Opp på skjermen er ut mot havet (+z).
 *
 * Mot «pixel crawl»: posisjonen snappes til pikselrutenettet i kameraets eget plan. Det som da mangler
 * på den myke bevegelsen (under én piksel) legges i shiftX/shiftY, som PixelRenderer bruker til å
 * forskyve det ferdige bildet.
 */
export class CameraRig {
  readonly camera = new THREE.OrthographicCamera();
  /** Brøkdel av en lavoppløselig piksel bildet skal forskyves (x mot høyre, y opp). */
  shiftX = 0;
  shiftY = 0;
  /** Hvor mange meter én lavoppløselig piksel dekker akkurat nå. */
  pixelSize = 0.1;

  private readonly target = new THREE.Vector3();
  private viewHeight = CONFIG.camera.viewHeights[0];
  private zoomIndex = 0;

  private readonly forward = new THREE.Vector3();
  private readonly right = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private readonly position = new THREE.Vector3();

  constructor() {
    const c = CONFIG.camera;
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.set(-c.pitchDeg * deg, c.yawDeg * deg + Math.PI, 0);
    this.camera.near = CONFIG.render.near;
    this.camera.far = CONFIG.render.far;
    this.camera.updateMatrixWorld();
    this.right.setFromMatrixColumn(this.camera.matrixWorld, 0);
    this.up.setFromMatrixColumn(this.camera.matrixWorld, 1);
    this.forward.setFromMatrixColumn(this.camera.matrixWorld, 2).negate();
  }

  /** Bytter mellom nært og utzoomet kamera. */
  toggleZoom(): void {
    this.zoomIndex = (this.zoomIndex + 1) % CONFIG.camera.viewHeights.length;
  }

  /** Setter kameraet rett på plass uten myk overgang (ved oppstart). */
  snapTo(focus: THREE.Vector3): void {
    this.target.copy(focus);
    this.target.y += CONFIG.camera.targetHeight;
  }

  /**
   * @param focus surferens posisjon
   * @param pixelHeight høyden på det synlige bildet i lavoppløselige piksler
   * @param bufferWidth, bufferHeight størrelsen på det som faktisk rendres (med kant)
   */
  update(dt: number, focus: THREE.Vector3, pixelHeight: number, bufferWidth: number, bufferHeight: number): void {
    const c = CONFIG.camera;
    const follow = 1 - Math.exp(-c.followRate * dt);
    this.target.x += (focus.x - this.target.x) * follow;
    this.target.y += (focus.y + c.targetHeight - this.target.y) * follow;
    this.target.z += (focus.z - this.target.z) * follow;
    this.viewHeight += (c.viewHeights[this.zoomIndex] - this.viewHeight) * (1 - Math.exp(-c.zoomRate * dt));

    const pixelSize = this.viewHeight / pixelHeight;
    this.pixelSize = pixelSize;
    this.camera.left = (-bufferWidth / 2) * pixelSize;
    this.camera.right = (bufferWidth / 2) * pixelSize;
    this.camera.top = (bufferHeight / 2) * pixelSize;
    this.camera.bottom = (-bufferHeight / 2) * pixelSize;
    this.camera.updateProjectionMatrix();

    // Snapp posisjonen til pikselrutenettet (i kameraets eget plan).
    this.position.copy(this.target).addScaledVector(this.forward, -c.distance);
    const alongRight = this.position.dot(this.right);
    const alongUp = this.position.dot(this.up);
    const snappedRight = Math.round(alongRight / pixelSize) * pixelSize;
    const snappedUp = Math.round(alongUp / pixelSize) * pixelSize;
    this.camera.position
      .set(0, 0, 0)
      .addScaledVector(this.right, snappedRight)
      .addScaledVector(this.up, snappedUp)
      .addScaledVector(this.forward, this.position.dot(this.forward));
    this.camera.updateMatrixWorld();

    this.shiftX = -(alongRight - snappedRight) / pixelSize;
    this.shiftY = -(alongUp - snappedUp) / pixelSize;
  }
}
