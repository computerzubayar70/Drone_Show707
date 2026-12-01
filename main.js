import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

const $ = (selector) => document.querySelector(selector);
const host = $("#threeHost");
const statusText = $("#statusText");
const MAX_DRONES = 6000;
const AIRSPACE = { y: 260, z: -100 };
const ui = {
  text: $("#textInput"),
  textColor: $("#textColor"),
  generateText: $("#generateText"),
  imageFile: $("#imageFile"),
  imagePreview: $("#imagePreview"),
  uploadLabel: $("#uploadLabel"),
  imageMode: $("#imageMode"),
  generateImage: $("#generateImage"),
  pose: $("#poseButton"),
  showPose: $("#showPoseButton"),
  startShow: $("#startShowButton"),
  takeoff: $("#takeoffButton"),
  landing: $("#landingButton"),
  fullscreen: $("#fullscreenButton"),
  exitFullscreen: $("#fullscreenExitButton"),
  cinematicControls: $("#cinematicControls"),
  resumeShow: $("#resumeShowButton"),
  pauseShow: $("#pauseShowButton"),
  exitShow: $("#exitShowButton"),
  musicFile: $("#musicFile"),
  musicName: $("#musicName"),
  musicVolume: $("#musicVolume"),
  viewport: $("#viewport")
};

const state = {
  count: MAX_DRONES,
  activeCount: 0,
  draft: null,
  selected: null,
  transition: null,
  landed: true,
  showRunning: false,
  cinematic: null,
  pausedAt: null,
  pausedDuration: 0,
  cameraTransition: null,
  cameraShotIndex: -1,
  nextCameraShotAt: 0,
  audioLevel: 0,
  audioRequestId: 0,
  musicStartPending: false,
  audioBeatSerial: 0,
  lastAudioBeatAt: 0,
  previousAudioLevel: 0,
  selectedName: "SKYPIXEL",
  imageObjectUrl: null,
  musicObjectUrl: null,
  fps: 0
};

const audio = new Audio();
audio.loop = true;
audio.volume = Number(ui.musicVolume.value);
let audioContext = null;
let audioAnalyser = null;
let audioSource = null;
let audioSamples = null;
let lastAudioRead = 0;

function setStatus(message) {
  statusText.textContent = message;
}

function showError(message) {
  const error = $("#errorMessage");
  error.textContent = message;
  error.hidden = false;
}

let renderer;
try {
  renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
} catch (error) {
  showError("WebGL could not start in this browser. Enable hardware acceleration and reload.");
  throw error;
}

const targetPixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
renderer.setPixelRatio(targetPixelRatio);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.setClearColor(0x030611, 1);
host.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x030611);
scene.fog = new THREE.FogExp2(0x050a18, 0.0016);

const camera = new THREE.PerspectiveCamera(54, 1, 0.1, 1800);
camera.position.set(0, 360, 430);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.055;
controls.target.set(0, AIRSPACE.y, AIRSPACE.z);
controls.minDistance = 140;
controls.maxDistance = 900;
controls.maxPolarAngle = Math.PI * 0.46;

scene.add(new THREE.HemisphereLight(0x8faeff, 0x080a13, 0.72));
const moonLight = new THREE.DirectionalLight(0x9bbdff, 1.05);
moonLight.position.set(-180, 240, 100);
scene.add(moonLight);

const city = new THREE.Group();
scene.add(city);
let beaconGeometry;
const animatedBeaconColor = new THREE.Color();
let lastBeaconUpdate = 0;

function createStars() {
  const count = 1100;
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    positions[i * 3] = (Math.random() - 0.5) * 1100;
    positions[i * 3 + 1] = 180 + Math.random() * 440;
    positions[i * 3 + 2] = (Math.random() - 0.5) * 900;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const stars = new THREE.Points(
    geometry,
    new THREE.PointsMaterial({ color: 0xcbdcff, size: 1.25, transparent: true, opacity: 0.78 })
  );
  scene.add(stars);
}

