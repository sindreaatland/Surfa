import { KeyboardSource } from './KeyboardSource';
import { TouchSource } from './TouchSource';

/** Handlingene spillet kjenner til. Resten av koden vet ikke om det kom fra tastatur eller berøring. */
export interface InputState {
  /** Styring: x er −1 (venstre) til +1 (høyre), y er −1 (tilbake) til +1 (fram). */
  moveX: number;
  moveY: number;
  /** Handlingsknappen holdes inne (duck dive / pop-up i senere faser). */
  action: boolean;
  /** Handlingsknappen ble trykket ned i dette bildet. */
  actionPressed: boolean;
  /** Zoom ble trykket i dette bildet. */
  zoomPressed: boolean;
}

/** Samler tastatur og berøring til én InputState. Kall update() én gang per bilde. */
export class Input {
  readonly state: InputState = { moveX: 0, moveY: 0, action: false, actionPressed: false, zoomPressed: false };
  readonly keyboard = new KeyboardSource();
  readonly touch: TouchSource;

  private previousAction = false;
  private previousZoom = false;

  constructor(element: HTMLElement) {
    this.touch = new TouchSource(element);
  }

  update(): void {
    const k = this.keyboard;
    const t = this.touch;
    const s = this.state;
    const keyboardActive = k.x !== 0 || k.y !== 0;
    s.moveX = keyboardActive ? k.x : t.x;
    s.moveY = keyboardActive ? k.y : t.y;

    const action = k.action || t.action;
    const zoom = k.zoom || t.zoom;
    s.action = action;
    s.actionPressed = action && !this.previousAction;
    s.zoomPressed = zoom && !this.previousZoom;
    this.previousAction = action;
    this.previousZoom = zoom;
  }
}
