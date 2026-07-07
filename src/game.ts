import * as THREE from "three";

// Estados possíveis da tela principal do jogo.
export type GameState = "title" | "playing" | "gameover";

// Snapshot enviado para o HUD da interface.
export interface HudSnapshot {
  state: GameState;
  score: number;
  lives: number;
  title: string;
  message: string;
  buttonLabel: string;
}

interface GameOptions {
  mount: HTMLElement;
  onStatusChange: (snapshot: HudSnapshot) => void;
}

// Cada obstáculo da cena é controlado como um grupo 3D com dados extras de gameplay.
interface CloudEntity {
  group: THREE.Group;
  radius: number;
  speed: number;
  passed: boolean;
  wobbleSeed: number;
  kind: "cloud" | "asteroid";
}

// Limites e constantes de ritmo do jogo.
const SHIP_BOUNDS = new THREE.Vector3(1.6, 6.8, 6.8);
const SHIP_RADIUS = 0.85;
const CAMERA_OFFSET = new THREE.Vector3(-15, 6.4, 0);
const CAMERA_LOOKAHEAD = new THREE.Vector3(18, 0.6, 0);
const FORWARD_SPEED = 7.4;
const ASTEROID_SCORE_THRESHOLD = 50;
const HAZARD_CAP = 16;

// Classe principal que cria a cena, recebe input e executa a jogabilidade.
export class SkyDashGame {
  private readonly mount: HTMLElement;
  private readonly onStatusChange: (snapshot: HudSnapshot) => void;

  // Núcleo da renderização Three.js.
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly clock: THREE.Clock;

  // Objetos principais da cena.
  private readonly ship: THREE.Group;
  private readonly clouds: CloudEntity[] = [];
  private readonly starField: THREE.Points;
  private readonly backdrop: THREE.Group;
  private readonly starsRotation = new THREE.Vector3(0.0004, 0.0006, 0.0002);

  // Estado de entrada do jogador.
  private readonly keys = new Set<string>();
  private readonly pointer = new THREE.Vector2();
  private readonly pointerTarget = new THREE.Vector2();

  // Estado dinâmico da partida.
  private state: GameState = "title";
  private score = 0;
  private lives = 5;
  private elapsed = 0;
  private spawnTimer = 0;
  private hitFlash = 0;
  private cameraShake = 0;
  private backdropDrift = 0;

  constructor(options: GameOptions) {
    this.mount = options.mount;
    this.onStatusChange = options.onStatusChange;

    // Cena base com névoa para dar profundidade ao cenário.
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x05070f, 0.014);

    // Câmera em terceira pessoa, acompanhando a nave.
    this.camera = new THREE.PerspectiveCamera(55, 1, 0.1, 500);
    this.camera.position.set(-9.5, 3.8, 0);

    // Renderer configurado para qualidade e cores corretas.
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: "high-performance",
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(
      this.mount.clientWidth || window.innerWidth,
      this.mount.clientHeight || window.innerHeight,
    );
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setClearColor(0x07111d, 1);
    this.renderer.domElement.className = "game-canvas";
    this.mount.appendChild(this.renderer.domElement);

    // Camadas visuais do cenário.
    this.scene.add(this.createSkybox());
    this.scene.add(this.createLightingRig());
    this.backdrop = this.createSynthwaveBackdrop();
    this.scene.add(this.backdrop);
    this.starField = this.createParticleField();
    this.scene.add(this.starField);

    // Objeto controlado pelo jogador.
    this.ship = this.createShip();
    this.scene.add(this.ship);

    // Obstáculos e eventos do navegador.
    this.createClouds(HAZARD_CAP);
    this.bindEvents();
    this.emitStatus();

    // O relógio mede o delta entre frames para animações suaves.
    this.clock = new THREE.Clock();

