// The setting: marble board, carved frame, candle towers and lighting. The rock
// they stand on is in pillar.js and the building around them in cathedral.js.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { isKnightShift, knightArrowOutline } from './effects/arrowShape.js';
import { canvasTexture, paintedTexture, marble } from './textures.js';
import { pixelRatioFor } from './renderBudget.js';
import { MOONLIGHT } from './roseShape.js';
import { addCathedral } from './cathedral.js';
import { createCandelabra } from './candelabrum.js';
import { addFrame } from './frame.js';
import { addPillar } from './pillar.js';
import { createAbyssAir } from './abyssAir.js';
import { createQualityGovernor } from './quality.js';

export const squarePosition = (sq) => new THREE.Vector3((sq & 7) - 3.5, 0, 3.5 - (sq >> 3));

// The marble cut for the light and for the dark squares.
const SQUARE_SEEDS = { light: 7, dark: 91 };

function addBoard(scene, environment) {
  const textures = {
    light: marble('#a99d8a', '#4f4338', SQUARE_SEEDS.light),
    dark: marble('#2b151b', '#9b6a63', SQUARE_SEEDS.dark),
  };
  const materials = Object.fromEntries(Object.entries(textures).map(([k, map]) => [
    k, new THREE.MeshStandardMaterial({ map, roughness: 0.34, metalness: 0.12 }),
  ]));
  // All the light squares are one mesh and all the dark ones another.
  const tiles = { light: [], dark: [] };
  for (let sq = 0; sq < 64; sq++) {
    const light = ((sq & 7) + (sq >> 3)) % 2 === 1;
    const geometry = new THREE.BoxGeometry(1, 0.2, 1);
    // Give every square its own cut of the marble slab.
    const uv = geometry.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, (uv.getX(i) + (sq & 7)) / 8, (uv.getY(i) + (sq >> 3)) / 8);
    }
    const { x, z } = squarePosition(sq);
    tiles[light ? 'light' : 'dark'].push(geometry.translate(x, -0.1, z));
  }
  for (const [shade, parts] of Object.entries(tiles)) {
    const mesh = new THREE.Mesh(mergeGeometries(parts), materials[shade]);
    mesh.receiveShadow = true;
    scene.add(mesh);
  }

  addFrame(scene, environment);

  // The sixteen letters and numbers are painted on one sheet, eight across.
  const marks = [...'abcdefgh12345678'];
  const sheet = paintedTexture(1024, 256, (ctx) => {
    ctx.font = '600 88px "EB Garamond", Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 9;
    marks.forEach((text, i) => {
      const x = (i % 8) * 128 + 64;
      const y = Math.floor(i / 8) * 128 + 68;
      ctx.strokeStyle = 'rgba(8,6,10,0.85)';
      ctx.strokeText(text, x, y);
      ctx.fillStyle = '#e3d6b6';
      ctx.fillText(text, x, y);
    });
  });
  const ink = new THREE.MeshBasicMaterial({ map: sheet, transparent: true, depthWrite: false });
  // All thirty-two coordinates as one mesh, each turned by this angle.
  const coordinates = (spin) => {
    const place = (text, x, z) => {
      const cell = marks.indexOf(text);
      const geometry = new THREE.PlaneGeometry(0.3, 0.3);
      const uv = geometry.attributes.uv;
      for (let i = 0; i < uv.count; i++) {
        uv.setXY(i, ((cell % 8) + uv.getX(i)) / 8, (1 - Math.floor(cell / 8) + uv.getY(i)) / 2);
      }
      return geometry.rotateZ(spin).rotateX(-Math.PI / 2).translate(x, 0.038, z);
    };
    const parts = [];
    for (let i = 0; i < 8; i++) {
      for (const side of [1, -1]) {
        parts.push(place('abcdefgh'[i], i - 3.5, side * 4.265), place(String(i + 1), -side * 4.265, 3.5 - i));
      }
    }
    const mesh = new THREE.Mesh(mergeGeometries(parts), ink);
    scene.add(mesh);
    return mesh;
  };
  const forWhite = coordinates(0);
  const forBlack = coordinates(Math.PI);
  let wearing = 'oxblood';
  return {
    // Keeps the coordinates upright for whichever side the camera is on.
    orient(cameraZ) {
      forWhite.visible = cameraZ >= 0;
      forBlack.visible = cameraZ < 0;
    },
    // Cuts the squares from another marble: a set from looks.js.
    dress(set) {
      if (set.id === wearing) return;
      wearing = set.id;
      for (const shade of Object.keys(materials)) {
        const old = materials[shade].map;
        materials[shade].map = marble(...set[shade], SQUARE_SEEDS[shade]);
        old.dispose();
      }
    },
  };
}

