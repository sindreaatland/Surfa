import { Input } from './input/Input';
import { Surfer } from './player/Surfer';
import type { SurferStateId } from './player/states/SurferState';
import { CameraRig } from './render/CameraRig';
import { PixelRenderer } from './render/PixelRenderer';
import { sharedUniforms } from './render/shading';
import { Hud } from './ui/Hud';
import { HOME_BEACH } from './world/bathymetry/spots';
import { World } from './world/World';

const STATE_LABELS: Record<SurferStateId, string> = {
  walking: 'GÅR',
  sitting: 'SITTER',
  paddling: 'PADLER',
  duckDiving: 'DUKKER',
  wipeout: 'WIPEOUT',
  popUp: 'REISER SEG',
  riding: 'SURFER',
};

const HELP: Record<SurferStateId, { keys: string[]; touch: string[] }> = {
  walking: { keys: ['←→: SNU  ↑: GÅ', 'Z: ZOOM'], touch: ['SPAK: ←→ SNU, ↑ GÅ'] },
  sitting: { keys: ['←→: SNU  ↑: PADLE', 'Z: ZOOM'], touch: ['SPAK: ←→ SNU, ↑ PADLE'] },
  paddling: { keys: ['←→: SNU  ↑: PADLE', 'MELLOMROM: DUKK  Z: ZOOM'], touch: ['SPAK: ←→ SNU, ↑ PADLE', 'KNAPP: DUKK'] },
  duckDiving: { keys: ['DUKKER UNDER BØLGEN'], touch: ['DUKKER UNDER BØLGEN'] },
  wipeout: { keys: ['VENT TIL DU KOMMER OPP'], touch: ['VENT TIL DU KOMMER OPP'] },
  popUp: { keys: ['OPP PÅ BRETTET!'], touch: ['OPP PÅ BRETTET!'] },
  riding: { keys: ['←→: SVING  ↓: BREMS', 'Z: ZOOM'], touch: ['SPAK: ←→ SVING, ↓ BREMS'] },
};

/** Spilløkka: leser input, flytter verden og surferen, og tegner. */
export class Game {
  readonly renderer: PixelRenderer;
  readonly world: World;
  readonly surfer: Surfer;
  readonly input: Input;
  readonly rig = new CameraRig();
  readonly hud: Hud;

  private lastTime = 0;
  private zoomedOut = false;
  private readonly showFps = new URLSearchParams(location.search).has('fps');
  private fps = 0;
  private frameCount = 0;
  private fpsTimer = 0;

  constructor(container: HTMLElement) {
    this.renderer = new PixelRenderer(container);
    this.world = new World(HOME_BEACH);
    this.surfer = new Surfer(this.world);
    this.world.scene.add(this.surfer.model.root);
    this.input = new Input(container);
    this.hud = new Hud(container, this.renderer, this.input.touch);

    this.renderer.onResize = () => {
      this.renderer.applyProjection(this.rig.camera);
      this.hud.resize();
    };
    this.renderer.applyProjection(this.rig.camera);
    this.rig.snapTo(this.surfer.position);
  }

  start(): void {
    requestAnimationFrame((now) => {
      this.lastTime = now;
      this.frame(now);
    });
  }

  private frame = (now: number): void => {
    requestAnimationFrame(this.frame);
    // Lange pauser (fane i bakgrunnen) skal ikke gi et kjempesteg i fysikken.
    const dt = Math.min(0.05, Math.max(0, (now - this.lastTime) / 1000));
    this.lastTime = now;
    this.step(dt);
  };

  /** Ett bilde: oppdater og tegn. */
  step(dt: number): void {
    const input = this.input;
    input.update();
    if (input.state.zoomPressed) {
      this.rig.toggleZoom();
      this.zoomedOut = !this.zoomedOut;
    }

    this.world.update(dt);
    this.surfer.update(dt, input.state);

    const root = this.surfer.model.root;
    this.rig.update(dt, root.position, this.renderer.focalPixels);
    this.world.updateVisuals(root.position);

    // Skyggen under surferen: liten under føttene, større under brettet.
    const prone = this.surfer.anim.prone;
    sharedUniforms.uShadowPos.value.set(root.position.x, root.position.y + (prone ? 0.08 : 0.3), root.position.z);
    sharedUniforms.uShadowRadius.value += ((prone ? 0.85 : 0.5) - sharedUniforms.uShadowRadius.value) * 0.1;

    this.renderer.render(this.world.scene, this.rig.camera, this.rig.shiftX, this.rig.shiftY);

    if (this.showFps) {
      this.frameCount++;
      this.fpsTimer += dt;
      if (this.fpsTimer >= 0.5) {
        this.fps = Math.round(this.frameCount / this.fpsTimer);
        this.frameCount = 0;
        this.fpsTimer = 0;
      }
    }
    const id = this.surfer.stateId;
    const caught = this.surfer.canPopUp;
    const popUpHelp = input.touch.enabled ? ['KNAPP: REIS DEG!'] : ['MELLOMROM: REIS DEG!'];
    this.hud.update({
      stateLabel: caught ? 'PÅ BØLGEN' : STATE_LABELS[id],
      help: caught ? popUpHelp : input.touch.enabled ? HELP[id].touch : HELP[id].keys,
      zoomedOut: this.zoomedOut,
      fps: this.showFps ? this.fps : null,
    });
  }
}
