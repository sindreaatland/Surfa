import { TOUCH_LAYOUT, type TouchSource } from '../input/TouchSource';
import { COLORS } from '../render/palette';
import type { PixelRenderer } from '../render/PixelRenderer';
import { FONT_HEIGHT, drawOutlinedText, measureText } from './pixelFont';

/** Det HUD-en viser. Spillet fyller inn dette hvert bilde. */
export interface HudInfo {
  /** Tilstanden med store bokstaver, f.eks. «GÅR». */
  stateLabel: string;
  /** Kontrollhjelp som korte biter; de brytes over flere linjer hvis skjermen er smal. */
  help: string[];
  zoomedOut: boolean;
  /** Bilder per sekund, eller null for å skjule. */
  fps: number | null;
}

/**
 * HUD i pikselfont på et eget lavoppløselig lerret oppå spillet, skalert med samme faktor som bildet.
 * Tegner også berøringskontrollene (joystick, handlingsknapp, zoom).
 */
export class Hud {
  private readonly canvas = document.createElement('canvas');
  private readonly ctx: CanvasRenderingContext2D;
  private readonly renderer: PixelRenderer;
  private readonly touch: TouchSource;
  private lastKey = '';

  constructor(container: HTMLElement, renderer: PixelRenderer, touch: TouchSource) {
    this.renderer = renderer;
    this.touch = touch;
    this.ctx = this.canvas.getContext('2d')!;
    this.canvas.style.pointerEvents = 'none';
    container.appendChild(this.canvas);
    this.resize();
  }

  resize(): void {
    const r = this.renderer;
    this.canvas.width = r.width;
    this.canvas.height = r.height;
    const cssScale = r.scale / (window.devicePixelRatio || 1);
    this.canvas.style.width = `${r.width * cssScale}px`;
    this.canvas.style.height = `${r.height * cssScale}px`;
    this.canvas.style.transform = `translate(${r.offsetX}px, ${r.offsetY}px)`;
    this.lastKey = '';
  }

  update(info: HudInfo): void {
    const t = this.touch;
    // Tegn bare på nytt når noe faktisk har endret seg.
    const key = [
      info.stateLabel,
      info.help.join('|'),
      info.zoomedOut,
      info.fps,
      t.enabled,
      t.action,
      Math.round(t.baseX),
      Math.round(t.baseY),
      Math.round(t.knobX),
      Math.round(t.knobY),
    ].join(';');
    if (key === this.lastKey) return;
    this.lastKey = key;

    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    ctx.clearRect(0, 0, w, h);

    drawOutlinedText(ctx, info.stateLabel, 5, 5, COLORS.hudLight, COLORS.hudDark);
    if (info.fps !== null) {
      const text = `${info.fps} FPS`;
      drawOutlinedText(ctx, text, 5, 16, COLORS.sunGlow, COLORS.hudDark);
    }

    // Kontrollhjelp: pakk bitene i linjer som får plass, sentrert. Nederst på PC, øverst ved berøring.
    const gap = 8;
    const lines: string[][] = [[]];
    let lineWidth = 0;
    for (const part of info.help) {
      const partWidth = measureText(part);
      if (lineWidth > 0 && lineWidth + gap + partWidth > w - 10) {
        lines.push([]);
        lineWidth = 0;
      }
      lines[lines.length - 1].push(part);
      lineWidth += (lineWidth > 0 ? gap : 0) + partWidth;
    }
    const lineHeight = FONT_HEIGHT + 3;
    let y = t.enabled ? 16 : h - 5 - lines.length * lineHeight + 3;
    for (const line of lines) {
      const total = line.reduce((sum, part) => sum + measureText(part), 0) + gap * (line.length - 1);
      let x = t.enabled ? 5 : Math.round((w - total) / 2);
      for (const part of line) {
        drawOutlinedText(ctx, part, x, y, COLORS.hudLight, COLORS.hudDark);
        x += measureText(part) + gap;
      }
      y += lineHeight;
    }

    if (t.enabled) this.drawTouchControls(info);
  }

  private drawTouchControls(info: HudInfo): void {
    const ctx = this.ctx;
    const t = this.touch;
    const L = TOUCH_LAYOUT;
    // Fra CSS-piksler til lavoppløselige piksler.
    const s = (window.devicePixelRatio || 1) / this.renderer.scale;

    ctx.globalAlpha = 0.55;
    this.ring(t.baseX * s, t.baseY * s, L.joystickRadius * s, COLORS.hudLight);
    ctx.globalAlpha = 0.8;
    this.disc(t.knobX * s, t.knobY * s, L.joystickRadius * s * 0.42, COLORS.hudLight);
    this.ring(t.knobX * s, t.knobY * s, L.joystickRadius * s * 0.42, COLORS.hudDark);

    // Handlingsknappen har ingen funksjon i Fase 1, så den er dempet.
    ctx.globalAlpha = t.action ? 0.8 : 0.35;
    this.ring(t.actionX * s, t.actionY * s, L.actionRadius * s, COLORS.hudLight);
    if (t.action) this.disc(t.actionX * s, t.actionY * s, L.actionRadius * s - 2, COLORS.hudLight);

    ctx.globalAlpha = 0.7;
    this.ring(t.zoomX * s, t.zoomY * s, L.zoomRadius * s, COLORS.hudLight);
    ctx.globalAlpha = 1;
    const sign = info.zoomedOut ? '+' : '-';
    drawOutlinedText(
      ctx,
      sign,
      Math.round(t.zoomX * s - measureText(sign) / 2),
      Math.round(t.zoomY * s - FONT_HEIGHT / 2),
      COLORS.hudLight,
      COLORS.hudDark,
    );
  }

  /** Sirkelomriss tegnet piksel for piksel (midtpunktsalgoritmen), uten kantutjevning. */
  private ring(cx: number, cy: number, radius: number, color: string): void {
    const ctx = this.ctx;
    ctx.fillStyle = color;
    const x0 = Math.round(cx);
    const y0 = Math.round(cy);
    let x = Math.round(radius);
    let y = 0;
    let error = 1 - x;
    while (x >= y) {
      for (const [dx, dy] of [
        [x, y],
        [y, x],
        [-y, x],
        [-x, y],
        [-x, -y],
        [-y, -x],
        [y, -x],
        [x, -y],
      ]) {
        ctx.fillRect(x0 + dx, y0 + dy, 1, 1);
      }
      y++;
      if (error < 0) {
        error += 2 * y + 1;
      } else {
        x--;
        error += 2 * (y - x) + 1;
      }
    }
  }

  private disc(cx: number, cy: number, radius: number, color: string): void {
    const ctx = this.ctx;
    ctx.fillStyle = color;
    const x0 = Math.round(cx);
    const y0 = Math.round(cy);
    const r = Math.round(radius);
    for (let dy = -r; dy <= r; dy++) {
      const half = Math.floor(Math.sqrt(r * r - dy * dy));
      ctx.fillRect(x0 - half, y0 + dy, half * 2 + 1, 1);
    }
  }
}