// Four iron candelabra, each carrying three candles.
function addCandleTowers(scene, environment) {
  const candelabra = createCandelabra(environment);
  const towers = [];
  let seed = 1;
  for (const x of [-5.7, 5.7]) {
    for (const z of [-5.7, 5.7]) {
      const { group: tower, flames } = candelabra.build(seed++);
      // The arms lie across the line to the board, so both side candles show.
      tower.rotation.y = Math.atan2(x, z);
      const light = new THREE.PointLight(0xff8c2e, 9, 12, 1.8);
      light.position.set(0, 2.15, 0);
      tower.add(light);
      tower.position.set(x, 0, z);
      scene.add(tower);
      towers.push({ flames, light });
    }
  }

  return (time) => {
    for (const { flames, light } of towers) {
      // The light follows the average of its own three flames.
      let strength = 0;
      let leanX = 0;
      let leanZ = 0;
      for (const flame of flames) {
        const state = flame.update(time);
        strength += state.strength / flames.length;
        leanX += state.swayX / flames.length;
        leanZ += state.swayZ / flames.length;
      }
      // Exaggerated a little, or the flicker would be lost on the stone.
      light.intensity = 9 * Math.max(0.4, 1 + (strength - 1) * 1.6);
      // The wax glows a touch brighter and dimmer with the flames.
      if (light === towers[0].light) candelabra.waxLight.value = 1 + (strength - 1) * 0.5;
      light.position.set(leanX * 2.5, 2.15 + (strength - 1) * 0.12, leanZ * 2.5);
    }
  };
}

// ?quality=high or ?quality=low fixes the level instead of measuring it.
function qualityOptions() {
  const wanted = new URLSearchParams(window.location.search).get('quality');
  if (wanted === 'high') return { level: 0, maxLevel: 0 };
  if (wanted === 'low') return { level: 3 };
  return {};
}

