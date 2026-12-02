import * as THREE from 'three';
import { CONFIG } from '../config';

const deg = Math.PI / 180;

/**
 * Kameraet står skrått bak surferen – noen meter over bakken og et godt stykke unna – og ser i en FAST
 * retning. Det følger ikke surferen 1:1: det siger rolig etter (lav followRate), så surferen kan bevege
 * seg litt rundt i bildet før kameraet henter ham inn.
 *
 * Mot «pixel crawl»: posisjonen snappes til pikselrutenettet i surferens avstand (i kameraets eget plan).
 * Det som da mangler på den myke bevegelsen (under én piksel) legges i shiftX/shiftY, som PixelRenderer
 * bruker til å forskyve det ferdige bildet.
 */
export class CameraRig {
  readonly camera = new THREE.PerspectiveCamera();
  /** Brøkdel av en lavoppløselig piksel bildet skal forskyves (x mot høyre, y opp). */
  shiftX = 0;
  shiftY = 0;

  private readonly target = new THREE.Vector3();
  private height = CONFIG.camera.heights[0];
  private distance = CONFIG.camera.distances[0];
  private zoomIndex = 0;

  private readonly forward = new THREE.Vector3();
  private readonly right = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private readonly position = new THREE.Vector3();

  constructor() {
    this.camera.rotation.order = 'YXZ';
  }

  /** Bytter mellom nært og utzoomet kamera. */
  toggleZoom(): void {
    this.zoomIndex = (this.zoomIndex + 1) % CONFIG.camera.distances.length;
  }

  /** Setter kameraet rett på plass uten myk overgang (ved oppstart). */
  snapTo(focus: THREE.Vector3): void {
    this.target.copy(focus);
    this.target.y += CONFIG.camera.targetHeight;
  }

  /**
   * @param focus surferens posisjon
   * @param focalPixels brennvidden i lavoppløselige piksler (fra PixelRenderer)
   */
  update(dt: number, focus: THREE.Vector3, focalPixels: number): void {
    const c = CONFIG.camera;
    const follow = 1 - Math.exp(-c.followRate * dt);
    this.target.x += (focus.x - this.target.x) * follow;
    this.target.y += (focus.y + c.targetHeight - this.target.y) * follow;
    this.target.z += (focus.z - this.target.z) * follow;
    const zoom = 1 - Math.exp(-c.zoomRate * dt);
    this.distance += (c.distances[this.zoomIndex] - this.distance) * zoom;
    this.height += (c.heights[this.zoomIndex] - this.height) * zoom;

    // Helningen følger av høyde og avstand; den endres bare mens man zoomer.
    const pitch = Math.min(c.maxPitchDeg * deg, Math.asin(Math.min(0.9, this.height / this.distance)));
    this.camera.rotation.set(-pitch, c.yawDeg * deg + Math.PI, 0);
    this.camera.updateMatrixWorld();
    this.right.setFromMatrixColumn(this.camera.matrixWorld, 0);
    this.up.setFromMatrixColumn(this.camera.matrixWorld, 1);
    this.forward.setFromMatrixColumn(this.camera.matrixWorld, 2).negate();

    // Halve bildebredden per meter avstand, så plasseringen følger vindusbredden.
    const halfWidth = Math.tan((this.camera.fov * deg) / 2) * this.camera.aspect;
    // Kameraet flyttes til høyre, så surferen havner i venstre del av bildet med bølgen foran seg.
    this.position
      .copy(this.target)
      .addScaledVector(this.forward, -this.distance)
      .setY(this.target.y - CONFIG.camera.targetHeight + this.height)
      .addScaledVector(this.right, c.sideOffset * this.distance * halfWidth);

    // Snapp posisjonen til pikselrutenettet i surferens avstand.
    const pixelSize = this.distance / focalPixels;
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
