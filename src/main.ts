import { CONFIG } from './config';
import { Game } from './Game';

// Ferdighetsnivået kan settes i adressen: ?skill=0 (nybegynner) … ?skill=1 (proff).
const skill = Number.parseFloat(new URLSearchParams(location.search).get('skill') ?? '');
if (Number.isFinite(skill)) CONFIG.surfer.skill = Math.min(1, Math.max(0, skill));

const game = new Game(document.getElementById('game')!);
game.start();

// Nyttig i konsollen under utvikling.
if (import.meta.env.DEV) (window as unknown as { surfa: Game }).surfa = game;
