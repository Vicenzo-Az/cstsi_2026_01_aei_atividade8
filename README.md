# SkyDash Advergame

Jogo 3D desenvolvido em **Vite + TypeScript + Three.js** para a atividade de animação de elementos de interface. O projeto apresenta uma nave que deve atravessar o cenário espacial desviando de nuvens e asteroides, com interface em tela cheia, HUD de pontos e vidas, e uma tela inicial/fim de jogo sobreposta.

## Funcionalidades

- Cenário 3D com skybox gerado em canvas, iluminação e fundo estilizado.
- Nave controlada por teclado e mouse.
- HUD com pontuação e vidas em tempo real.
- Sistema de colisão, perda de vida e game over.
- Dificuldade progressiva, com asteroides após atingir certa pontuação.

## Controles

- `W`, `A`, `S`, `D` ou setas: movimentar a nave.
- Mouse: ajustar a direção da nave.
- `Espaço` ou `Enter`: iniciar o jogo quando a tela inicial ou de fim estiver visível.
- Clique no botão **Começar**: iniciar a partida.

## Estrutura do projeto

- `src/main.ts`: monta a interface da página e conecta o HUD ao jogo.
- `src/game.ts`: lógica principal do jogo, cena 3D, câmera, colisões e estados.
- `src/style.css`: aparência da interface, HUD e overlays.
- `src/counter.ts`: arquivo de exemplo do template padrão do Vite.

## Scripts

Instale as dependências com:

```bash
npm install
```

Para rodar em desenvolvimento:

```bash
npm run dev
```

Para gerar a versão de produção:

```bash
npm run build
```

Para pré-visualizar o build:

```bash
npm run preview
```

## Tecnologias

- [Vite](https://vite.dev/)
- [TypeScript](https://www.typescriptlang.org/)
- [Three.js](https://threejs.org/)

## Observações

O projeto foi pensado para rodar diretamente no navegador, com foco em uma apresentação visual mais marcante e uma jogabilidade simples de entender. Se quiser adaptar o README para um formato mais acadêmico ou mais curto, eu posso ajustar.
