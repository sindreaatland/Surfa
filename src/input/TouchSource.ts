/** Mål i CSS-piksler for berøringskontrollene. HUD-en tegner dem ut fra de samme tallene. */
export const TOUCH_LAYOUT = {
  joystickRadius: 52,
  /** Hvileposisjon for joysticken: avstand fra venstre kant og fra bunnen. */
  joystickRestX: 92,
  joystickRestY: 100,
  actionRadius: 40,
  /** Handlingsknappen: avstand fra høyre kant og fra bunnen. */
  actionRight: 84,
  actionBottom: 100,
  zoomRadius: 22,
  /** Zoomknappen: avstand fra høyre kant og fra toppen. */
  zoomRight: 38,
  zoomTop: 38,
  deadzone: 0.14,
};

/**
 * Berøring: en virtuell joystick nede til venstre (den flytter seg dit tommelen settes ned),
 * en handlingsknapp nede til høyre og en liten zoomknapp oppe til høyre.
 */
export class TouchSource {
  /** Blir true første gang skjermen berøres. Da vises kontrollene. */
  enabled: boolean;
  x = 0;
  y = 0;
  action = false;
  zoom = false;

  /** Joystickens fot og knott i CSS-piksler, til tegning. */
  baseX = 0;
  baseY = 0;
  knobX = 0;
  knobY = 0;

  private readonly element: HTMLElement;
  private joystickPointer: number | null = null;
  private actionPointer: number | null = null;
  private zoomPointer: number | null = null;

  constructor(element: HTMLElement) {
    this.element = element;
    this.enabled =
      new URLSearchParams(location.search).has('touch') || window.matchMedia('(pointer: coarse)').matches;
    this.resetJoystick();

    element.addEventListener('pointerdown', (e) => this.onDown(e));
    element.addEventListener('pointermove', (e) => this.onMove(e));
    element.addEventListener('pointerup', (e) => this.onUp(e));
    element.addEventListener('pointercancel', (e) => this.onUp(e));
    element.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('resize', () => this.resetJoystick());
  }

  get actionX(): number {
    return this.element.clientWidth - TOUCH_LAYOUT.actionRight;
  }

  get actionY(): number {
    return this.element.clientHeight - TOUCH_LAYOUT.actionBottom;
  }

  get zoomX(): number {
    return this.element.clientWidth - TOUCH_LAYOUT.zoomRight;
  }

  get zoomY(): number {
    return TOUCH_LAYOUT.zoomTop;
  }

  private resetJoystick(): void {
    this.baseX = TOUCH_LAYOUT.joystickRestX;
    this.baseY = this.element.clientHeight - TOUCH_LAYOUT.joystickRestY;
    this.knobX = this.baseX;
    this.knobY = this.baseY;
    this.x = 0;
    this.y = 0;
  }

  private onDown(e: PointerEvent): void {
    if (e.pointerType === 'mouse' && !this.enabled) return;
    this.enabled = true;
    e.preventDefault();
    const rect = this.element.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    const L = TOUCH_LAYOUT;

    if (Math.hypot(px - this.zoomX, py - this.zoomY) < L.zoomRadius * 1.6) {
      this.zoomPointer = e.pointerId;
      this.zoom = true;
    } else if (Math.hypot(px - this.actionX, py - this.actionY) < L.actionRadius * 1.5) {
      this.actionPointer = e.pointerId;
      this.action = true;
    } else if (px < rect.width * 0.5 && this.joystickPointer === null) {
      this.joystickPointer = e.pointerId;
      this.baseX = px;
      this.baseY = py;
      this.updateJoystick(px, py);
    } else {
      return;
    }
    this.element.setPointerCapture(e.pointerId);
  }

  private onMove(e: PointerEvent): void {
    if (e.pointerId !== this.joystickPointer) return;
    const rect = this.element.getBoundingClientRect();
    this.updateJoystick(e.clientX - rect.left, e.clientY - rect.top);
  }

  private onUp(e: PointerEvent): void {
    if (e.pointerId === this.joystickPointer) {
      this.joystickPointer = null;
      this.resetJoystick();
    }
    if (e.pointerId === this.actionPointer) {
      this.actionPointer = null;
      this.action = false;
    }
    if (e.pointerId === this.zoomPointer) {
      this.zoomPointer = null;
      this.zoom = false;
    }
  }

  private updateJoystick(px: number, py: number): void {
    const L = TOUCH_LAYOUT;
    let dx = (px - this.baseX) / L.joystickRadius;
    let dy = (py - this.baseY) / L.joystickRadius;
    const length = Math.hypot(dx, dy);
    if (length > 1) {
      dx /= length;
      dy /= length;
    }
    this.knobX = this.baseX + dx * L.joystickRadius;
    this.knobY = this.baseY + dy * L.joystickRadius;
    const dead = (v: number): number =>
      Math.abs(v) < L.deadzone ? 0 : (Math.sign(v) * (Math.abs(v) - L.deadzone)) / (1 - L.deadzone);
    this.x = dead(dx);
    this.y = -dead(dy);
  }
}
