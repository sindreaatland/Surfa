import { Game } from './Game';

const game = new Game(document.getElementById('game')!);
game.start();

// Nyttig i konsollen under utvikling.
if (import.meta.env.DEV) (window as unknown as { surfa: Game }).surfa = game;
