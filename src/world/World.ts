import * as THREE from 'three';
import { sharedUniforms } from '../render/shading';
import { Bathymetry } from './bathymetry/Bathymetry';
import type { SpotDef } from './bathymetry/spots';
import { LipMesh } from './ocean/LipMesh';
import { OceanMesh } from './ocean/OceanMesh';
import { WaveModel } from './ocean/WaveModel';
import { Sky } from './Sky';
import { Terrain } from './Terrain';

/** Hele surfespotten: dybdekart, bølgemodell og det som tegnes (strand, hav, himmel). */
export class World {
  readonly scene = new THREE.Scene();
  readonly bathymetry: Bathymetry;
  readonly waves: WaveModel;

  private readonly ocean: OceanMesh;
  private readonly lip: LipMesh;

  constructor(spot: SpotDef) {
    this.bathymetry = new Bathymetry(spot);
    this.waves = new WaveModel(this.bathymetry);
    this.waves.prewarm();

    this.ocean = new OceanMesh(this.waves, this.bathymetry);
    this.lip = new LipMesh(this.waves);
    this.scene.add(new Sky().mesh, new Terrain(this.bathymetry).mesh, this.ocean.mesh, this.lip.mesh);
  }

  /** Vanndybden i (x, z) akkurat nå, med bølger. Negativ på tørt land. */
  waterDepth(x: number, z: number): number {
    return this.waves.height(x, z) - this.bathymetry.height(x, z);
  }

  /** Høyeste av vannflate og bakke i (x, z). */
  surfaceHeight(x: number, z: number): number {
    return Math.max(this.waves.height(x, z), this.bathymetry.height(x, z));
  }

  /** Flytter bølgene fram i tid. */
  update(dt: number): void {
    this.waves.update(dt);
    sharedUniforms.uTime.value = this.waves.time;
  }

  /** Oppdaterer det som tegnes, sentrert rundt focus (surferen). Kalles rett før rendering. */
  updateVisuals(focus: THREE.Vector3): void {
    this.ocean.update(focus.x, focus.z);
    this.lip.update(focus.x);
  }
}