export function createScene(container) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true;
  // Shadows are redrawn only when asked for (see main.js): most of the time
  // nothing that casts one is moving.
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x000000);
  scene.fog = new THREE.FogExp2(0x0a0710, 0.017);

  // Reflections for the pieces and the polished squares. The stone of the
  // setting is matte and takes none of it.
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.34;

  scene.add(new THREE.HemisphereLight(0x8c93c4, 0x2a1810, 0.55));
  // It comes from the side of the sky the moon is on, held a little higher than
  // the moon so that shadows on the board stay short.
  const moon = new THREE.DirectionalLight(0xcfd8ff, 1.55);
  moon.position.set(-MOONLIGHT.x, Math.max(-MOONLIGHT.y, 0.55), -MOONLIGHT.z).normalize().multiplyScalar(18);
  moon.castShadow = true;
  moon.shadow.mapSize.set(2048, 2048);
  Object.assign(moon.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8, near: 1, far: 30 });
  moon.shadow.bias = -0.0004;
  moon.shadow.normalBias = 0.02;
  scene.add(moon);
  // The moon is behind black's side, so a soft light from the front keeps the
  // faces turned to the other side from falling into darkness.
  const fill = new THREE.DirectionalLight(0xc6c8e8, 0.8);
  fill.position.set(-6, 12, 9);
  scene.add(fill);
  // Colored rim light, as if through stained glass, to separate the black pieces.
  for (const [color, x, z] of [[0xb0304a, 9, -7], [0x4a52d0, -9, -7], [0x8040a0, 0, 10]]) {
    const rim = new THREE.DirectionalLight(color, 0.8);
    rim.position.set(x, 5, z);
    scene.add(rim);
  }
  // A soft lamp over the crossing keeps the board the brightest thing in view.
  const lamp = new THREE.SpotLight(0xffe6c4, 130, 40, 0.5, 0.7, 1.6);
  lamp.position.set(0, 17, 0);
  scene.add(lamp, lamp.target);

  const board = addBoard(scene, scene.environment);
  const flickerCandles = addCandleTowers(scene, scene.environment);
  const cathedral = addCathedral(scene);
  addPillar(scene);
  const air = createAbyssAir(scene);
  // A faint cold light welling up from the chasm picks out the rock's shape.
  const updraught = new THREE.DirectionalLight(0x4a5c9c, 0.55);
  updraught.position.set(3, -8, 5);
  scene.add(updraught);

  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 260);

  // Sets how many pixels are drawn, for the quality level and the window size.
  let detail = 0;
  const fitResolution = () => {
    const ratio = pixelRatioFor(detail, window.devicePixelRatio, container.clientWidth, container.clientHeight);
    if (Math.abs(ratio - renderer.getPixelRatio()) > 0.001) renderer.setPixelRatio(ratio);
  };

  const quality = createQualityGovernor((level) => {
    detail = level;
    fitResolution();
    const shadowSize = level === 0 ? 2048 : 1024;
    if (moon.shadow.mapSize.width !== shadowSize) {
      moon.shadow.mapSize.set(shadowSize, shadowSize);
      moon.shadow.map?.dispose();
      moon.shadow.map = null;
      renderer.shadowMap.needsUpdate = true;
    }
    // Shadows are never switched off: doing so would rebuild every shader in
    // the middle of a game, and they now cost little.
    air.setVisible(level < 2);
  }, qualityOptions());

  // At low camera angles, shift the view upward like an architect's lens, so
  // the height of the nave shows and its verticals stay upright.
  let shift = 0;
  // Pixels at the left and at the foot that something covers. The view is moved
  // so that what the camera looks at is in the middle of the rest.
  const covered = { left: 0, bottom: 0 };
  let applied = '';
  const raiseView = () => {
    const polar = Math.acos(THREE.MathUtils.clamp(camera.position.y / camera.position.length(), -1, 1));
    const next = THREE.MathUtils.smoothstep(polar, 1.05, 1.52) * 0.16;
    const { clientWidth: width, clientHeight: height } = container;
    if (!width || !height) return;
    const key = `${width} ${height} ${covered.left} ${covered.bottom}`;
    if (Math.abs(next - shift) < 0.0005 && key === applied) return;
    shift = next;
    applied = key;
    camera.setViewOffset(width, height, -covered.left / 2, -shift * height + covered.bottom / 2, width, height);
  };

  return {
    renderer, scene, camera, quality, fitResolution,
    dressBoard: (set) => board.dress(set),
    setCovered(left, bottom) { Object.assign(covered, { left, bottom }); },
    update(time, elapsed) {
      quality.frame(elapsed);
      flickerCandles(time);
      air.update(time);
      cathedral.update(time);
      board.orient(camera.position.z);
      raiseView();
    },
  };
}