function createCity() {
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(1500, 1500),
    new THREE.MeshStandardMaterial({ color: 0x050711, roughness: 0.82, metalness: 0.2 })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -62;
  city.add(ground);

  const road = new THREE.Mesh(
    new THREE.PlaneGeometry(42, 1400),
    new THREE.MeshBasicMaterial({ color: 0x090e1b })
  );
  road.rotation.x = -Math.PI / 2;
  road.position.set(0, -60.5, 0);
  city.add(road);

  const lineMaterial = new THREE.MeshBasicMaterial({ color: 0x24345c, transparent: true, opacity: 0.3 });
  const streetLines = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), lineMaterial, 14);
  const dummy = new THREE.Object3D();
  for (let i = 0, x = -650; x <= 650; x += 95, i++) {
    dummy.position.set(x, -61.5, 0);
    dummy.scale.set(0.7, 0.3, 1200);
    dummy.updateMatrix();
    streetLines.setMatrixAt(i, dummy.matrix);
  }
  city.add(streetLines);

  const buildingColors = [0x111a31, 0x151d36, 0x0d172b, 0x192039];
  const buildingGeometry = new THREE.BoxGeometry(1, 1, 1);
  const buildingMaterials = buildingColors.map(color => new THREE.MeshStandardMaterial({
    color,
    roughness: 0.3,
    metalness: 0.58,
    emissive: 0x071020,
    emissiveIntensity: 0.26
  }));
  const buildingInstances = buildingMaterials.map(material =>
    new THREE.InstancedMesh(buildingGeometry, material, 145)
  );
  const buildingInstanceCounts = buildingInstances.map(() => 0);
  const mastInstances = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.45, 0.8, 1, 6),
    new THREE.MeshBasicMaterial({ color: 0x667596 }),
    145
  );
  let mastCount = 0;
  const windowInstances = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshBasicMaterial({ color: 0xffffff }),
    16000
  );
  let windowCount = 0;
  const windowPalette = [0xffc96e, 0x78d8ff, 0xb7e6ff, 0x526d92];
  const instanceColor = new THREE.Color();
  const edgeGeometry = new THREE.EdgesGeometry(buildingGeometry);
  const edgeVertices = edgeGeometry.attributes.position.array;
  const edgePositions = [];
  const beaconPositions = [];
  const beaconColors = [];

  for (let i = 0; i < 145; i++) {
    const width = 13 + Math.random() * 25;
    const depth = 14 + Math.random() * 26;
    const height = 28 + Math.random() * 150;
    const angle = Math.random() * Math.PI * 2;
    const radius = 145 + Math.random() * 370;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    if (Math.abs(x) < 112 && z < 70) continue;

    const centerY = -62 + height / 2;
    const materialIndex = i % buildingInstances.length;
    const instanceIndex = buildingInstanceCounts[materialIndex]++;
    dummy.position.set(x, centerY, z);
    dummy.scale.set(width, height, depth);
    dummy.updateMatrix();
    buildingInstances[materialIndex].setMatrixAt(instanceIndex, dummy.matrix);

    for (let vertex = 0; vertex < edgeVertices.length; vertex += 3) {
      edgePositions.push(
        x + edgeVertices[vertex] * width,
        centerY + edgeVertices[vertex + 1] * height,
        z + edgeVertices[vertex + 2] * depth
      );
    }

    const columns = Math.max(1, Math.floor(width / 5));
    const rows = Math.floor(height / 9);
    for (let row = 1; row < rows && windowCount < 16000; row++) {
      for (let column = 0; column < columns && windowCount < 16000; column++) {
        const windowX = x + (column - (columns - 1) / 2) * (width / columns);
        const windowY = -62 + row * 8;
        dummy.position.set(windowX, windowY, z + depth / 2 + 0.12);
        dummy.scale.set(1.3, 1.9, 0.18);
        dummy.updateMatrix();
        windowInstances.setMatrixAt(windowCount, dummy.matrix);
        instanceColor.setHex(windowPalette[Math.floor(Math.random() * windowPalette.length)]);
        windowInstances.setColorAt(windowCount, instanceColor);
        windowCount++;
      }
    }

    if (height > 98) {
      const mastHeight = height * 0.13;
      dummy.position.set(x, -62 + height + mastHeight / 2, z);
      dummy.scale.set(1, mastHeight, 1);
      dummy.updateMatrix();
      mastInstances.setMatrixAt(mastCount++, dummy.matrix);
      beaconPositions.push(x, -62 + height + mastHeight + 1, z);
      const beaconColor = new THREE.Color(windowPalette[Math.floor(Math.random() * 3)]);
      beaconColors.push(beaconColor.r, beaconColor.g, beaconColor.b);
    }
  }

  buildingInstances.forEach((instances, index) => {
    instances.count = buildingInstanceCounts[index];
    instances.instanceMatrix.needsUpdate = true;
    instances.computeBoundingSphere();
    city.add(instances);
  });
  mastInstances.count = mastCount;
  mastInstances.instanceMatrix.needsUpdate = true;
  mastInstances.computeBoundingSphere();
  city.add(mastInstances);

  windowInstances.count = windowCount;
  windowInstances.instanceMatrix.needsUpdate = true;
  if (windowInstances.instanceColor) windowInstances.instanceColor.needsUpdate = true;
  windowInstances.computeBoundingSphere();
  city.add(windowInstances);

  const edges = new THREE.LineSegments(
    new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(edgePositions, 3)),
    new THREE.LineBasicMaterial({ color: 0x20447a, transparent: true, opacity: 0.5 })
  );
  city.add(edges);

  beaconGeometry = new THREE.BufferGeometry();
  beaconGeometry.setAttribute("position", new THREE.Float32BufferAttribute(beaconPositions, 3));
  beaconGeometry.setAttribute("color", new THREE.Float32BufferAttribute(beaconColors, 3));
  city.add(new THREE.Points(
    beaconGeometry,
    new THREE.PointsMaterial({
      color: 0xffffff, vertexColors: true, size: 3.2,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false
    })
  ));

  const cloudMaterial = new THREE.MeshBasicMaterial({
    color: 0x7382a8, transparent: true, opacity: 0.075, depthWrite: false
  });
  const cloudInstances = new THREE.InstancedMesh(
    new THREE.SphereGeometry(1, 10, 7), cloudMaterial, 70
  );
  let cloudIndex = 0;
  for (let i = 0; i < 14; i++) {
    const cloudX = (Math.random() - 0.5) * 1000;
    const cloudY = 135 + Math.random() * 180;
    const cloudZ = (Math.random() - 0.5) * 750;
    for (let puffIndex = 0; puffIndex < 5; puffIndex++) {
      const radius = 20 + Math.random() * 17;
      dummy.position.set(
        cloudX + puffIndex * 17,
        cloudY,
        cloudZ
      );
      dummy.scale.set(radius, radius * 0.32, radius);
      dummy.updateMatrix();
      cloudInstances.setMatrixAt(cloudIndex++, dummy.matrix);
    }
  }
  cloudInstances.instanceMatrix.needsUpdate = true;
  cloudInstances.computeBoundingSphere();
  scene.add(cloudInstances);
}

createStars();
createCity();

let droneGeometry;
let drones;
let droneColors;
let droneMaterial;

function createHomePositions(count) {
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2;
    const radius = 18 + Math.random() * 105;
    positions[i * 3] = Math.cos(angle) * radius;
    positions[i * 3 + 1] = -54 + Math.random() * 4;
    positions[i * 3 + 2] = 65 + Math.sin(angle) * radius;
  }
  return positions;
}

function createUniformColors(color, count) {
  const linear = new THREE.Color(color);
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    colors[i * 3] = linear.r;
    colors[i * 3 + 1] = linear.g;
    colors[i * 3 + 2] = linear.b;
  }
  return colors;
}

function getFormationWidthLimit() {
  const viewHeight = 2 * camera.position.distanceTo(controls.target) * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  return Math.max(110, Math.min(290, viewHeight * camera.aspect * 0.72));
}