    // Bind explícito para manter o contexto da classe no loop.
    this.loop = this.loop.bind(this);
    window.requestAnimationFrame(this.loop);
  }

  // Inicia uma nova partida.
  start(): void {
    this.resetGame();
    this.state = "playing";
    this.emitStatus();
  }

  // Restaura a partida para o estado inicial.
  private resetGame(): void {
    this.score = 0;
    this.lives = 5;
    this.elapsed = 0;
    this.spawnTimer = 0;
    this.hitFlash = 0;
    this.cameraShake = 0;
    this.backdropDrift = 0;
    this.syncHazardModes();
    this.pointer.set(0, 0);
    this.pointerTarget.set(0, 0);

    this.ship.position.set(-16, 0, 0);
    this.ship.rotation.set(0, 0, 0);

    for (const cloud of this.clouds) {
      this.resetCloud(cloud, true);
    }
  }

  // Registra os eventos de janela e do canvas do jogo.
  private bindEvents(): void {
    window.addEventListener("resize", this.handleResize);
    window.addEventListener("keydown", this.handleKeyDown);
    window.addEventListener("keyup", this.handleKeyUp);
    this.renderer.domElement.addEventListener(
      "pointermove",
      this.handlePointerMove,
    );
    this.renderer.domElement.addEventListener(
      "pointerleave",
      this.handlePointerLeave,
    );
    this.renderer.domElement.addEventListener(
      "pointerdown",
      this.handlePointerDown,
    );
  }

  // Ajusta câmera e canvas quando o tamanho da tela muda.
  private handleResize = (): void => {
    const width = this.mount.clientWidth || window.innerWidth;
    const height = this.mount.clientHeight || window.innerHeight;

    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  };

  // Lê teclas pressionadas e permite iniciar o jogo pelo teclado.
  private handleKeyDown = (event: KeyboardEvent): void => {
    this.keys.add(event.key.toLowerCase());

    if (
      (event.key === " " || event.key === "Enter") &&
      this.state !== "playing"
    ) {
      event.preventDefault();
      this.start();
    }
  };

  // Remove teclas do conjunto de input quando são soltas.
  private handleKeyUp = (event: KeyboardEvent): void => {
    this.keys.delete(event.key.toLowerCase());
  };

  // Converte a posição do mouse para coordenadas normalizadas da cena.
  private handlePointerMove = (event: PointerEvent): void => {
    const bounds = this.renderer.domElement.getBoundingClientRect();
    const x = ((event.clientX - bounds.left) / bounds.width) * 2 - 1;
    const y = -(((event.clientY - bounds.top) / bounds.height) * 2 - 1);
    this.pointer.set(
      THREE.MathUtils.clamp(x, -1, 1),
      THREE.MathUtils.clamp(y, -1, 1),
    );
  };

  // Quando o mouse sai da área do jogo, a nave volta ao centro.
  private handlePointerLeave = (): void => {
    this.pointer.set(0, 0);
  };

  // Clique no canvas também pode iniciar a partida.
  private handlePointerDown = (): void => {
    if (this.state !== "playing") {
      this.start();
    }
  };

  // Loop principal: atualiza lógica, renderiza e agenda o próximo frame.
  private loop(): void {
    const delta = Math.min(this.clock.getDelta(), 0.033);
    this.elapsed += delta;

    // O cenário sempre continua animado, mesmo parado na tela inicial.
    this.animateBackground(delta);

    if (this.state === "playing") {
      // Enquanto joga, a nave anda para frente e os sistemas ativos são atualizados.
      this.ship.position.x += this.getForwardSpeed() * delta;
      this.ship.position.x = Math.min(this.ship.position.x, 24);
      this.updateShip(delta);
      this.updateClouds(delta);
      this.updateEffects(delta);
    } else {
      // Fora do estado de jogo, a cena fica em modo idle.
      this.updateIdleScene(delta);
    }

    // Câmera, backdrop e renderização final.
    this.updateCamera(delta);
    this.updateBackdrop();
    this.renderer.render(this.scene, this.camera);
    window.requestAnimationFrame(this.loop);
  }

  // Pequena animação de espera quando o jogo não está rodando.
  private updateIdleScene(delta: number): void {
    this.ship.rotation.z = THREE.MathUtils.lerp(
      this.ship.rotation.z,
      Math.sin(this.elapsed * 1.4) * 0.06,
      0.05,
    );
    this.ship.position.y = THREE.MathUtils.lerp(
      this.ship.position.y,
      Math.sin(this.elapsed * 1.1) * 0.18,
      0.05,
    );

    for (const cloud of this.clouds) {
      cloud.group.position.x -= cloud.speed * 0.08 * delta;
      cloud.group.rotation.y += delta * 0.05;
      if (cloud.group.position.x < -24) {
        this.resetCloud(cloud);
      }
    }
  }

  // Atualiza posição, rotação e efeito do motor da nave com base no input.
  private updateShip(delta: number): void {
    const horizontalKey =
      Number(this.keys.has("arrowright") || this.keys.has("d")) -
      Number(this.keys.has("arrowleft") || this.keys.has("a"));
    const verticalKey =
      Number(this.keys.has("arrowup") || this.keys.has("w")) -
      Number(this.keys.has("arrowdown") || this.keys.has("s"));

    const mouseX = this.pointer.x * 1.35;
    const mouseY = this.pointer.y * 1.25;

    this.pointerTarget.x = THREE.MathUtils.clamp(
      mouseX + horizontalKey * 0.85,
      -1,
      1,
    );
    this.pointerTarget.y = THREE.MathUtils.clamp(
      mouseY + verticalKey * 0.95,
      -1,
      1,
    );

    const targetY = this.pointerTarget.y * SHIP_BOUNDS.y;
    const targetZ = THREE.MathUtils.clamp(
      this.pointerTarget.x * SHIP_BOUNDS.z,
      -5.4,
      5.4,
    );
    const targetX = 0;

    const followFactor = 1 - Math.exp(-delta * 4.5);

    this.ship.position.x = THREE.MathUtils.lerp(
      this.ship.position.x,
      targetX,
      followFactor * 0.9,
    );
    this.ship.position.y = THREE.MathUtils.lerp(
      this.ship.position.y,
      targetY,
      followFactor,
    );
    this.ship.position.z = THREE.MathUtils.lerp(
      this.ship.position.z,
      targetZ,
      followFactor,
    );

    const roll = -this.pointerTarget.x * 0.4;
    const pitch = this.pointerTarget.y * 0.18;

    this.ship.rotation.z = THREE.MathUtils.lerp(
      this.ship.rotation.z,
      roll,
      followFactor,
    );
    this.ship.rotation.x = THREE.MathUtils.lerp(
      this.ship.rotation.x,
      pitch,
      followFactor,
    );
    this.ship.rotation.y = THREE.MathUtils.lerp(
      this.ship.rotation.y,
      this.pointerTarget.x * 0.16,
      followFactor,
    );

    const engine = this.ship.getObjectByName("engine");
    if (engine) {
      engine.scale.setScalar(
        0.9 + Math.sin(this.elapsed * 14) * 0.07 + this.pointerTarget.x * 0.03,
      );
    }
  }

  // Move obstáculos, gera novos, conta pontos e trata colisões.
  private updateClouds(delta: number): void {
    const useAsteroids = this.score >= ASTEROID_SCORE_THRESHOLD;
    const forwardSpeed = this.getForwardSpeed();
    this.spawnTimer += delta;

    if (this.spawnTimer > this.getSpawnInterval()) {
      const cloud = this.clouds.find(
        (candidate) => candidate.group.position.x < this.ship.position.x - 22,
      );
      if (cloud) {
        this.resetCloud(cloud);
      }
      this.spawnTimer = 0;
    }

    for (const cloud of this.clouds) {
      cloud.group.position.x -= (cloud.speed + forwardSpeed * 0.42) * delta;
      cloud.group.position.y +=
        Math.sin(this.elapsed * 1.2 + cloud.wobbleSeed) * delta * 0.08;
      cloud.group.rotation.y +=
        delta * (cloud.kind === "asteroid" ? 0.22 : 0.08);
      cloud.group.rotation.z =
        Math.sin(this.elapsed * 0.7 + cloud.wobbleSeed) *
        (cloud.kind === "asteroid" ? 0.16 : 0.05);

      if (cloud.kind === "asteroid" && useAsteroids) {
        cloud.group.rotation.x += delta * 0.18;
      }

      if (
        !cloud.passed &&
        cloud.group.position.x < this.ship.position.x - 1.1
      ) {
        cloud.passed = true;
        this.score += 1;
        this.emitStatus();
        if (this.score === ASTEROID_SCORE_THRESHOLD) {
          this.syncHazardModes();
        }
      }

      const distance = cloud.group.position.distanceTo(this.ship.position);
      if (distance < SHIP_RADIUS + cloud.radius && this.hitFlash <= 0) {
        this.lives -= 1;
        this.hitFlash = 0.45;
        this.cameraShake = 0.45;
        this.emitStatus();
        this.resetCloud(cloud);

        if (this.lives <= 0) {
          this.state = "gameover";
          this.emitStatus();
          return;
        }
      }

      if (cloud.group.position.x < this.ship.position.x - 42) {
        this.resetCloud(cloud);
      }
    }
  }

  // Aplica efeitos temporários de dano e tremor de câmera.
  private updateEffects(delta: number): void {
    if (this.hitFlash > 0) {
      this.hitFlash = Math.max(0, this.hitFlash - delta);
      this.ship.children.forEach((child: THREE.Object3D) => {
        if (child instanceof THREE.Mesh) {
          const material = child.material as
            | THREE.MeshStandardMaterial
            | THREE.MeshBasicMaterial;
          if ("emissiveIntensity" in material) {
            material.emissiveIntensity = 0.4 + this.hitFlash * 2.4;
          }
        }
      });
    }

    if (this.cameraShake > 0) {
      this.cameraShake = Math.max(0, this.cameraShake - delta);
    }
  }

  // Mantém a câmera atrás da nave com pequeno shake quando há impacto.
  private updateCamera(delta: number): void {
    const target = this.ship.position.clone().add(CAMERA_OFFSET);

    if (this.cameraShake > 0) {
      const shake = this.cameraShake * 0.08;
      target.x += Math.sin(this.elapsed * 55) * shake;
      target.y += Math.cos(this.elapsed * 48) * shake;
    }

    this.camera.position.lerp(target, 1 - Math.exp(-delta * 4.8));
    const lookTarget = this.ship.position.clone().add(CAMERA_LOOKAHEAD);
    this.camera.lookAt(lookTarget);
  }

  // Anima lentamente o campo de estrelas ao fundo.
  private animateBackground(delta: number): void {
    this.starField.rotation.x += this.starsRotation.x * delta * 60;
    this.starField.rotation.y += this.starsRotation.y * delta * 60;
    this.starField.rotation.z += this.starsRotation.z * delta * 60;
  }

  // Cria o cubo do céu que envolve toda a cena.
  private createSkybox(): THREE.Mesh {
    const geometry = new THREE.BoxGeometry(220, 220, 220);
    const materials = [
      this.createGalaxyMaterial("front"),
      this.createGalaxyMaterial("back"),
      this.createGalaxyMaterial("top"),
      this.createGalaxyMaterial("bottom"),
      this.createGalaxyMaterial("left"),
      this.createGalaxyMaterial("right"),
    ];

    const skybox = new THREE.Mesh(geometry, materials);
    skybox.frustumCulled = false;
    return skybox;
  }

  // Desenha uma face do skybox usando canvas gerado em runtime.
  private createGalaxyMaterial(face: string): THREE.MeshBasicMaterial {
    const canvas = document.createElement("canvas");
    canvas.width = 512;
    canvas.height = 512;

    const context = canvas.getContext("2d");
    if (!context) {
      throw new Error("Unable to create skybox canvas");
    }

    const gradient = context.createRadialGradient(256, 220, 12, 256, 220, 342);
    gradient.addColorStop(0, face === "top" ? "#210028" : "#060814");
    gradient.addColorStop(0.34, face === "bottom" ? "#0a0910" : "#180d2e");
    gradient.addColorStop(1, "#010207");
    context.fillStyle = gradient;
    context.fillRect(0, 0, canvas.width, canvas.height);

    context.globalAlpha = 0.22;
    context.fillStyle = "#ffffff";
    for (let index = 0; index < 180; index += 1) {
      const radius = 0.7 + Math.random() * 1.6;
      context.beginPath();
      context.arc(
        Math.random() * canvas.width,
        Math.random() * canvas.height,
        radius,
        0,
        Math.PI * 2,
      );
      context.fill();
    }

    context.globalAlpha = 0.45;
    for (let index = 0; index < 9; index += 1) {
      const x = 60 + Math.random() * 390;
      const y = 60 + Math.random() * 360;
      const width = 70 + Math.random() * 90;
      const height = 20 + Math.random() * 22;
      const gradient2 = context.createLinearGradient(
        x - width,
        y - height,
        x + width,
        y + height,
      );
      gradient2.addColorStop(0, "#ff65d7");
      gradient2.addColorStop(0.5, "#7a49ff");
      gradient2.addColorStop(1, "#44f5ff");
      context.fillStyle = gradient2;
      context.beginPath();
      context.ellipse(
        x,
        y,
        width,
        height,
        Math.random() * 0.35,
        0,
        Math.PI * 2,
      );
      context.fill();
    }

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshBasicMaterial({ map: texture, side: THREE.BackSide });
  }

  // Cria a iluminação principal da cena para dar volume aos objetos.
  private createLightingRig(): THREE.Group {
    const rig = new THREE.Group();
    rig.add(new THREE.AmbientLight(0x8ecbff, 1.6));

    const keyLight = new THREE.DirectionalLight(0xffffff, 2.5);
    keyLight.position.set(-7, 8, 6);
    rig.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x6af0d0, 1.25);
    rimLight.position.set(8, -2, -4);
    rig.add(rimLight);

    const fillLight = new THREE.PointLight(0xffc16a, 1.2, 40);
    fillLight.position.set(4, 2, 8);
    rig.add(fillLight);

    return rig;
  }

  // Cria o painel de fundo estilizado que fica atrás da ação principal.
  private createSynthwaveBackdrop(): THREE.Group {
    const group = new THREE.Group();
    const backdrop = new THREE.Mesh(
      new THREE.PlaneGeometry(120, 70, 1, 1),
      this.createSynthwaveBackdropMaterial(),
    );
    backdrop.position.set(0, 0, -180);
    group.add(backdrop);

    return group;
  }

  // Move o backdrop para acompanhar a nave e manter a sensação de profundidade.
  private updateBackdrop(): void {
    this.backdropDrift += 0.15;
    this.backdrop.position.set(this.ship.position.x + 160, 0, 0);
    this.backdrop.position.y = Math.sin(this.elapsed * 0.2) * 1.2;
    this.backdrop.position.z = Math.sin(this.backdropDrift * 0.02) * 6;
    this.backdrop.lookAt(this.camera.position);
  }

  // Gera a textura do backdrop com gradientes, nebulosas e estrelações.
  private createSynthwaveBackdropMaterial(): THREE.MeshBasicMaterial {
    const canvas = document.createElement("canvas");
    canvas.width = 1024;
    canvas.height = 512;

    const context = canvas.getContext("2d");
    if (!context) {
      throw new Error("Unable to create synthwave backdrop canvas");
    }

    const sky = context.createLinearGradient(0, 0, 0, canvas.height);
    sky.addColorStop(0, "#030412");
    sky.addColorStop(0.4, "#09081e");
    sky.addColorStop(1, "#180018");
    context.fillStyle = sky;
    context.fillRect(0, 0, canvas.width, canvas.height);

    const nebulaLeft = context.createRadialGradient(
      180,
      120,
      20,
      180,
      120,
      250,
    );
    nebulaLeft.addColorStop(0, "rgba(255, 88, 200, 0.55)");
    nebulaLeft.addColorStop(0.5, "rgba(120, 58, 255, 0.16)");
    nebulaLeft.addColorStop(1, "rgba(120, 58, 255, 0)");
    context.fillStyle = nebulaLeft;
    context.fillRect(0, 0, canvas.width, canvas.height);

    const nebulaRight = context.createRadialGradient(
      820,
      140,
      20,
      820,
      140,
      280,
    );
    nebulaRight.addColorStop(0, "rgba(72, 235, 255, 0.35)");
    nebulaRight.addColorStop(0.55, "rgba(72, 235, 255, 0.12)");
    nebulaRight.addColorStop(1, "rgba(72, 235, 255, 0)");
    context.fillStyle = nebulaRight;
    context.fillRect(0, 0, canvas.width, canvas.height);

    context.globalAlpha = 0.3;
    context.fillStyle = "#ffffff";
    for (let index = 0; index < 240; index += 1) {
      const size = 0.8 + Math.random() * 1.8;
      context.beginPath();
      context.arc(
        Math.random() * canvas.width,
        Math.random() * canvas.height * 0.72,
        size,
        0,
        Math.PI * 2,
      );
      context.fill();
    }

    const sunGlow = context.createRadialGradient(512, 334, 14, 512, 334, 150);
    sunGlow.addColorStop(0, "#fff3a0");
    sunGlow.addColorStop(0.28, "#ffcf4b");
    sunGlow.addColorStop(0.52, "#ff6bd8");
    sunGlow.addColorStop(1, "rgba(255, 107, 216, 0)");
    context.fillStyle = sunGlow;
    context.beginPath();
    context.arc(512, 334, 118, 0, Math.PI * 2);
    context.fill();

    context.save();
    context.beginPath();
    context.arc(512, 334, 103, 0, Math.PI * 2);
    context.clip();
    context.fillStyle = "#ffdf69";
    context.fillRect(408, 230, 208, 208);
    context.globalAlpha = 0.88;
    context.strokeStyle = "#ff7a58";
    context.lineWidth = 8;
    for (let index = 0; index < 13; index += 1) {
      const y = 226 + index * 15;
      context.beginPath();
      context.moveTo(400, y);
      context.lineTo(624, y);
      context.stroke();
    }
    context.restore();

    context.globalAlpha = 0.26;
    context.fillStyle = "#ff4fd1";
    context.beginPath();
    context.ellipse(512, 366, 240, 40, 0, 0, Math.PI * 2);
    context.fill();

    context.globalAlpha = 0.14;
    context.fillStyle = "#7ef2ff";
    context.beginPath();
    context.ellipse(512, 372, 300, 54, 0, 0, Math.PI * 2);
    context.fill();

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.needsUpdate = true;
    return new THREE.MeshBasicMaterial({
      map: texture,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 1,
    });
  }

  // Cria o campo de estrelas com partículas coloridas.
  private createParticleField(): THREE.Points {
    const count = 350;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);

    for (let index = 0; index < count; index += 1) {
      const offset = index * 3;
      positions[offset] = THREE.MathUtils.randFloatSpread(180);
      positions[offset + 1] = THREE.MathUtils.randFloatSpread(120);
      positions[offset + 2] = THREE.MathUtils.randFloatSpread(160);

      const tint = new THREE.Color().setHSL(
        0.55 + Math.random() * 0.08,
        0.65,
        0.74 + Math.random() * 0.18,
      );
      colors[offset] = tint.r;
      colors[offset + 1] = tint.g;
      colors[offset + 2] = tint.b;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));

    const material = new THREE.PointsMaterial({
      size: 0.18,
      sizeAttenuation: true,
      vertexColors: true,
      transparent: true,
      opacity: 0.86,
      depthWrite: false,
    });

    const points = new THREE.Points(geometry, material);
    points.position.set(0, 0, -8);
    return points;
  }

  // Monta a nave do jogador com corpo, cockpit, asas e motor.
  private createShip(): THREE.Group {
    const ship = new THREE.Group();
    ship.position.set(-11.5, 0, 0);

    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(0.42, 0.58, 2.6, 10),
      new THREE.MeshStandardMaterial({
        color: 0xf8fbff,
        metalness: 0.25,
        roughness: 0.25,
        emissive: 0x0f3558,
        emissiveIntensity: 0.45,
      }),
    );
    body.rotation.z = Math.PI / 2;
    ship.add(body);

    const cockpit = new THREE.Mesh(
      new THREE.SphereGeometry(0.46, 24, 24),
      new THREE.MeshStandardMaterial({
        color: 0x67f2ff,
        metalness: 0.05,
        roughness: 0.1,
        emissive: 0x1d85a7,
        emissiveIntensity: 1.25,
      }),
    );
    cockpit.position.set(1.05, 0, 0);
    cockpit.scale.set(1.1, 0.9, 0.9);
    ship.add(cockpit);

    const wingMaterial = new THREE.MeshStandardMaterial({
      color: 0x2d5c85,
      metalness: 0.15,
      roughness: 0.35,
      emissive: 0x10263a,
      emissiveIntensity: 0.45,
    });

    const wingGeometry = new THREE.BoxGeometry(0.18, 1.25, 0.65);
    const leftWing = new THREE.Mesh(wingGeometry, wingMaterial);
    leftWing.position.set(-0.25, 0.62, 0);
    leftWing.rotation.z = -0.45;
    ship.add(leftWing);

    const rightWing = new THREE.Mesh(wingGeometry, wingMaterial);
    rightWing.position.set(-0.25, -0.62, 0);
    rightWing.rotation.z = 0.45;
    ship.add(rightWing);

    const tailFin = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, 0.8, 0.5),
      wingMaterial.clone(),
    );
    tailFin.position.set(-1.12, 0, 0);
    tailFin.rotation.z = 0.08;
    ship.add(tailFin);

    const engineGlow = new THREE.Mesh(
      new THREE.SphereGeometry(0.24, 16, 16),
      new THREE.MeshBasicMaterial({ color: 0x7cf5ff }),
    );
    engineGlow.name = "engine";
    engineGlow.position.set(-1.5, 0, 0);
    ship.add(engineGlow);

    const engineFlame = new THREE.Mesh(
      new THREE.ConeGeometry(0.18, 0.8, 12),
      new THREE.MeshBasicMaterial({
        color: 0xffb85c,
        transparent: true,
        opacity: 0.72,
      }),
    );
    engineFlame.position.set(-1.78, 0, 0);
    engineFlame.rotation.z = -Math.PI / 2;
    ship.add(engineFlame);

    return ship;
  }

  // Cria o conjunto inicial de obstáculos da fase.
  private createClouds(amount: number): void {
    for (let index = 0; index < amount; index += 1) {
      const cloud = this.createCloudEntity();
      this.clouds.push(cloud);
      this.scene.add(cloud.group);
      this.resetCloud(cloud, true);
    }
  }

  // Cria uma instância base de obstáculo com geometria composta.
  private createCloudEntity(): CloudEntity {
    const group = new THREE.Group();
    const material = new THREE.MeshStandardMaterial({
      color: 0x5b4966,
      roughness: 0.8,
      metalness: 0.1,
      transparent: true,
      opacity: 0.98,
      emissive: 0x6c1736,
      emissiveIntensity: 0.5,
    });

    const core = new THREE.Mesh(
      new THREE.DodecahedronGeometry(1.2, 0),
      material,
    );
    const shardA = new THREE.Mesh(
      new THREE.BoxGeometry(0.7, 0.46, 0.52),
      material,
    );
    const shardB = new THREE.Mesh(
      new THREE.BoxGeometry(0.52, 0.92, 0.44),
      material,
    );
    const shardC = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.62, 0),
      material,
    );
    const shardD = new THREE.Mesh(
      new THREE.ConeGeometry(0.38, 1.1, 10),
      material,
    );

    core.scale.set(1.35, 0.95, 1.15);
    shardA.position.set(-1.0, 0.2, 0.2);
    shardA.rotation.set(0.2, 0.5, 0.6);
    shardB.position.set(0.75, -0.25, -0.3);
    shardB.rotation.set(0.3, 0.1, 1.3);
    shardC.position.set(0.1, 0.7, 0.55);
    shardC.rotation.set(0.4, 0.2, 0.7);
    shardD.position.set(0.35, -0.65, 0.05);
    shardD.rotation.set(0.1, 0.6, 2.1);

    group.add(core, shardA, shardB, shardC, shardD);
    group.scale.setScalar(1);

    return {
      group,
      radius: 1.65,
      speed: 2.3 + Math.random() * 2,
      passed: false,
      wobbleSeed: Math.random() * Math.PI * 2,
      kind: "cloud",
    };
  }

  // Reposiciona um obstáculo e alterna entre aparência de nuvem ou asteroide.
  private resetCloud(cloud: CloudEntity, initial = false): void {
    const distance = initial
      ? THREE.MathUtils.randFloat(20, 44)
      : THREE.MathUtils.randFloat(24, 50);
    const yRange = this.score >= ASTEROID_SCORE_THRESHOLD ? 4.6 : 6.2;
    const zRange = this.score >= ASTEROID_SCORE_THRESHOLD ? 3.5 : 4.6;
    cloud.group.position.set(
      this.ship.position.x + distance,
      THREE.MathUtils.randFloat(-yRange, yRange),
      THREE.MathUtils.randFloat(-zRange, zRange),
    );
    if (this.score >= ASTEROID_SCORE_THRESHOLD) {
      cloud.kind = "asteroid";
      cloud.group.scale.setScalar(2.2 + Math.random() * 1.7);
      cloud.speed = 5.1 + Math.random() * 3.6;
      cloud.radius = 3.8 + cloud.group.scale.x * 1.18;
      this.applyAsteroidLook(cloud);
    } else {
      cloud.kind = "cloud";
      cloud.group.scale.setScalar(0.7 + Math.random() * 0.7);
      cloud.speed = 2.0 + Math.random() * 1.4;
      cloud.radius = 1.5 + cloud.group.scale.x * 0.75;
      this.applyCloudLook(cloud);
    }
    cloud.passed = false;
    cloud.wobbleSeed = Math.random() * Math.PI * 2;
  }

  // Sincroniza todos os obstáculos com o nível atual de dificuldade.
  private syncHazardModes(): void {
    const useAsteroids = this.score >= ASTEROID_SCORE_THRESHOLD;
    for (const cloud of this.clouds) {
      cloud.kind = useAsteroids ? "asteroid" : "cloud";
      if (useAsteroids) {
        this.applyAsteroidLook(cloud);
      } else {
        this.applyCloudLook(cloud);
      }
    }
  }

  // Aplica o visual de nuvem aos meshes que compõem o obstáculo.
  private applyCloudLook(cloud: CloudEntity): void {
    for (const child of cloud.group.children) {
      if (child instanceof THREE.Mesh) {
        const mesh = child as THREE.Mesh;
        const material = mesh.material as THREE.MeshStandardMaterial;
        material.color.set(0x4c5265);
        material.emissive.set(0x66214a);
        material.emissiveIntensity = 0.55;
        material.roughness = 0.64;
        material.metalness = 0.12;
      }
    }
  }

  // Aplica o visual de asteroide aos meshes que compõem o obstáculo.
  private applyAsteroidLook(cloud: CloudEntity): void {
    for (const child of cloud.group.children) {
      if (child instanceof THREE.Mesh) {
        const mesh = child as THREE.Mesh;
        const material = mesh.material as THREE.MeshStandardMaterial;
        material.color.set(0x1b1520);
        material.emissive.set(0xff3cae);
        material.emissiveIntensity = 0.72;
        material.roughness = 0.96;
        material.metalness = 0.1;
      }
    }
  }

  // Calcula a velocidade de avanço da nave com aumento gradual baseado no score.
  private getForwardSpeed(): number {
    const scoreBoost = Math.min(this.score * 0.08, 2.8);
    return FORWARD_SPEED + scoreBoost;
  }

  // Calcula o intervalo entre spawns de obstáculos.
  private getSpawnInterval(): number {
    return Math.max(0.34, 0.95 - this.score * 0.01);
  }

  // Envia o estado atual do jogo para a interface.
  private emitStatus(): void {
    this.onStatusChange(this.createSnapshot());
  }

  // Monta a mensagem exibida no overlay de acordo com o estado atual.
  private createSnapshot(): HudSnapshot {
    if (this.state === "playing") {
      return {
        state: this.state,
        score: this.score,
        lives: this.lives,
        title: "Voo em andamento",
        message:
          "Desvie das nuvens e leve a nave até o centro da tela. O mouse ajusta a rota e o teclado dá precisão extra.",
        buttonLabel: "Continuar",
      };
    }

    if (this.state === "gameover") {
      return {
        state: this.state,
        score: this.score,
        lives: this.lives,
        title: "Fim de voo",
        message:
          "A nave perdeu todas as 5 vidas. Clique para recomeçar e tentar uma rota mais limpa.",
        buttonLabel: "Reiniciar",
      };
    }

    return {
      state: this.state,
      score: this.score,
      lives: this.lives,
      title: "Navegue até o centro",
      message:
        "Desvie das nuvens com teclado e mouse. Cada nuvem evitada vale 1 ponto. Cada impacto tira 1 vida.",
      buttonLabel: "Começar",
    };
  }
}