// A glowing arrow from one square to another, for the engine's preferred move.
export function createBestMoveArrow(scene) {
  const arrow = new THREE.Group();
  arrow.visible = false;
  scene.add(arrow);

  const material = (opacity) => new THREE.MeshBasicMaterial({
    color: 0x2fd391,
    opacity,
    transparent: true,
    toneMapped: false,
    depthWrite: false,
    // Drawn over the pieces, so a tall piece never hides where the arrow goes.
    depthTest: false,
    fog: false,
  });
  const core = material(0.92);
  const halo = material(0.28);

  // Outline pointing along +y, laid flat so that it points toward -z.
  const outline = (length, shaft, head, headLength) => {
    const shape = new THREE.Shape();
    shape.moveTo(-shaft, 0);
    shape.lineTo(-shaft, length - headLength);
    shape.lineTo(-head, length - headLength);
    shape.lineTo(0, length);
    shape.lineTo(head, length - headLength);
    shape.lineTo(shaft, length - headLength);
    shape.lineTo(shaft, 0);
    shape.closePath();
    return new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2);
  };

  // A knight's L, as a single outline so the layers never double up at the corner.
  const angled = (dx, dz, style) => {
    // Shape y becomes world -z once the shape is laid flat.
    const points = knightArrowOutline(dx, dz, style).map(([x, z]) => new THREE.Vector2(x, -z));
    return new THREE.ShapeGeometry(new THREE.Shape(points)).rotateX(-Math.PI / 2);
  };

  const add = (halfGlow, solid) => {
    for (const [geometry, look] of [[halfGlow, halo], [solid, core]]) {
      const mesh = new THREE.Mesh(geometry, look);
      mesh.renderOrder = 3;
      arrow.add(mesh);
    }
  };

  return {
    // move: { from, to } or null to hide.
    show(move) {
      for (const mesh of arrow.children) mesh.geometry.dispose();
      arrow.clear();
      arrow.visible = Boolean(move);
      if (!move) return;
      const from = squarePosition(move.from);
      const direction = squarePosition(move.to).sub(from);
      if (isKnightShift(move.from, move.to)) {
        const { x, z } = direction;
        add(
          angled(x, z, { start: 0.2, reach: 0.08, shaft: 0.095, head: 0.25, headLength: 0.42 }),
          angled(x, z, { start: 0.2, reach: 0.04, shaft: 0.048, head: 0.19, headLength: 0.34 }),
        );
        arrow.position.copy(from).setY(0.06);
        arrow.rotation.y = 0;
        return;
      }
      const length = direction.length() - 0.1;
      add(outline(length, 0.095, 0.25, 0.42), outline(length - 0.07, 0.048, 0.19, 0.34));
      arrow.position.copy(from).addScaledVector(direction.normalize(), 0.2).setY(0.06);
      arrow.rotation.y = Math.atan2(-direction.x, -direction.z);
    },
    pulse(time) {
      core.opacity = 0.82 + Math.sin(time * 3) * 0.1;
      halo.opacity = 0.26 + Math.sin(time * 3) * 0.1;
    },
  };
}

// Flat markers laid over squares for selection, legal moves, last move and check.
export function createHighlights(scene) {
  const group = new THREE.Group();
  scene.add(group);

  const flat = (geometry, color, opacity) => {
    geometry.rotateX(-Math.PI / 2);
    return {
      geometry,
      material: new THREE.MeshBasicMaterial({ color, opacity, transparent: true, depthWrite: false }),
    };
  };
  const glow = canvasTexture(128, (ctx) => {
    const g = ctx.createRadialGradient(64, 64, 8, 64, 64, 66);
    g.addColorStop(0, 'rgba(255,30,30,1)');
    g.addColorStop(1, 'rgba(255,0,0,0.12)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
  });
  const styles = {
    selected: flat(new THREE.PlaneGeometry(0.96, 0.96), 0xffc14d, 0.5),
    last: flat(new THREE.PlaneGeometry(0.96, 0.96), 0x7d5cff, 0.3),
    // In a review, the squares of the move being judged.
    played: flat(new THREE.PlaneGeometry(0.98, 0.98), 0xffa200, 0.62),
    hover: flat(new THREE.PlaneGeometry(0.96, 0.96), 0xffffff, 0.13),
    // A hint: the piece to move, and then where to.
    hint: flat(new THREE.PlaneGeometry(0.96, 0.96), 0x2fd98a, 0.55),
    target: flat(new THREE.CircleGeometry(0.15, 32), 0x62f0b4, 0.8),
    capture: flat(new THREE.RingGeometry(0.4, 0.49, 40), 0xff5a4a, 0.95),
    check: flat(new THREE.PlaneGeometry(1, 1), 0xffffff, 0.9),
  };
  styles.check.material.map = glow;
  const heights = { last: 0.004, played: 0.004, hint: 0.007, check: 0.006, selected: 0.008, hover: 0.01, target: 0.012, capture: 0.012 };

  return {
    // marks: [{ square, style }]
    show(marks) {
      group.clear();
      for (const { square, style } of marks) {
        const mesh = new THREE.Mesh(styles[style].geometry, styles[style].material);
        mesh.position.copy(squarePosition(square)).setY(heights[style]);
        mesh.renderOrder = 1;
        group.add(mesh);
      }
    },
    pulse(time) {
      styles.check.material.opacity = 0.7 + Math.sin(time * 5) * 0.25;
    },
  };
}
