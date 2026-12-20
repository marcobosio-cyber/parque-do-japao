# Mini Parque do Japão

Diorama 3D interativo em WebGL do Parque do Japão, em Maringá (PR). A ortofoto oficial de 2021 da Prefeitura de Maringá, com 13 cm de resolução, é aplicada sobre o relevo real do parque, um MDT fundido em grade 160 × 160 feito com os pontos cotados da Prefeitura e o Copernicus WorldDEM-30.

**Curadoria de Marco Antonio Bosio**

## Ver online

- Versão de teste: https://parque-japao-teste.agenturl.dev/
- GitHub Pages: https://marcobosio-cyber.github.io/parque-do-japao/ (depois de ativar o Pages em *Settings → Pages*, com a branch `main` e a pasta raiz)

## O que tem

- 20 edificações reais, entre elas o ginásio, o restaurante à beira do lago e as portarias
- 3 lagos e 2 fontes animadas
- Carpas (koi) nadando
- Deck de madeira com mesas
- Torii (portal) e ginásio com estacionamento
- 1.423 árvores
- Botões **Dia / Entardecer** e **3D / Ortofoto** (a ortofoto sozinha sobre o relevo)
- 5 vistas rápidas: Geral, Lago e deck, Portal (torii), Ginásio e estacionamento, Vista de cima
- Bússola que volta ao Norte
- Zoom, mover e girar com mouse ou toque

## Tecnologia

- [Three.js](https://threejs.org/) r170 (WebGL), com OrbitControls, incluídos em `assets/vendor/`
- Página autocontida: nenhum CDN externo, nenhum servidor além de arquivos estáticos
- Todos os caminhos são relativos, então funciona em subpastas como `/parque-do-japao/` no GitHub Pages

## Estrutura

```
index.html                  Página e interface
app.js                      Cena 3D, controles e animação
assets/park_data.json       Relevo (MDT 160 × 160), edificações, água, árvores e estruturas
assets/ortofoto_2021.webp   Ortofoto 2021 (13 cm), 2048 px
assets/ortofoto_bump.webp   Mapa de relevo visual da ortofoto
assets/textures/            Texturas das edificações e estruturas
assets/vendor/              Three.js r170 e OrbitControls
```

## Rodar localmente

```bash
git clone https://github.com/marcobosio-cyber/parque-do-japao.git
cd parque-do-japao
python3 -m http.server 8000
# abrir http://localhost:8000
```

A página usa módulos JavaScript, por isso precisa ser servida por HTTP; abrir o `index.html` direto do disco não funciona.

## Créditos e dados abertos

- Ortofoto 2021 (13 cm) e pontos cotados do MDT: Prefeitura de Maringá
- Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the European Union and ESA
- Texturas: [ambientCG](https://ambientcg.com/) (Lennart Demes), licença CC0
- Three.js: licença MIT, Copyright 2010-2024 Three.js Authors

## Licença

Código sob licença [MIT](LICENSE), Copyright (c) 2026 Marco Antonio Bosio. Os dados e imagens de terceiros seguem as condições de suas fontes, indicadas acima.