function createDroneField(count) {
  const positions = createHomePositions(count);
  droneColors = new Float32Array(count * 3);
  const phases = new Float32Array(count);
  const hoverOffset = new Float32Array(count * 3);
  const hoverVelocity = new Float32Array(count * 3);
  const lightIntensity = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    phases[i] = Math.random() * Math.PI * 2;
    hoverOffset[i * 3] = 0.06 + Math.random() * 0.12;
    hoverOffset[i * 3 + 1] = 0.12 + Math.random() * 0.32;
    hoverOffset[i * 3 + 2] = 0.06 + Math.random() * 0.12;
    hoverVelocity[i * 3] = 0.025 + Math.random() * 0.05;
    hoverVelocity[i * 3 + 1] = 0.035 + Math.random() * 0.07;
    hoverVelocity[i * 3 + 2] = 0.025 + Math.random() * 0.05;
    lightIntensity[i] = 0.7 + Math.random() * 0.3;
  }
  droneGeometry = new THREE.BufferGeometry();
  droneGeometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  droneGeometry.setAttribute("color", new THREE.BufferAttribute(droneColors, 3));
  droneGeometry.setAttribute("aPhase", new THREE.BufferAttribute(phases, 1));
  droneGeometry.setAttribute("aHoverOffset", new THREE.BufferAttribute(hoverOffset, 3));
  droneGeometry.setAttribute("aHoverVelocity", new THREE.BufferAttribute(hoverVelocity, 3));
  droneGeometry.setAttribute("aLightIntensity", new THREE.BufferAttribute(lightIntensity, 1));
  droneMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: renderer.getPixelRatio() },
      uAudioLevel: { value: 0 }
    },
    vertexShader: `
      attribute vec3 color;
      attribute float aPhase;
      attribute vec3 aHoverOffset;
      attribute vec3 aHoverVelocity;
      attribute float aLightIntensity;
      uniform float uTime;
      uniform float uPixelRatio;
      varying vec3 vColor;
      varying float vLight;
      void main() {
        float time = uTime + aPhase;
        vec3 hover = aHoverOffset * sin(time * 1.05);
        hover += aHoverVelocity * cos(time * 0.63 + aPhase * 0.37);
        vec3 movedPosition = position + hover;
        vec4 mvPosition = modelViewMatrix * vec4(movedPosition, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        gl_PointSize = clamp((2.8 + aLightIntensity * 0.55) * (400.0 / max(1.0, -mvPosition.z)) * uPixelRatio, 1.8 * uPixelRatio, 8.5 * uPixelRatio);
        vColor = color;
        vLight = aLightIntensity;
      }
    `,
    fragmentShader: `
      uniform float uAudioLevel;
      varying vec3 vColor;
      varying float vLight;
      void main() {
        float radius = length(gl_PointCoord - vec2(0.5)) * 2.0;
        float core = 1.0 - smoothstep(0.08, 0.42, radius);
        float glow = 1.0 - smoothstep(0.25, 1.0, radius);
        float brightness = 0.88 + vLight * 0.16 + uAudioLevel * 0.2;
        float alpha = (core * 0.78 + glow * 0.32) * brightness;
        if (alpha < 0.02) discard;
        gl_FragColor = vec4(vColor * brightness, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  drones = new THREE.Points(
    droneGeometry,
    droneMaterial
  );
  drones.frustumCulled = false;
  scene.add(drones);
  state.landed = true;
}

function packFormation(samples, activeCount, name, type = "text") {
  const positions = createHomePositions(state.count);
  const colors = new Float32Array(state.count * 3);
  const count = Math.min(state.count, activeCount, samples.length);
  for (let i = 0; i < count; i++) {
    const sample = samples[Math.floor(i * samples.length / count)];
    const offset = i * 3;
    positions[offset] = sample.x;
    positions[offset + 1] = sample.y;
    positions[offset + 2] = sample.z;
    colors[offset] = sample.color.r;
    colors[offset + 1] = sample.color.g;
    colors[offset + 2] = sample.color.b;
  }
  return { positions, colors, sourceColors: colors.slice(), activeCount: count, name, type };
}

function makeFormationColors(formation, mode) {
  const source = formation.sourceColors || formation.colors;
  const output = new Float32Array(source.length);
  const count = formation.activeCount;
  let minX = Infinity;
  let maxX = -Infinity;
  for (let i = 0; i < count; i++) {
    const x = formation.positions[i * 3];
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
  }
  const width = Math.max(0.001, maxX - minX);
  const color = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const offset = i * 3;
    const red = source[offset];
    const green = source[offset + 1];
    const blue = source[offset + 2];
    const luminance = red * 0.2126 + green * 0.7152 + blue * 0.0722;
    const x = (formation.positions[offset] - minX) / width;
    if (mode === "color") {
      output[offset] = red;
      output[offset + 1] = green;
      output[offset + 2] = blue;
      continue;
    }
    if (mode === "bw") {
      const value = Math.pow(Math.max(0.002, luminance), 0.72);
      output[offset] = value;
      output[offset + 1] = value;
      output[offset + 2] = value;
      continue;
    }
    if (mode === "white") {
      output[offset] = 1;
      output[offset + 1] = 1;
      output[offset + 2] = 1;
      continue;
    }

    let hue = 0.55 - x * 0.48;
    let saturation = 0.92;
    if (mode === "neon") {
      hue = (0.53 - x * 0.62 + 1) % 1;
      saturation = 1;
    } else if (mode === "cyan-purple") {
      hue = 0.53 + x * 0.22;
    } else if (mode === "blue-pink") {
      hue = 0.62 + x * 0.24;
    } else if (mode === "gold") {
      hue = 0.12 + x * 0.035;
      saturation = 0.96;
    } else if (mode === "rainbow") {
      hue = (0.86 - x * 0.86 + 1) % 1;
      saturation = 0.98;
    }
    const lightness = Math.min(0.78, Math.max(0.25, 0.25 + Math.sqrt(luminance) * 0.48));
    color.setHSL(hue, saturation, lightness);
    if (formation.type === "image" && mode === "gradient") {
      color.r = color.r * 0.68 + red * 0.32;
      color.g = color.g * 0.68 + green * 0.32;
      color.b = color.b * 0.68 + blue * 0.32;
    }
    output[offset] = color.r;
    output[offset + 1] = color.g;
    output[offset + 2] = color.b;
  }
  return output;
}

function recolorFormation(formation, mode) {
  return { ...formation, colors: makeFormationColors(formation, mode) };
}

function setFormationAsDraft(formation, message) {
  if (state.cinematic) stopCinematicShow();
  state.draft = formation;
  state.selected = null;
  state.selectedName = formation.name;
  state.showRunning = false;
  state.landed = false;
  setStatus(`${message} · ${formation.activeCount.toLocaleString()} drones`);
  transitionTo(formation.positions, formation.colors, "preview", 2100, formation.activeCount, () => {
    setStatus(`Pose preview · ${formation.name} · ${formation.activeCount.toLocaleString()} drones`);
  });
}

function preparePose() {
  if (!state.draft) {
    setStatus("Generate text or choose an image first");
    return;
  }
  state.selected = {
    positions: new Float32Array(state.draft.positions),
    colors: new Float32Array(state.draft.colors),
    sourceColors: new Float32Array(state.draft.sourceColors || state.draft.colors),
    activeCount: state.draft.activeCount,
    name: state.draft.name,
    type: state.draft.type
  };
  state.selectedName = state.selected.name;
  state.showRunning = false;
  setStatus(`Pose ready · ${state.selectedName}`);
}

function easeInOut(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function transitionDelays(positions, activeCount, style) {
  const delays = new Float32Array(state.count);
  if (!["bottom-up", "wave", "spiral", "explosion", "center-out"].includes(style)) return delays;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < activeCount; i++) {
    const offset = i * 3;
    minX = Math.min(minX, positions[offset]);
    maxX = Math.max(maxX, positions[offset]);
    minY = Math.min(minY, positions[offset + 1]);
    maxY = Math.max(maxY, positions[offset + 1]);
  }
  const centerX = (minX + maxX) / 2;
  const centerY = (minY + maxY) / 2;
  const extent = Math.max(1, Math.hypot(maxX - minX, maxY - minY) / 2);
  for (let i = 0; i < activeCount; i++) {
    const offset = i * 3;
    const x = positions[offset];
    const y = positions[offset + 1];
    if (style === "bottom-up") {
      delays[i] = ((y - minY) / Math.max(1, maxY - minY)) * 0.3;
    } else if (style === "wave") {
      delays[i] = (((x - minX) / Math.max(1, maxX - minX)) * 0.7 +
        ((y - minY) / Math.max(1, maxY - minY)) * 0.3) * 0.24;
    } else if (style === "center-out") {
      delays[i] = Math.min(1, Math.hypot(x - centerX, y - centerY) / extent) * 0.3;
    } else {
      const angle = (Math.atan2(y - centerY, x - centerX) + Math.PI * 2) % (Math.PI * 2);
      const radius = Math.min(1, Math.hypot(x - centerX, y - centerY) / extent);
      delays[i] = (angle / (Math.PI * 2) * 0.7 + radius * 0.3) * (style === "explosion" ? 0.2 : 0.32);
    }
  }
  return delays;
}

function transitionTo(positions, colors, kind, duration, activeCount, onComplete, style = "smooth") {
  const currentPositions = droneGeometry.attributes.position.array;
  const currentColors = droneGeometry.attributes.color.array;
  state.transition = {
    fromPositions: new Float32Array(currentPositions),
    toPositions: new Float32Array(positions),
    fromColors: new Float32Array(currentColors),
    toColors: new Float32Array(colors || currentColors),
    startedAt: getShowTime(),
    duration,
    kind,
    style,
    delays: transitionDelays(positions, activeCount, style),
    activeCount,
    onComplete
  };
}

function selectFormation() {
  if (state.selected) return state.selected;
  if (state.draft) {
    state.selected = {
      positions: new Float32Array(state.draft.positions),
      colors: new Float32Array(state.draft.colors),
      sourceColors: new Float32Array(state.draft.sourceColors || state.draft.colors),
      activeCount: state.draft.activeCount,
      name: state.draft.name,
      type: state.draft.type
    };
    state.selectedName = state.selected.name;
    return state.selected;
  }
  return null;
}

function showPose() {
  const formation = selectFormation();
  if (!formation) {
    setStatus("Generate text or choose an image first");
    return;
  }
  if (state.cinematic) stopCinematicShow();
  state.showRunning = false;
  state.landed = false;
  setStatus(`Previewing pose · ${formation.name}`);
  transitionTo(formation.positions, formation.colors, "preview", 1900, formation.activeCount, () => {
    setStatus(`Pose preview · ${formation.name}`);
  });
}

function createLandingTargets() {
  return {
    positions: createHomePositions(state.count),
    colors: new Float32Array(state.count * 3)
  };
}

function landDrones() {
  if (state.cinematic) stopCinematicShow();
  state.showRunning = false;
  setStatus("Landing drones…");
  const landing = createLandingTargets();
  transitionTo(landing.positions, landing.colors, "landing", 2600, 0, () => {
    state.activeCount = 0;
    state.landed = true;
    setStatus("Drones landed");
  });
}

function takeOffToFormation(formation, show) {
  state.showRunning = false;
  state.landed = false;
  setStatus(show ? "Show starting · take off" : `Taking off · ${formation.name}`);
  transitionTo(formation.positions, formation.colors, "takeoff", 3400, formation.activeCount, () => {
    state.showRunning = show;
    setStatus(show ? `Show live · ${formation.name}` : `In formation · ${formation.name}`);
  }, "bottom-up");
}

function launch(show) {
  const formation = selectFormation();
  if (!formation) {
    setStatus("Generate text or choose an image first");
    return;
  }
  if (state.landed) {
    takeOffToFormation(formation, show);
    return;
  }
  setStatus("Returning to launch positions…");
  const landing = createLandingTargets();
  transitionTo(landing.positions, landing.colors, "landing", 1600, 0, () => {
    state.activeCount = 0;
    state.landed = true;
    takeOffToFormation(formation, show);
  });
}

function getShowTime(now = performance.now()) {
  return (state.pausedAt === null ? now : state.pausedAt) - state.pausedDuration;
}

function createScatterPositions(formation, kind = "scatter") {
  const positions = new Float32Array(formation.positions);
  for (let i = 0; i < formation.activeCount; i++) {
    const offset = i * 3;
    const angle = i * 2.399963229728653;
    const radius = 34 + (i % 103) * 1.08;
    if (kind === "descent") {
      positions[offset] += Math.sin(angle) * 2.5;
      positions[offset + 1] -= 34 + (i % 9) * 1.4;
      positions[offset + 2] += Math.cos(angle) * 2;
    } else {
      positions[offset] += Math.cos(angle) * radius;
      positions[offset + 1] += 18 + Math.sin(angle * 1.73) * radius * 0.48;
      positions[offset + 2] += Math.sin(angle) * radius * 0.7;
    }
  }
  return positions;
}

function createCinematicSequence(type) {
  if (type === "image") {
    return [
      { action: "color", label: "Full color", mode: "color", duration: 2500, hold: 1000 },
      { action: "color", label: "Gradient color", mode: "gradient", duration: 2800, hold: 1000 },
      { action: "color", label: "Neon color", mode: "neon", duration: 2700, hold: 1000 },
      { action: "move", label: "Image dispersal", mode: "scatter", duration: 3000, hold: 900 },
      { action: "assemble", label: "Center expansion", mode: "color", style: "center-out", duration: 3200, hold: 700 },
      { action: "color", label: "Black & white", mode: "bw", duration: 2600, hold: 1200 }
    ];
  }
  return [
    { action: "color", label: "Cyan to purple", mode: "cyan-purple", duration: 2300, hold: 850 },
    { action: "color", label: "Blue to pink", mode: "blue-pink", duration: 2300, hold: 850 },
    { action: "color", label: "Gold", mode: "gold", duration: 2200, hold: 850 },
    { action: "color", label: "Rainbow", mode: "rainbow", duration: 2800, hold: 900 },
    { action: "move", label: "Vertical descent", mode: "descent", duration: 2600, hold: 650 },
    { action: "move", label: "Drone dispersal", mode: "scatter", duration: 3000, hold: 850 },
    { action: "assemble", label: "Wave reassembly", mode: "rainbow", style: "wave", duration: 3300, hold: 700 },
    { action: "color", label: "Bright white", mode: "white", duration: 2000, hold: 1000 },
    { action: "color", label: "Gradient color", mode: "gradient", duration: 2500, hold: 850 }
  ];
}

const cameraShots = [
  { offset: [0, 76, 470], duration: 6200, hold: 1800 },
  { offset: [-180, 90, 445], duration: 6500, hold: 1700 },
  { offset: [180, 82, 450], duration: 6500, hold: 1700 },
  { offset: [0, 24, 490], duration: 6200, hold: 1800 },
  { offset: [0, 225, 490], duration: 6500, hold: 1700 },
  { offset: [0, 185, 760], duration: 7000, hold: 1800 },
  { offset: [0, 62, 300], duration: 6000, hold: 1800 },
  { offset: [0, 82, 470], orbit: true, duration: 10500, hold: 1000 }
];

function getFormationCenter(formation) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < formation.activeCount; i++) {
    const offset = i * 3;
    minX = Math.min(minX, formation.positions[offset]);
    maxX = Math.max(maxX, formation.positions[offset]);
    minY = Math.min(minY, formation.positions[offset + 1]);
    maxY = Math.max(maxY, formation.positions[offset + 1]);
  }
  return new THREE.Vector3((minX + maxX) / 2, (minY + maxY) / 2, AIRSPACE.z);
}

function setCameraShot(index, time) {
  const show = state.cinematic;
  if (!show) return;
  const shot = cameraShots[index % cameraShots.length];
  const center = getFormationCenter(show.formation);
  state.cameraShotIndex = index % cameraShots.length;
  state.cameraTransition = {
    fromPosition: camera.position.clone(),
    toPosition: center.clone().add(new THREE.Vector3(...shot.offset)),
    fromTarget: controls.target.clone(),
    toTarget: center,
    startedAt: time,
    duration: shot.duration
  };
  state.orbitStartAt = time + shot.duration;
  state.nextCameraShotAt = time + shot.duration + shot.hold;
}

function updateCinematicCamera(time) {
  if (!state.cinematic || state.pausedAt !== null) return;
  const transition = state.cameraTransition;
  if (transition) {
    const progress = Math.min(1, (time - transition.startedAt) / transition.duration);
    const eased = easeInOut(progress);
    camera.position.lerpVectors(transition.fromPosition, transition.toPosition, eased);
    controls.target.lerpVectors(transition.fromTarget, transition.toTarget, eased);
    camera.lookAt(controls.target);
    if (progress === 1) state.cameraTransition = null;
  } else {
    const shot = cameraShots[state.cameraShotIndex];
    if (shot?.orbit) {
      const center = getFormationCenter(state.cinematic.formation);
      const angle = (time - state.orbitStartAt) * 0.000075;
      camera.position.set(
        center.x + Math.sin(angle) * 470,
        center.y + 82 + Math.sin(angle * 0.5) * 18,
        center.z + Math.cos(angle) * 470
      );
      controls.target.copy(center);
      camera.lookAt(center);
    }
  }
  if (time >= state.nextCameraShotAt) setCameraShot(state.cameraShotIndex + 1, time);
}

function finishCinematicScene(scene) {
  if (!state.cinematic) return;
  state.cinematic.holdUntil = getShowTime() + scene.hold;
  state.cinematic.awaitBeatSerial = state.audioBeatSerial;
  state.cinematic.beatWaitUntil = state.cinematic.holdUntil + 1400;
  setStatus(`${scene.label} · ${state.cinematic.formation.name}`);
}

function playCinematicScene(time) {
  const show = state.cinematic;
  if (!show || state.pausedAt !== null) return;
  show.sceneIndex = (show.sceneIndex + 1) % show.sequence.length;
  const scene = show.sequence[show.sceneIndex];
  const formation = show.formation;
  const onComplete = () => finishCinematicScene(scene);

  if (scene.action === "color") {
    transitionTo(
      formation.positions,
      makeFormationColors(formation, scene.mode),
      "color",
      scene.duration,
      formation.activeCount,
      onComplete,
      "wave"
    );
    return;
  }
  if (scene.action === "assemble") {
    transitionTo(
      formation.positions,
      makeFormationColors(formation, scene.mode),
      "assembly",
      scene.duration,
      formation.activeCount,
      onComplete,
      scene.style
    );
    return;
  }
  const targets = createScatterPositions(formation, scene.mode);
  transitionTo(
    targets,
    new Float32Array(droneGeometry.attributes.color.array),
    scene.mode === "descent" ? "descent" : "scatter",
    scene.duration,
    formation.activeCount,
    onComplete,
    scene.mode === "descent" ? "wave" : "explosion"
  );
}

function updateCinematicShow(time) {
  if (!state.cinematic || state.pausedAt !== null || state.transition) return;
  if (time < state.cinematic.holdUntil) return;
  if (!audio.paused &&
      state.audioBeatSerial <= state.cinematic.awaitBeatSerial &&
      time < state.cinematic.beatWaitUntil) return;
  playCinematicScene(time);
}

async function playMusic(restart = false) {
  if (!audio.src) return;
  if (typeof window.AudioContext !== "function") {
    setStatus("Web Audio is unavailable; the show will continue without music");
    return;
  }
  const requestId = ++state.audioRequestId;
  state.musicStartPending = true;
  try {
    if (!audioContext) {
      audioContext = new AudioContext();
      audioAnalyser = audioContext.createAnalyser();
      audioAnalyser.fftSize = 512;
      audioSamples = new Uint8Array(audioAnalyser.frequencyBinCount);
      audioSource = audioContext.createMediaElementSource(audio);
      audioSource.connect(audioAnalyser);
      audioAnalyser.connect(audioContext.destination);
    }
    if (restart) audio.currentTime = 0;
    const resumeContext = audioContext.resume();
    const startPlayback = audio.play();
    await Promise.all([resumeContext, startPlayback]);
    if (requestId !== state.audioRequestId || !state.cinematic || state.pausedAt !== null) return;
    if (requestId !== state.audioRequestId || state.pausedAt !== null) {
      audio.pause();
      return;
    }
    state.musicWasPlaying = true;
  } catch {
    if (requestId === state.audioRequestId) state.musicWasPlaying = false;
    setStatus("Music could not be played; the show will continue without audio");
  } finally {
    if (requestId === state.audioRequestId) state.musicStartPending = false;
  }
}

function updateMusicLevel(now) {
  if (!audioAnalyser || audio.paused || state.pausedAt !== null) {
    state.audioLevel *= 0.92;
    return;
  }
  if (now - lastAudioRead < 80) return;
  lastAudioRead = now;
  audioAnalyser.getByteFrequencyData(audioSamples);
  let total = 0;
  const end = Math.min(18, audioSamples.length);
  for (let i = 2; i < end; i++) total += audioSamples[i];
  const level = end > 2 ? total / ((end - 2) * 255) : 0;
  if (level > 0.12 && level > state.previousAudioLevel * 1.28 && now - state.lastAudioBeatAt > 280) {
    state.audioBeatSerial++;
    state.lastAudioBeatAt = now;
  }
  state.previousAudioLevel = level;
  state.audioLevel += (level - state.audioLevel) * 0.24;
}

async function startCinematicShow() {
  if (state.cinematic) {
    resumeCinematicShow();
    return;
  }
  const formation = selectFormation();
  if (!formation) {
    setStatus("Generate text or choose an image first");
    return;
  }
  const wasLanded = state.landed;
  const initialMode = formation.type === "image" ? "bw" : "white";
  const initialColors = makeFormationColors(formation, initialMode);
  const time = getShowTime();
  state.pausedAt = null;
  state.pausedDuration = 0;
  state.cinematic = {
    formation,
    sequence: createCinematicSequence(formation.type),
    sceneIndex: -1,
    holdUntil: Infinity
  };
  state.showRunning = true;
  state.landed = false;
  state.cameraShotIndex = -1;
  controls.enabled = false;
  ui.viewport.classList.add("cinematic-show-active");
  ui.resumeShow.textContent = "Show / Resume";
  setStatus(`Cinematic show starting · ${formation.name}`);
  void enterFullscreen();
  void playMusic(true);
  setCameraShot(0, time);

  const completeAssembly = () => {
    if (!state.cinematic) return;
    state.cinematic.sceneIndex = -1;
    state.cinematic.holdUntil = getShowTime() + 700;
    state.cinematic.awaitBeatSerial = state.audioBeatSerial;
    state.cinematic.beatWaitUntil = state.cinematic.holdUntil + 1400;
    setStatus(`Show live · ${formation.name}`);
  };
  if (wasLanded) {
    transitionTo(formation.positions, initialColors, "takeoff", 3400, formation.activeCount, completeAssembly, "spiral");
  } else {
    const staging = createScatterPositions(formation);
    transitionTo(staging, new Float32Array(droneGeometry.attributes.color.array), "scatter", 1700, formation.activeCount, () => {
      transitionTo(formation.positions, initialColors, "assembly", 2700, formation.activeCount, completeAssembly, "spiral");
    }, "explosion");
  }
}

function pauseCinematicShow() {
  if (!state.cinematic || state.pausedAt !== null) return;
  state.pausedAt = performance.now();
  state.musicWasPlaying = state.musicStartPending || !audio.paused;
  state.audioRequestId++;
  state.musicStartPending = false;
  audio.pause();
  if (audioContext?.state === "running") void audioContext.suspend();
  ui.resumeShow.textContent = "Resume";
  setStatus(`Show paused · ${state.cinematic.formation.name}`);
}

function resumeCinematicShow() {
  if (!state.cinematic) {
    void startCinematicShow();
    return;
  }
  if (state.pausedAt === null) return;
  state.pausedDuration += performance.now() - state.pausedAt;
  state.pausedAt = null;
  ui.resumeShow.textContent = "Show / Resume";
  setStatus(`Show live · ${state.cinematic.formation.name}`);
  if (state.musicWasPlaying) void playMusic(false);
}

function stopCinematicShow() {
  if (!state.cinematic) return;
  const formation = state.cinematic.formation;
  state.cinematic = null;
  state.transition = null;
  state.showRunning = false;
  state.pausedAt = null;
  state.pausedDuration = 0;
  state.cameraTransition = null;
  state.cameraShotIndex = -1;
  state.audioLevel = 0;
  state.audioRequestId++;
  state.musicStartPending = false;
  controls.enabled = true;
  ui.viewport.classList.remove("cinematic-show-active");
  ui.resumeShow.textContent = "Show / Resume";
  audio.pause();
  if (audio.currentTime > 0) audio.currentTime = 0;
  if (audioContext?.state === "running") void audioContext.suspend();
  state.landed = false;
  transitionTo(formation.positions, formation.colors, "preview", 1400, formation.activeCount, () => {
    setStatus(`Pose preview · ${formation.name}`);
  });
}

function textFormation(text, color) {
  const value = text.trim();
  if (!value) {
    setStatus("Type some text to generate a pose");
    ui.text.focus();
    return null;
  }

  const canvas = document.createElement("canvas");
  canvas.width = 1200;
  canvas.height = 520;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("Canvas is unavailable in this browser");

  const lines = [];
  let line = "";
  for (const word of value.split(/\s+/)) {
    const candidate = line ? `${line} ${word}` : word;
    if (line && value.length > 14 && candidate.length > 12) {
      lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
  }
  if (line) lines.push(line);

  let fontSize = Math.min(190, Math.floor(480 / (lines.length * 1.12)));
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.font = `900 ${fontSize}px Arial, sans-serif`;
  const maxLineWidth = () => Math.max(...lines.map(textLine => context.measureText(textLine).width));
  while (maxLineWidth() > 1080 && fontSize > 30) {
    fontSize -= 5;
    context.font = `900 ${fontSize}px Arial, sans-serif`;
  }
  context.fillStyle = "#fff";
  const lineHeight = fontSize * 1.12;
  const startY = canvas.height / 2 - (lines.length - 1) * lineHeight / 2;
  lines.forEach((textLine, index) => context.fillText(textLine, canvas.width / 2, startY + index * lineHeight));

  const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
  const points = [];
  let minX = canvas.width, maxX = 0, minY = canvas.height, maxY = 0;
  for (let y = 0; y < canvas.height; y += 4) {
    for (let x = 0; x < canvas.width; x += 4) {
      if (pixels[(y * canvas.width + x) * 4 + 3] > 100) {
        points.push({ x, y });
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
      }
    }
  }
  if (!points.length) {
    setStatus("No visible text was found");
    return null;
  }

  const boundsWidth = Math.max(1, maxX - minX);
  const boundsHeight = Math.max(1, maxY - minY);
  const formationWidth = Math.min(getFormationWidthLimit(), 160 + Math.min(value.length, 28) * 7.5);
  const scale = Math.min(formationWidth / boundsWidth, 175 / boundsHeight);
  const centerX = (minX + maxX) / 2;
  const centerY = (minY + maxY) / 2;
  const textColor = new THREE.Color(color);
  const samples = points.map((point, index) => ({
    x: (point.x - centerX) * scale,
    y: AIRSPACE.y - (point.y - centerY) * scale,
    z: AIRSPACE.z + ((index * 37) % 11 - 5) * 0.3,
    color: textColor
  }));
  const activeCount = Math.min(state.count, points.length, Math.max(180, Math.round(points.length * 0.86)));
  return packFormation(samples, activeCount, value, "text");
}

function imageFormation(image, mode) {
  const maxWidth = 720;
  const maxHeight = 440;
  const scale = Math.min(maxWidth / image.naturalWidth, maxHeight / image.naturalHeight);
  const width = Math.max(1, Math.round(image.naturalWidth * scale));
  const height = Math.max(1, Math.round(image.naturalHeight * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("Canvas is unavailable in this browser");
  context.drawImage(image, 0, 0, width, height);

  const pixels = context.getImageData(0, 0, width, height).data;
  const corners = [
    0,
    (width - 1) * 4,
    ((height - 1) * width) * 4,
    ((height * width) - 1) * 4
  ].map(offset => [pixels[offset], pixels[offset + 1], pixels[offset + 2], pixels[offset + 3]]);
  const opaqueCorners = corners.filter(corner => corner[3] > 220);
  let background = null;
  if (opaqueCorners.length === 4) {
    const range = [0, 1, 2].map(channel =>
      Math.max(...opaqueCorners.map(corner => corner[channel])) -
      Math.min(...opaqueCorners.map(corner => corner[channel]))
    );
    if (Math.max(...range) < 28) {
      background = [0, 1, 2].map(channel =>
        opaqueCorners.reduce((sum, corner) => sum + corner[channel], 0) / opaqueCorners.length
      );
    }
  }

  const step = 2;
  const candidates = [];
  let edgeCount = 0;
  const luminanceAt = (x, y) => {
    const offset = (Math.min(height - 1, y) * width + Math.min(width - 1, x)) * 4;
    return (pixels[offset] * 0.2126 + pixels[offset + 1] * 0.7152 + pixels[offset + 2] * 0.0722) / 255;
  };
  const colorDifferenceAt = (x, y, nextX, nextY) => {
    const first = (Math.min(height - 1, y) * width + Math.min(width - 1, x)) * 4;
    const second = (Math.min(height - 1, nextY) * width + Math.min(width - 1, nextX)) * 4;
    return (
      Math.abs(pixels[first] - pixels[second]) +
      Math.abs(pixels[first + 1] - pixels[second + 1]) +
      Math.abs(pixels[first + 2] - pixels[second + 2])
    ) / 765;
  };
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      const offset = (y * width + x) * 4;
      const alpha = pixels[offset + 3];
      if (alpha < 24) continue;
      const red = pixels[offset];
      const green = pixels[offset + 1];
      const blue = pixels[offset + 2];
      const luminance = luminanceAt(x, y);
      const luminanceEdge = Math.abs(luminance - luminanceAt(x + step, y)) +
        Math.abs(luminance - luminanceAt(x, y + step));
      const colorEdge = colorDifferenceAt(x, y, x + step, y) +
        colorDifferenceAt(x, y, x, y + step);
      const edge = Math.max(luminanceEdge, colorEdge);
      if (background) {
        const distance = Math.abs(red - background[0]) + Math.abs(green - background[1]) + Math.abs(blue - background[2]);
        if (distance < 45 && edge < 0.045) continue;
      }
      candidates.push({ x, y, edge, red, green, blue, luminance, index: candidates.length });
      if (edge > 0.12) edgeCount++;
    }
  }
  if (!candidates.length && background) {
    for (let y = 0; y < height; y += step) {
      for (let x = 0; x < width; x += step) {
        const offset = (y * width + x) * 4;
        if (pixels[offset + 3] < 24) continue;
        const red = pixels[offset];
        const green = pixels[offset + 1];
        const blue = pixels[offset + 2];
        candidates.push({ x, y, edge: 0, red, green, blue, luminance: luminanceAt(x, y), index: candidates.length });
      }
    }
  }
  if (!candidates.length) throw new Error("No visible pixels found in that image");

  const desired = Math.round(candidates.length * 0.1 + edgeCount * 0.14);
  const activeCount = Math.min(state.count, candidates.length, Math.max(300, desired));
  const uniformCount = Math.max(1, Math.floor(activeCount * 0.7));
  const selected = [];
  const selectedIds = new Set();
  const columns = Math.max(1, Math.ceil(Math.sqrt(uniformCount * width / height)));
  const rows = Math.max(1, Math.ceil(uniformCount / columns));
  const spatialBins = new Map();
  const hashCell = (value, salt) => {
    let hash = Math.imul(value ^ salt, 0x45d9f3b);
    hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b);
    return (hash ^ (hash >>> 16)) >>> 0;
  };
  for (const candidate of candidates) {
    const column = Math.min(columns - 1, Math.floor(candidate.x / width * columns));
    const row = Math.min(rows - 1, Math.floor(candidate.y / height * rows));
    const bin = row * columns + column;
    const cellWidth = width / columns;
    const cellHeight = height / rows;
    const jitterX = (hashCell(bin, 0x9e3779b9) / 4294967296 - 0.5) * 0.9;
    const jitterY = (hashCell(bin, 0x85ebca6b) / 4294967296 - 0.5) * 0.9;
    const targetX = (column + 0.5 + jitterX) * cellWidth;
    const targetY = (row + 0.5 + jitterY) * cellHeight;
    const dx = (candidate.x - targetX) / cellWidth;
    const dy = (candidate.y - targetY) / cellHeight;
    const score = dx * dx + dy * dy - Math.min(candidate.edge, 0.5) * 0.2;
    const previous = spatialBins.get(bin);
    if (!previous || score < previous.score) spatialBins.set(bin, { candidate, score });
  }
  for (const entry of spatialBins.values()) {
    if (selected.length >= uniformCount) break;
    selected.push(entry.candidate);
    selectedIds.add(entry.candidate.index);
  }
  if (selected.length < activeCount) {
    const edgeCandidates = candidates.filter(candidate => candidate.edge > 0.04);
    edgeCandidates.sort((a, b) => b.edge - a.edge);
    for (const candidate of edgeCandidates) {
      if (selectedIds.has(candidate.index)) continue;
      selected.push(candidate);
      selectedIds.add(candidate.index);
      if (selected.length >= activeCount) break;
    }
  }
  for (let i = 0; selected.length < activeCount && i < candidates.length; i++) {
    if (!selectedIds.has(i)) {
      selected.push(candidates[i]);
      selectedIds.add(i);
    }
  }

  const imageScale = Math.min(getFormationWidthLimit() / width, 205 / height);
  const samples = selected.map(point => {
    const color = new THREE.Color().setRGB(
      point.red / 255,
      point.green / 255,
      point.blue / 255,
      THREE.SRGBColorSpace
    );
    return {
      x: (point.x - width / 2) * imageScale,
      y: AIRSPACE.y - (point.y - height / 2) * imageScale,
      z: AIRSPACE.z,
      color
    };
  });
  return recolorFormation(packFormation(samples, activeCount, "Uploaded image", "image"), mode);
}

function generateText() {
  try {
    const formation = textFormation(ui.text.value, ui.textColor.value);
    if (formation) setFormationAsDraft(formation, `Text generated · ${formation.name}`);
  } catch (error) {
    setStatus(error.message || "Text could not be generated");
  }
}

ui.generateText.addEventListener("click", generateText);
ui.text.addEventListener("keydown", event => {
  if (event.key === "Enter") generateText();
});

ui.imageFile.addEventListener("change", () => {
  const file = ui.imageFile.files?.[0];
  if (!file) return;
  const supported = ["image/png", "image/jpeg", "image/webp"];
  const validExtension = /\.(png|jpe?g|webp)$/i.test(file.name);
  if (!supported.includes(file.type) && !validExtension) {
    if (state.imageObjectUrl) URL.revokeObjectURL(state.imageObjectUrl);
    state.imageObjectUrl = null;
    ui.imageFile.value = "";
    ui.generateImage.disabled = true;
    ui.imagePreview.hidden = true;
    ui.uploadLabel.textContent = "Choose PNG, JPG or WEBP";
    setStatus("Choose a PNG, JPG, JPEG or WEBP image");
    return;
  }
  if (state.imageObjectUrl) URL.revokeObjectURL(state.imageObjectUrl);
  state.imageObjectUrl = URL.createObjectURL(file);
  ui.imagePreview.src = state.imageObjectUrl;
  ui.imagePreview.hidden = false;
  ui.uploadLabel.textContent = file.name;
  ui.generateImage.disabled = false;
  setStatus("Image ready · choose a color mode and Generate");
});

ui.generateImage.addEventListener("click", () => {
  if (!ui.imageFile.files?.[0]) {
    setStatus("Choose an image first");
    return;
  }
  const image = new Image();
  image.onload = () => {
    try {
      const formation = imageFormation(image, ui.imageMode.value);
      const modes = { color: "Color", bw: "Black & white", gradient: "Gradient", neon: "Neon" };
      setFormationAsDraft(formation, `Image generated · ${modes[ui.imageMode.value]}`);
    } catch (error) {
      setStatus(error.message || "Image could not be processed");
    }
  };
  image.onerror = () => setStatus("The selected image could not be opened");
  image.src = state.imageObjectUrl;
});

ui.pose.addEventListener("click", preparePose);
ui.showPose.addEventListener("click", showPose);
ui.startShow.addEventListener("click", () => void startCinematicShow());
ui.takeoff.addEventListener("click", () => launch(false));
ui.landing.addEventListener("click", landDrones);
ui.resumeShow.addEventListener("click", resumeCinematicShow);
ui.pauseShow.addEventListener("click", pauseCinematicShow);
ui.exitShow.addEventListener("click", () => {
  stopCinematicShow();
  void exitFullscreen();
});
ui.musicVolume.addEventListener("input", () => {
  audio.volume = Number(ui.musicVolume.value);
});
ui.musicFile.addEventListener("change", () => {
  const file = ui.musicFile.files?.[0];
  if (!file) return;
  const supportedTypes = ["audio/mpeg", "audio/wav", "audio/x-wav", "audio/ogg"];
  const validExtension = /\.(mp3|wav|ogg)$/i.test(file.name);
  if (!supportedTypes.includes(file.type) && !validExtension) {
    ui.musicFile.value = "";
    setStatus("Choose an MP3, WAV or OGG music file");
    return;
  }
  if (state.musicObjectUrl) URL.revokeObjectURL(state.musicObjectUrl);
  state.musicObjectUrl = URL.createObjectURL(file);
  audio.pause();
  audio.src = state.musicObjectUrl;
  audio.load();
  ui.musicName.textContent = file.name;
  ui.musicName.title = file.name;
  setStatus("Music ready · it will play when the show starts");
});

function updateTransition(now) {
  const transition = state.transition;
  if (!transition) return;
  const progress = Math.min(1, (now - transition.startedAt) / transition.duration);
  const positions = droneGeometry.attributes.position.array;
  const colors = droneGeometry.attributes.color.array;
  let arcAmount = transition.kind === "takeoff" ? 36 : transition.kind === "landing" ? 13 : 0;
  if (transition.style === "spiral") arcAmount = 20;
  else if (transition.style === "wave" || transition.style === "bottom-up") arcAmount = Math.max(arcAmount, 12);

  for (let i = 0; i < state.count; i++) {
    const offset = i * 3;
    const delay = transition.delays[i];
    const localProgress = Math.max(0, Math.min(1, (progress - delay) / (1 - delay)));
    const eased = easeInOut(localProgress);
    const arc = Math.sin(Math.PI * eased) * arcAmount;
    positions[offset] = transition.fromPositions[offset] + (transition.toPositions[offset] - transition.fromPositions[offset]) * eased;
    positions[offset + 1] = transition.fromPositions[offset + 1] + (transition.toPositions[offset + 1] - transition.fromPositions[offset + 1]) * eased + arc;
    positions[offset + 2] = transition.fromPositions[offset + 2] + (transition.toPositions[offset + 2] - transition.fromPositions[offset + 2]) * eased;
    colors[offset] = transition.fromColors[offset] + (transition.toColors[offset] - transition.fromColors[offset]) * eased;
    colors[offset + 1] = transition.fromColors[offset + 1] + (transition.toColors[offset + 1] - transition.fromColors[offset + 1]) * eased;
    colors[offset + 2] = transition.fromColors[offset + 2] + (transition.toColors[offset + 2] - transition.fromColors[offset + 2]) * eased;
  }
  droneGeometry.attributes.position.needsUpdate = true;
  droneGeometry.attributes.color.needsUpdate = true;

  if (progress === 1) {
    const complete = transition.onComplete;
    state.transition = null;
    state.activeCount = transition.activeCount;
    complete?.();
  }
}

let frameCount = 0;
let fpsStartedAt = performance.now();
let lowFpsWindows = 0;
let highFpsWindows = 0;
let adaptiveScale = 1;

function measureFrameRate(now) {
  frameCount++;
  const elapsed = now - fpsStartedAt;
  if (elapsed < 1000) return;
  state.fps = Math.round(frameCount * 1000 / elapsed);
  frameCount = 0;
  fpsStartedAt = now;

  if (state.fps < 55) {
    lowFpsWindows++;
    highFpsWindows = 0;
  } else if (state.fps > 75) {
    highFpsWindows++;
    lowFpsWindows = 0;
  } else {
    lowFpsWindows = 0;
    highFpsWindows = 0;
  }

  if (lowFpsWindows >= 2 && adaptiveScale > 0.65) {
    adaptiveScale = Math.max(0.65, adaptiveScale - 0.1);
    renderer.setPixelRatio(targetPixelRatio * adaptiveScale);
    resizeViewport();
    lowFpsWindows = 0;
  } else if (highFpsWindows >= 5 && adaptiveScale < 1) {
    adaptiveScale = Math.min(1, adaptiveScale + 0.1);
    renderer.setPixelRatio(targetPixelRatio * adaptiveScale);
    resizeViewport();
    highFpsWindows = 0;
  }
}

function animate(now) {
  requestAnimationFrame(animate);
  measureFrameRate(now);
  const showTime = getShowTime(now);
  if (state.pausedAt === null) {
    if (!state.cinematic) controls.update();
    updateTransition(showTime);
    updateCinematicCamera(showTime);
    updateCinematicShow(showTime);
    updateMusicLevel(now);
  }
  droneMaterial.uniforms.uTime.value = showTime * 0.001;
  droneMaterial.uniforms.uAudioLevel.value = state.audioLevel;

  if (beaconGeometry && now - lastBeaconUpdate > 150) {
    const colors = beaconGeometry.attributes.color.array;
    for (let i = 0; i < colors.length / 3; i++) {
      animatedBeaconColor.setHSL((now * 0.00008 + i * 0.11) % 1, 0.9, 0.58);
      colors[i * 3] = animatedBeaconColor.r;
      colors[i * 3 + 1] = animatedBeaconColor.g;
      colors[i * 3 + 2] = animatedBeaconColor.b;
    }
    beaconGeometry.attributes.color.needsUpdate = true;
    lastBeaconUpdate = now;
  }
  renderer.render(scene, camera);
}
requestAnimationFrame(animate);

function resizeViewport() {
  const width = host.clientWidth;
  const height = host.clientHeight;
  if (!width || !height) return;
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  renderer.setSize(width, height, false);
  if (droneMaterial) droneMaterial.uniforms.uPixelRatio.value = renderer.getPixelRatio();
}
const resizeObserver = new ResizeObserver(resizeViewport);
resizeObserver.observe(host);
window.addEventListener("resize", resizeViewport);
resizeViewport();

let fullscreenExitTimer = 0;
function showFullscreenExit() {
  if (document.fullscreenElement !== ui.viewport) return;
  ui.viewport.classList.add("fullscreen-controls-visible");
  window.clearTimeout(fullscreenExitTimer);
  fullscreenExitTimer = window.setTimeout(() => {
    ui.viewport.classList.remove("fullscreen-controls-visible");
  }, 1800);
}

async function enterFullscreen() {
  if (document.fullscreenElement === ui.viewport) return true;
  if (!ui.viewport.requestFullscreen) {
    setStatus("Fullscreen is not supported by this browser");
    return false;
  }
  try {
    await ui.viewport.requestFullscreen();
    return true;
  } catch {
    setStatus("Fullscreen could not be started");
    return false;
  }
}

async function exitFullscreen() {
  if (!document.fullscreenElement || !document.exitFullscreen) return;
  try {
    await document.exitFullscreen();
  } catch {
    setStatus("Fullscreen could not be closed");
  }
}

ui.fullscreen.addEventListener("click", enterFullscreen);
ui.exitFullscreen.addEventListener("click", exitFullscreen);
ui.viewport.addEventListener("pointermove", showFullscreenExit);
document.addEventListener("fullscreenchange", () => {
  window.requestAnimationFrame(resizeViewport);
  if (document.fullscreenElement !== ui.viewport) {
    ui.viewport.classList.remove("fullscreen-controls-visible");
    window.clearTimeout(fullscreenExitTimer);
    if (state.cinematic) stopCinematicShow();
  } else {
    showFullscreenExit();
  }
});
document.addEventListener("keydown", event => {
  const editing = event.target instanceof HTMLElement &&
    (event.target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(event.target.tagName));
  if (event.key === "Escape" && document.fullscreenElement === ui.viewport) {
    event.preventDefault();
    exitFullscreen();
  } else if (!editing && event.key.toLowerCase() === "f") {
    event.preventDefault();
    if (document.fullscreenElement === ui.viewport) exitFullscreen();
    else enterFullscreen();
  }
});

createDroneField(state.count);
state.draft = textFormation(ui.text.value, ui.textColor.value);
state.selected = {
  positions: new Float32Array(state.draft.positions),
  colors: new Float32Array(state.draft.colors),
  sourceColors: new Float32Array(state.draft.sourceColors || state.draft.colors),
  activeCount: state.draft.activeCount,
  name: state.draft.name,
  type: state.draft.type
};
state.selectedName = state.selected.name;

window.skypixelStats = () => ({
  fps: state.fps,
  activeDrones: state.activeCount,
  capacity: state.count,
  pixelRatio: renderer.getPixelRatio(),
  transition: state.transition?.kind ?? null,
  showRunning: Boolean(state.cinematic),
  showPaused: state.pausedAt !== null,
  showScene: state.cinematic?.sequence[state.cinematic.sceneIndex]?.label || "Assembly",
  cameraShot: state.cameraShotIndex,
  musicPlaying: !audio.paused,
  musicTime: audio.currentTime,
  audioLevel: Number(state.audioLevel.toFixed(3)),
  fullscreen: document.fullscreenElement === ui.viewport,
  cameraPosition: camera.position.toArray(),
  cameraTarget: controls.target.toArray(),
  airspace: { ...AIRSPACE }
});

window.addEventListener("beforeunload", () => {
  if (state.imageObjectUrl) URL.revokeObjectURL(state.imageObjectUrl);
  if (state.musicObjectUrl) URL.revokeObjectURL(state.musicObjectUrl);
  audio.pause();
  if (audioContext?.state !== "closed") void audioContext?.close();
  resizeObserver.disconnect();
});
