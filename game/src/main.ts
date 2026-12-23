import './ui/styles.css';
import { GameEngine } from './engine/GameEngine';

function bootstrap(): void {
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
  const uiLayer = document.getElementById('ui-layer') as HTMLElement | null;

  if (!canvas || !uiLayer) {
    throw new Error('Skyforge3D failed to initialize: missing canvas or UI layer.');
  }

  const engine = new GameEngine(canvas, uiLayer);
  (window as unknown as { __SKYFORGE_ENGINE__?: GameEngine }).__SKYFORGE_ENGINE__ = engine;
}

bootstrap();
