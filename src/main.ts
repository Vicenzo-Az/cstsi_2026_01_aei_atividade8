import { SkyDashGame, type HudSnapshot } from "./game";
import "./style.css";

const app = document.querySelector<HTMLDivElement>("#app");

if (!app) {
  throw new Error("Application root not found");
}

app.innerHTML = `
  <main class="shell">
    <section class="game-stage" aria-label="Advergame 3D">
      <div class="hud" aria-live="polite">
        <div class="hud__chip">
          <span class="hud__label">Pontos</span>
          <strong id="score-value" class="hud__value">0</strong>
        </div>
        <div class="hud__chip hud__chip--warning">
          <span class="hud__label">Vidas</span>
          <strong id="lives-value" class="hud__value">5</strong>
        </div>
      </div>

      <div id="game-root" class="game-root"></div>
      <div class="game-root__vignette" aria-hidden="true"></div>

      <div id="overlay" class="overlay overlay--visible" role="dialog" aria-modal="true">
        <p class="overlay__eyebrow">SkyDash Advergame</p>
        <h1 id="overlay-title" class="overlay__title">Navegue até o centro</h1>
        <p id="overlay-message" class="overlay__message">
          Desvie das nuvens com teclado e mouse. Cada nuvem evitada vale 1 ponto.
          Cada impacto tira 1 vida.
        </p>
        <div class="overlay__controls">
          <span>WASD ou setas para desviar</span>
          <span>Mouse move a nave</span>
          <span>Câmera fixa atrás da nave</span>
        </div>
        <button id="start-button" class="overlay__button" type="button">Começar</button>
      </div>
    </section>
  </main>
`;

const scoreValue = document.querySelector<HTMLElement>("#score-value");
const livesValue = document.querySelector<HTMLElement>("#lives-value");
const overlay = document.querySelector<HTMLElement>("#overlay");
const overlayTitle = document.querySelector<HTMLElement>("#overlay-title");
const overlayMessage = document.querySelector<HTMLElement>("#overlay-message");
const startButton = document.querySelector<HTMLButtonElement>("#start-button");
const gameRoot = document.querySelector<HTMLElement>("#game-root");

if (
  !scoreValue ||
  !livesValue ||
  !overlay ||
  !overlayTitle ||
  !overlayMessage ||
  !startButton ||
  !gameRoot
) {
  throw new Error("Game UI failed to initialize");
}

const game = new SkyDashGame({
  mount: gameRoot,
  onStatusChange: (snapshot: HudSnapshot) => {
    scoreValue.textContent = String(snapshot.score);
    livesValue.textContent = String(snapshot.lives);
    overlayTitle.textContent = snapshot.title;
    overlayMessage.textContent = snapshot.message;
    startButton.textContent = snapshot.buttonLabel;

    overlay.classList.toggle("overlay--visible", snapshot.state !== "playing");
    overlay.classList.toggle("overlay--danger", snapshot.state === "gameover");
  },
});

startButton.addEventListener("click", () => {
  game.start();
});

window.addEventListener("keydown", (event) => {
  if (event.key === " " || event.key === "Enter") {
    const isOverlayVisible = overlay.classList.contains("overlay--visible");
    if (isOverlayVisible) {
      event.preventDefault();
      game.start();
    }
  }
});
