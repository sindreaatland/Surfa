/** Tastatur: piltaster/WASD for bevegelse, mellomrom for handling, Z for zoom. */
export class KeyboardSource {
  private readonly down = new Set<string>();

  constructor() {
    window.addEventListener('keydown', (e) => {
      if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
      this.down.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.down.delete(e.code));
    window.addEventListener('blur', () => this.down.clear());
  }

  private any(...codes: string[]): boolean {
    return codes.some((c) => this.down.has(c));
  }

  /** x: −1 venstre … +1 høyre. */
  get x(): number {
    return (this.any('ArrowRight', 'KeyD') ? 1 : 0) - (this.any('ArrowLeft', 'KeyA') ? 1 : 0);
  }

  /** y: +1 fram … −1 tilbake. */
  get y(): number {
    return (this.any('ArrowUp', 'KeyW') ? 1 : 0) - (this.any('ArrowDown', 'KeyS') ? 1 : 0);
  }

  get action(): boolean {
    return this.any('Space');
  }

  get zoom(): boolean {
    return this.any('KeyZ');
  }
}
