import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

const $ = (selector) => document.querySelector(selector);
const host = $("#threeHost");
const statusText = $("#statusText");
const MAX_DRONES = 30000;
const AIRSPACE = { y: 260, z: -100 };
function getDeviceDroneCapacity() {
  const cores = navigator.hardwareConcurrency || 4;
  const memory = navigator.deviceMemory || 4;
  if (window.matchMedia("(max-width: 760px)").matches || cores <= 4) return 5000;
  if (cores >= 16 && memory >= 8) return 30000;
  if (cores >= 12 && memory >= 8) return 20000;
  if (cores >= 8 && memory >= 4) return 15000;
  if (cores >= 6 && memory >= 4) return 10000;
  return 5000;
}
const ui = {
  app: $("#app"),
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
  stopShow: $("#stopShowButton"),
  takeoff: $("#takeoffButton"),
  landing: $("#landingButton"),
  fullscreen: $("#fullscreenButton"),
  exitFullscreen: $("#fullscreenExitButton"),
  cinematicControls: $("#cinematicControls"),
  resumeShow: $("#resumeShowButton"),
  pauseShow: $("#pauseShowButton"),
  stopCinematic: $("#stopCinematicButton"),
  exitShow: $("#exitShowButton"),
  musicFile: $("#musicFile"),
  musicName: $("#musicName"),
  musicToggle: $("#musicToggleButton"),
  musicVolume: $("#musicVolume"),
  viewport: $("#viewport"),
  introSkip: $("#introSkipButton")
};

const state = {
  count: getDeviceDroneCapacity(),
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
  cameraReturn: null,
  cameraShotIndex: -1,
  nextCameraShotAt: 0,
  audioLevel: 0,
  audioRequestId: 0,
  musicStartPending: false,
  audioBeatSerial: 0,
  lastAudioBeatAt: 0,
  audioEnergy: { low: 0, mid: 0, high: 0, highPeak: 0, beatIntensity: 0, bpm: 0 },
  audioTintStrength: 0,
  bassDropSerial: 0,
  lastBassDropAt: 0,
  lastStrongBeatAt: 0,
  lastBeatFireworkAt: 0,
  lastSparkleAt: 0,
  searchlightPulseAt: 0,
  audioPaletteIndex: 0,
  selectedName: "SKYPIXEL",
  imageObjectUrl: null,
  musicObjectUrl: null,
  intro: null,
  introCameraReturn: null,
  hoverScale: 1,
  fps: 0
};

const audio = new Audio();
audio.loop = false;
audio.volume = Number(ui.musicVolume.value);
let audioContext = null;
let audioAnalyser = null;
let audioSource = null;
let audioSamples = null;
let lastAudioRead = 0;
let previousAudioBands = { low: 0, mid: 0, high: 0, overall: 0 };
let audioEnergyBaseline = 0.035;
let bassEnergyBaseline = 0.025;
let recentBeatTimes = [];
const AUDIO_PALETTE = [0x20e7ff, 0x4288ff, 0x9a63ff, 0xff55ad, 0xff476e, 0xffc857, 0x43f0bc];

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
const cityBuildingBounds = [];
const ROAD_GRID = [-420, -210, 0, 210, 420];
const ROAD_WIDTH = 30;
const ROAD_BUILDING_CLEARANCE = 48;
let beaconGeometry;
let windowInstances;
let windowInstancesCount = 0;
let lastWindowFlickerAt = 0;
const animatedBeaconColor = new THREE.Color();
let lastBeaconUpdate = 0;
const concertSearchlights = [];
const fireworkSlots = [];
let fireworkGeometry;
let fireworkMaterial;
let fireworkAttributes;
let fireworkSerial = 0;
let nextFireworkAt = 0;
let ambientParticleMaterial;
let lastEnvironmentTime = 0;
let lastSignalUpdate = 0;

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

function isRoadCorridor(x, z) {
  return ROAD_GRID.some(coordinate =>
    Math.abs(x - coordinate) < ROAD_BUILDING_CLEARANCE ||
    Math.abs(z - coordinate) < ROAD_BUILDING_CLEARANCE
  );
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
  windowInstances = new THREE.InstancedMesh(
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
    if ((Math.abs(x) < 112 && z < 70) || isRoadCorridor(x, z)) continue;

    const centerY = -62 + height / 2;
    cityBuildingBounds.push({
      minX: x - width / 2,
      maxX: x + width / 2,
      minZ: z - depth / 2,
      maxZ: z + depth / 2,
      roof: centerY + height / 2,
      x,
      z
    });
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
  windowInstancesCount = windowCount;
  windowInstances.instanceMatrix.needsUpdate = true;
  if (windowInstances.instanceColor) {
    windowInstances.instanceColor.setUsage(THREE.DynamicDrawUsage);
    windowInstances.instanceColor.needsUpdate = true;
  }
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
    color: 0x7382a8, transparent: true, opacity: 0.025, depthWrite: false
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

function createRoadNetwork() {
  const roadMaterial = new THREE.MeshStandardMaterial({
    color: 0x101827,
    roughness: 0.62,
    metalness: 0.36,
    emissive: 0x030916,
    emissiveIntensity: 0.24
  });
  const sidewalkMaterial = new THREE.MeshStandardMaterial({
    color: 0x273148,
    roughness: 0.84,
    metalness: 0.12
  });
  const roadLength = 1400;
  const roadSurface = new THREE.PlaneGeometry(ROAD_WIDTH, roadLength);
  const horizontalSurface = new THREE.PlaneGeometry(roadLength, ROAD_WIDTH);
  const roadCenters = ROAD_GRID.filter(coordinate => coordinate !== 0);
  const roadPlanes = [
    new THREE.Mesh(roadSurface, roadMaterial),
    ...roadCenters.map(() => new THREE.Mesh(roadSurface, roadMaterial)),
    ...ROAD_GRID.map(() => new THREE.Mesh(horizontalSurface, roadMaterial))
  ];
  roadPlanes.forEach((plane, index) => {
    plane.rotation.x = -Math.PI / 2;
    plane.position.y = -60.4;
    if (index <= roadCenters.length) {
      plane.position.x = index === 0 ? 0 : roadCenters[index - 1];
    } else {
      plane.position.z = ROAD_GRID[index - roadCenters.length - 1];
    }
    city.add(plane);
  });

  const dummy = new THREE.Object3D();
  const sidewalks = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    sidewalkMaterial,
    ROAD_GRID.length * 4
  );
  let sidewalkIndex = 0;
  ROAD_GRID.forEach(coordinate => {
    [-1, 1].forEach(side => {
      dummy.position.set(coordinate + side * 17.5, -59.9, 0);
      dummy.scale.set(4, 0.55, roadLength);
      dummy.updateMatrix();
      sidewalks.setMatrixAt(sidewalkIndex++, dummy.matrix);
      dummy.position.set(0, -59.9, coordinate + side * 17.5);
      dummy.scale.set(roadLength, 0.55, 4);
      dummy.updateMatrix();
      sidewalks.setMatrixAt(sidewalkIndex++, dummy.matrix);
    });
  });
  sidewalks.instanceMatrix.needsUpdate = true;
  sidewalks.computeBoundingSphere();
  city.add(sidewalks);

  const solidLineMaterial = new THREE.MeshBasicMaterial({
    color: 0xffc762,
    transparent: true,
    opacity: 0.82
  });
  const brokenLineMaterial = new THREE.MeshBasicMaterial({
    color: 0xb9d7ee,
    transparent: true,
    opacity: 0.65
  });
  const crosswalkMaterial = new THREE.MeshBasicMaterial({
    color: 0xd7e9ff,
    transparent: true,
    opacity: 0.75
  });
  const solidLines = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    solidLineMaterial,
    ROAD_GRID.length * 4
  );
  const brokenLines = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    brokenLineMaterial,
    1400
  );
  const crosswalks = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    crosswalkMaterial,
    ROAD_GRID.length * ROAD_GRID.length * 28
  );
  let solidIndex = 0;
  let brokenIndex = 0;
  let crosswalkIndex = 0;
  ROAD_GRID.forEach(coordinate => {
    [-0.65, 0.65].forEach(offset => {
      dummy.position.set(coordinate + offset, -60.28, 0);
      dummy.scale.set(0.28, 0.08, roadLength);
      dummy.updateMatrix();
      solidLines.setMatrixAt(solidIndex++, dummy.matrix);
      dummy.position.set(0, -60.28, coordinate + offset);
      dummy.scale.set(roadLength, 0.08, 0.28);
      dummy.updateMatrix();
      solidLines.setMatrixAt(solidIndex++, dummy.matrix);
    });

    for (let distance = -630; distance <= 630; distance += 28) {
      if (ROAD_GRID.some(other => Math.abs(distance - other) < 20)) continue;
      [-9.2, 9.2].forEach(offset => {
        dummy.position.set(coordinate + offset, -60.27, distance);
        dummy.scale.set(0.2, 0.08, 12);
        dummy.updateMatrix();
        brokenLines.setMatrixAt(brokenIndex++, dummy.matrix);
        dummy.position.set(distance, -60.27, coordinate + offset);
        dummy.scale.set(12, 0.08, 0.2);
        dummy.updateMatrix();
        brokenLines.setMatrixAt(brokenIndex++, dummy.matrix);
      });
    }
  });

  ROAD_GRID.forEach(x => ROAD_GRID.forEach(z => {
    [-1, 1].forEach(side => {
      for (let stripe = 0; stripe < 7; stripe++) {
        const offset = (stripe - 3) * 2.8;
        dummy.position.set(x, -60.26, z + side * 12 + offset);
        dummy.scale.set(ROAD_WIDTH - 6, 0.08, 1.05);
        dummy.updateMatrix();
        crosswalks.setMatrixAt(crosswalkIndex++, dummy.matrix);
        dummy.position.set(x + side * 12 + offset, -60.26, z);
        dummy.scale.set(1.05, 0.08, ROAD_WIDTH - 6);
        dummy.updateMatrix();
        crosswalks.setMatrixAt(crosswalkIndex++, dummy.matrix);
      }
    });
  }));
  solidLines.count = solidIndex;
  brokenLines.count = brokenIndex;
  crosswalks.count = crosswalkIndex;
  [solidLines, brokenLines, crosswalks].forEach(instances => {
    instances.instanceMatrix.needsUpdate = true;
    instances.computeBoundingSphere();
    city.add(instances);
  });

  const lampPositions = [];
  ROAD_GRID.forEach(coordinate => {
    for (let distance = -600; distance <= 600; distance += 180) {
      if (ROAD_GRID.some(other => Math.abs(distance - other) < 48)) continue;
      [-1, 1].forEach(side => {
        lampPositions.push([coordinate + side * 21, distance]);
        lampPositions.push([distance, coordinate + side * 21]);
      });
    }
  });
  const lampPoles = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.42, 0.68, 1, 6),
    new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.72, roughness: 0.34 }),
    lampPositions.length
  );
  const lampGlowPositions = new Float32Array(lampPositions.length * 3);
  lampPositions.forEach(([x, z], index) => {
    dummy.position.set(x, -53.1, z);
    dummy.scale.set(1, 13.8, 1);
    dummy.updateMatrix();
    lampPoles.setMatrixAt(index, dummy.matrix);
    lampGlowPositions.set([x, -46.1, z], index * 3);
  });
  lampPoles.instanceMatrix.needsUpdate = true;
  lampPoles.computeBoundingSphere();
  city.add(lampPoles);
  const lampGlowGeometry = new THREE.BufferGeometry();
  lampGlowGeometry.setAttribute("position", new THREE.BufferAttribute(lampGlowPositions, 3));
  city.add(new THREE.Points(
    lampGlowGeometry,
    new THREE.PointsMaterial({
      color: 0xffd68c,
      size: 4.2,
      transparent: true,
      opacity: 0.86,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    })
  ));
  for (let distance = -400; distance <= 400; distance += 160) {
    const lamp = new THREE.PointLight(0xffc887, 14, 88, 2);
    lamp.position.set(18, -49, distance);
    scene.add(lamp);
  }
}

const trafficSignalLights = [];
const trafficRoutes = [];
const trafficDummy = new THREE.Object3D();
let trafficBodyInstances;
let trafficRoofInstances;
let trafficLightGeometry;
let trafficLightColors;
let trafficSignalGeometry;
let trafficSignalColors;

function getTrafficSignalState(axis, time, offset) {
  const cycle = ((time / 1000 + offset) % 24 + 24) % 24;
  const horizontal = cycle < 9 ? "green" : cycle < 11 ? "yellow" : cycle < 20 ? "red" : "red";
  const vertical = cycle < 11 ? "red" : cycle < 20 ? "green" : "yellow";
  return axis === "horizontal" ? horizontal : vertical;
}

function createTrafficSystem() {
  const signalMap = new Map();
  const signalHeads = [];
  const dummy = new THREE.Object3D();
  const poleInstances = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.42, 0.62, 1, 6),
    new THREE.MeshStandardMaterial({ color: 0x4c5972, metalness: 0.62, roughness: 0.42 }),
    ROAD_GRID.length * ROAD_GRID.length * 2
  );
  const headInstances = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshStandardMaterial({
      color: 0x090d18,
      metalness: 0.2,
      roughness: 0.42,
      emissive: 0x050812,
      emissiveIntensity: 0.4
    }),
    ROAD_GRID.length * ROAD_GRID.length * 2
  );
  let signalIndex = 0;
  ROAD_GRID.forEach(x => ROAD_GRID.forEach(z => {
    const signal = {
      x,
      z,
      offset: ((x + 420) * 0.014 + (z + 420) * 0.009) % 24,
      occupiedBy: null,
      occupiedUntil: 0,
      bulbStart: trafficSignalLights.length
    };
    [
      { axis: "horizontal", x: x + 17, z: z + 15 },
      { axis: "vertical", x: x - 17, z: z - 15 }
    ].forEach(head => {
      dummy.position.set(head.x, -55.4, head.z);
      dummy.scale.set(0.72, 13.2, 0.72);
      dummy.updateMatrix();
      poleInstances.setMatrixAt(signalIndex, dummy.matrix);
      dummy.position.set(head.x, -47.8, head.z);
      dummy.scale.set(2.1, 6.1, 1.65);
      dummy.updateMatrix();
      headInstances.setMatrixAt(signalIndex, dummy.matrix);
      signalHeads.push({ ...head, signal, bulbStart: trafficSignalLights.length });
      [-45.9, -47.8, -49.7].forEach(y => trafficSignalLights.push(head.x, y, head.z));
      signalIndex++;
    });
    signalMap.set(`${x}:${z}`, signal);
  }));
  [poleInstances, headInstances].forEach(instances => {
    instances.instanceMatrix.needsUpdate = true;
    instances.computeBoundingSphere();
    city.add(instances);
  });
  trafficSignalGeometry = new THREE.BufferGeometry();
  trafficSignalGeometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(trafficSignalLights, 3)
  );
  trafficSignalColors = new Float32Array(trafficSignalLights.length);
  trafficSignalGeometry.setAttribute("color", new THREE.BufferAttribute(trafficSignalColors, 3));
  scene.add(new THREE.Points(
    trafficSignalGeometry,
    new THREE.PointsMaterial({
      color: 0xffffff,
      vertexColors: true,
      size: 3.8,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    })
  ));

  const createRoute = (x0, x1, z0, z1) => {
    const vertices = [{ x: x0, z: z0 }, { x: x1, z: z0 }, { x: x1, z: z1 }, { x: x0, z: z1 }];
    const segments = [];
    let length = 0;
    const laneOffset = 4.8;
    const turnRadius = 13;
    const corners = vertices.map((vertex, index) => {
      const previous = vertices[(index + vertices.length - 1) % vertices.length];
      const next = vertices[(index + 1) % vertices.length];
      const incomingLength = Math.hypot(vertex.x - previous.x, vertex.z - previous.z);
      const outgoingLength = Math.hypot(next.x - vertex.x, next.z - vertex.z);
      const incomingX = (vertex.x - previous.x) / incomingLength;
      const incomingZ = (vertex.z - previous.z) / incomingLength;
      const outgoingX = (next.x - vertex.x) / outgoingLength;
      const outgoingZ = (next.z - vertex.z) / outgoingLength;
      const rightIncomingX = -incomingZ;
      const rightIncomingZ = incomingX;
      const rightOutgoingX = -outgoingZ;
      const rightOutgoingZ = outgoingX;
      return {
        entry: {
          x: vertex.x - incomingX * turnRadius + rightIncomingX * laneOffset,
          z: vertex.z - incomingZ * turnRadius + rightIncomingZ * laneOffset
        },
        exit: {
          x: vertex.x + outgoingX * turnRadius + rightOutgoingX * laneOffset,
          z: vertex.z + outgoingZ * turnRadius + rightOutgoingZ * laneOffset
        },
        control: {
          x: vertex.x + (rightIncomingX + rightOutgoingX) * laneOffset,
          z: vertex.z + (rightIncomingZ + rightOutgoingZ) * laneOffset
        },
        signal: signalMap.get(`${vertex.x}:${vertex.z}`)
      };
    });
    const addSegment = (start, end, axis, signal, releasesSignal = false) => {
      const dx = end.x - start.x;
      const dz = end.z - start.z;
      const segmentLength = Math.hypot(dx, dz);
      segments.push({
        fromX: start.x,
        fromZ: start.z,
        toX: end.x,
        toZ: end.z,
        dx: dx / segmentLength,
        dz: dz / segmentLength,
        length: segmentLength,
        endDistance: length + segmentLength,
        axis,
        signal,
        releasesSignal
      });
      length += segmentLength;
    };
    for (let i = 0; i < vertices.length; i++) {
      const nextIndex = (i + 1) % vertices.length;
      const nextCorner = corners[nextIndex];
      const axis = Math.abs(vertices[nextIndex].x - vertices[i].x) > 0 ? "horizontal" : "vertical";
      addSegment(corners[i].exit, nextCorner.entry, axis, nextCorner.signal);
      const corner = nextCorner;
      const previousPoint = corner.entry;
      const arcSteps = 4;
      for (let step = 1; step <= arcSteps; step++) {
        const t = step / arcSteps;
        const inverse = 1 - t;
        const point = {
          x: inverse * inverse * corner.entry.x +
            2 * inverse * t * corner.control.x + t * t * corner.exit.x,
          z: inverse * inverse * corner.entry.z +
            2 * inverse * t * corner.control.z + t * t * corner.exit.z
        };
        const arcStart = step === 1 ? previousPoint : segments[segments.length - 1];
        const start = step === 1
          ? arcStart
          : { x: arcStart.toX, z: arcStart.toZ };
        addSegment(start, point, axis, corner.signal, step === arcSteps);
      }
    }
    return { segments, length, vehicles: [] };
  };

  ROAD_GRID.slice(0, -1).forEach((x0, column) => {
    ROAD_GRID.slice(0, -1).forEach((z0, row) => {
      const x1 = ROAD_GRID[column + 1];
      const z1 = ROAD_GRID[row + 1];
      trafficRoutes.push(createRoute(x0, x1, z0, z1));
    });
  });

  const vehicleTypes = [
    { name: "car", width: 3.6, height: 1.7, length: 6.8 },
    { name: "taxi", width: 3.8, height: 1.8, length: 7.1 },
    { name: "delivery", width: 4.3, height: 2.6, length: 8.6 },
    { name: "bus", width: 6.2, height: 3.3, length: 13.5 }
  ];
  const bodyPalette = [0x398bd1, 0xe7edf5, 0x941f42, 0x48a99b, 0x454a59, 0xd87e3f];
  trafficRoutes.vehicles = [];
  trafficRoutes.forEach((route, routeIndex) => {
    for (let vehicleIndex = 0; vehicleIndex < 2; vehicleIndex++) {
      const type = vehicleIndex === 1 && routeIndex % 4 === 0
        ? vehicleTypes[3]
        : vehicleIndex === 0 && routeIndex % 3 === 0
          ? vehicleTypes[1]
          : vehicleIndex === 0 && routeIndex % 5 === 0
            ? vehicleTypes[2]
            : vehicleTypes[0];
      const vehicle = {
        route,
        type,
        distance: route.length * (vehicleIndex / 2) + (routeIndex * 17) % 60,
        speed: 9 + Math.random() * 5,
        bodyColor: type.name === "taxi" ? 0xe9b933 :
          type.name === "delivery" ? 0xe4e9f2 :
            type.name === "bus" ? 0x2a728f :
              bodyPalette[Math.floor(Math.random() * bodyPalette.length)],
        roofColor: type.name === "taxi" ? 0xffd45e :
          type.name === "delivery" ? 0x60758e :
            type.name === "bus" ? 0x8eddf0 : 0x111827,
        segment: 0,
        x: 0,
        z: 0,
        heading: 0,
        braking: false,
        turnSignal: false
      };
      route.vehicles.push(vehicle);
      trafficRoutes.vehicles.push(vehicle);
    }
  });

  const vehicleCount = trafficRoutes.vehicles.length;
  const vehicleGeometry = new THREE.BoxGeometry(1, 1, 1);
  trafficBodyInstances = new THREE.InstancedMesh(
    vehicleGeometry,
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      metalness: 0.36,
      roughness: 0.3,
      emissive: 0x06080d,
      emissiveIntensity: 0.5
    }),
    vehicleCount
  );
  trafficRoofInstances = new THREE.InstancedMesh(
    vehicleGeometry,
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      metalness: 0.22,
      roughness: 0.38,
      emissive: 0x020407,
      emissiveIntensity: 0.4
    }),
    vehicleCount
  );
  trafficLightGeometry = new THREE.BufferGeometry();
  const vehicleLightPositions = new Float32Array(vehicleCount * 8 * 3);
  trafficLightColors = new Float32Array(vehicleLightPositions.length);
  trafficLightGeometry.setAttribute("position", new THREE.BufferAttribute(vehicleLightPositions, 3));
  trafficLightGeometry.setAttribute("color", new THREE.BufferAttribute(trafficLightColors, 3));
  const lightPoints = new THREE.Points(
    trafficLightGeometry,
    new THREE.PointsMaterial({
      color: 0xffffff,
      vertexColors: true,
      size: 3.1,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    })
  );
  scene.add(trafficBodyInstances, trafficRoofInstances, lightPoints);
  trafficBodyInstances.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  trafficRoofInstances.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  trafficBodyInstances.frustumCulled = false;
  trafficRoofInstances.frustumCulled = false;
  trafficRoutes.vehicles.forEach((vehicle, index) => {
    trafficBodyInstances.setColorAt(index, new THREE.Color(vehicle.bodyColor));
    trafficRoofInstances.setColorAt(index, new THREE.Color(vehicle.roofColor));
  });
  trafficBodyInstances.instanceColor.needsUpdate = true;
  trafficRoofInstances.instanceColor.needsUpdate = true;

  updateTrafficSignals(0, signalHeads);
  trafficRoutes.signalHeads = signalHeads;
}

function updateTrafficSignals(time, signalHeads = trafficRoutes.signalHeads || []) {
  let colorIndex = 0;
  signalHeads.forEach(head => {
    const signalState = getTrafficSignalState(head.axis, time, head.signal.offset);
    const colors = [
      signalState === "red" ? [1, 0.04, 0.025] : [0.11, 0.025, 0.025],
      signalState === "yellow" ? [1, 0.55, 0.035] : [0.12, 0.07, 0.02],
      signalState === "green" ? [0.04, 1, 0.25] : [0.02, 0.1, 0.045]
    ];
    colors.forEach(color => {
      trafficSignalColors[colorIndex++] = color[0];
      trafficSignalColors[colorIndex++] = color[1];
      trafficSignalColors[colorIndex++] = color[2];
    });
  });
  if (trafficSignalGeometry) trafficSignalGeometry.attributes.color.needsUpdate = true;
}

function updateTraffic(time, deltaSeconds) {
  if (!trafficBodyInstances || !trafficRoutes.vehicles) return;
  const dummy = trafficDummy;
  const positions = trafficLightGeometry.attributes.position.array;
  const lightColors = trafficLightGeometry.attributes.color.array;
  trafficRoutes.vehicles.forEach((vehicle, vehicleIndex) => {
    const route = vehicle.route;
    let segmentIndex = route.segments.findIndex(segment => vehicle.distance < segment.endDistance);
    if (segmentIndex < 0) segmentIndex = route.segments.length - 1;
    let segment = route.segments[segmentIndex];
    let distanceToEnd = segment.endDistance - vehicle.distance;
    let allowedToProceed = true;
    if (segment.signal) {
      const signal = segment.signal;
      if (signal.occupiedUntil <= time) {
        signal.occupiedBy = null;
        signal.occupiedUntil = 0;
      }
      if (signal.occupiedBy === vehicle) {
        allowedToProceed = true;
      } else if (signal.occupiedUntil > time) {
        allowedToProceed = false;
      } else {
        const signalState = getTrafficSignalState(segment.axis, time, signal.offset);
        allowedToProceed = signalState === "green" || (signalState === "yellow" && distanceToEnd < 14);
        if (allowedToProceed && distanceToEnd < 24) {
          signal.occupiedBy = vehicle;
          signal.occupiedUntil = time + 8000;
        }
      }
    }
    let targetSpeed = vehicle.speed;
    if (!allowedToProceed) {
      targetSpeed = distanceToEnd > 36 ? vehicle.speed : distanceToEnd > 11
        ? vehicle.speed * (distanceToEnd - 11) / 25
        : 0;
    }
    const routeVehicles = route.vehicles;
    routeVehicles.forEach(other => {
      if (other === vehicle) return;
      const gap = (other.distance - vehicle.distance + route.length) % route.length;
      if (gap > 0 && gap < 28) {
        targetSpeed = Math.min(targetSpeed, Math.max(0, (gap - 8) * 0.65));
      }
    });
    vehicle.braking = targetSpeed < vehicle.speed * 0.48;
    vehicle.currentSpeed = targetSpeed;
    if (segment.releasesSignal && segment.signal?.occupiedBy === vehicle &&
      distanceToEnd <= targetSpeed * deltaSeconds) {
      segment.signal.occupiedBy = null;
      segment.signal.occupiedUntil = time + 1200;
    }
    vehicle.distance = (vehicle.distance + targetSpeed * deltaSeconds) % route.length;
    segmentIndex = route.segments.findIndex(candidate => vehicle.distance < candidate.endDistance);
    if (segmentIndex < 0) segmentIndex = route.segments.length - 1;
    segment = route.segments[segmentIndex];
    const segmentStart = segment.endDistance - segment.length;
    const along = THREE.MathUtils.clamp((vehicle.distance - segmentStart) / segment.length, 0, 1);
    vehicle.x = THREE.MathUtils.lerp(segment.fromX, segment.toX, along);
    vehicle.z = THREE.MathUtils.lerp(segment.fromZ, segment.toZ, along);
    const targetHeading = Math.atan2(segment.dx, segment.dz);
    let headingDelta = ((targetHeading - vehicle.heading + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    vehicle.heading += headingDelta * Math.min(1, deltaSeconds * 3.8);
    const { width, height, length } = vehicle.type;
    dummy.position.set(vehicle.x, -60.3 + height / 2, vehicle.z);
    dummy.rotation.set(0, vehicle.heading, 0);
    dummy.scale.set(width, height, length);
    dummy.updateMatrix();
    trafficBodyInstances.setMatrixAt(vehicleIndex, dummy.matrix);
    dummy.position.y = -60.3 + height * 0.88;
    dummy.scale.set(width * 0.72, height * 0.36, length * 0.62);
    dummy.updateMatrix();
    trafficRoofInstances.setMatrixAt(vehicleIndex, dummy.matrix);

    const cos = Math.cos(vehicle.heading);
    const sin = Math.sin(vehicle.heading);
    const rightX = cos;
    const rightZ = -sin;
    const frontX = sin;
    const frontZ = cos;
    const halfLength = length * 0.43;
    const sideOffset = width * 0.34;
    const y = -60.3 + height * 0.84;
    const lightBase = vehicleIndex * 24;
    const lightOffsets = [
      [frontX * halfLength + rightX * sideOffset, frontZ * halfLength + rightZ * sideOffset],
      [frontX * halfLength - rightX * sideOffset, frontZ * halfLength - rightZ * sideOffset],
      [-frontX * halfLength + rightX * sideOffset, -frontZ * halfLength + rightZ * sideOffset],
      [-frontX * halfLength - rightX * sideOffset, -frontZ * halfLength - rightZ * sideOffset],
      [frontX * halfLength + rightX * sideOffset, frontZ * halfLength + rightZ * sideOffset],
      [frontX * halfLength - rightX * sideOffset, frontZ * halfLength - rightZ * sideOffset],
      [-frontX * halfLength + rightX * sideOffset, -frontZ * halfLength + rightZ * sideOffset],
      [-frontX * halfLength - rightX * sideOffset, -frontZ * halfLength - rightZ * sideOffset]
    ];
    const nextDistance = segment.endDistance - vehicle.distance;
    vehicle.turnSignal = nextDistance < 24;
    lightOffsets.forEach(([xOffset, zOffset], lightIndex) => {
      positions[lightBase + lightIndex * 3] = vehicle.x + xOffset;
      positions[lightBase + lightIndex * 3 + 1] = y;
      positions[lightBase + lightIndex * 3 + 2] = vehicle.z + zOffset;
      const colorOffset = lightBase + lightIndex * 3;
      let color;
      if (lightIndex < 2) color = vehicle.type.name === "taxi" ? [1, 0.72, 0.24] : [0.78, 0.9, 1];
      else if (lightIndex < 4) color = vehicle.braking ? [1, 0.055, 0.025] : [0.58, 0.025, 0.035];
      else color = vehicle.turnSignal && Math.sin(time * 0.012 + vehicleIndex) > 0
        ? [1, 0.42, 0.035]
        : [0.1, 0.06, 0.02];
      lightColors[colorOffset] = color[0];
      lightColors[colorOffset + 1] = color[1];
      lightColors[colorOffset + 2] = color[2];
    });
  });
  trafficBodyInstances.instanceMatrix.needsUpdate = true;
  trafficRoofInstances.instanceMatrix.needsUpdate = true;
  trafficLightGeometry.attributes.position.needsUpdate = true;
  trafficLightGeometry.attributes.color.needsUpdate = true;
  if (time - lastSignalUpdate > 220) {
    updateTrafficSignals(time);
    lastSignalUpdate = time;
  }
}

function createConcertSearchlights() {
  const colors = [0x258cff, 0x15d7ff, 0x895cff, 0xff4faa, 0xc5eaff, 0x4a6dff, 0x31ffe1, 0xe9a5ff];
  const buildings = cityBuildingBounds
    .filter(building => building.roof > 4)
    .sort((a, b) => b.roof - a.roof);
  const count = Math.min(8, buildings.length);
  const beamHeight = 620;
  const beamGeometry = new THREE.ConeGeometry(1, 1, 18, 1, true);
  for (let i = 0; i < count; i++) {
    const building = buildings[Math.floor((i + 0.5) * buildings.length / count)];
    const source = new THREE.Vector3(building.x, building.roof + 2, building.z);
    const color = new THREE.Color(colors[i % colors.length]);
    const spotlight = new THREE.SpotLight(color, 34, 900, 0.28, 0.72, 1.4);
    spotlight.position.copy(source);
    spotlight.castShadow = false;
    scene.add(spotlight, spotlight.target);
    const beam = new THREE.Mesh(
      beamGeometry,
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.045,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide
      })
    );
    beam.scale.set(48, beamHeight, 48);
    beam.renderOrder = 1;
    scene.add(beam);
    const outward = new THREE.Vector3(source.x, 0, source.z - AIRSPACE.z);
    if (outward.lengthSq() < 1) outward.set(1, 0, 0);
    outward.normalize();
    concertSearchlights.push({
      source,
      outward,
      spotlight,
      beam,
      phase: i * 1.73,
      color,
      height: beamHeight
    });
  }
}

function updateConcertSearchlights(time) {
  const up = new THREE.Vector3(0, 1, 0);
  concertSearchlights.forEach(light => {
    const phase = time * 0.00019 + light.phase;
    const sweep = Math.sin(phase) * 0.38;
    const direction = new THREE.Vector3(
      light.outward.x * 0.58 - light.outward.z * sweep,
      0.82 + Math.sin(phase * 0.7) * 0.08,
      light.outward.z * 0.58 + light.outward.x * sweep
    ).normalize();
    light.spotlight.target.position.copy(light.source).addScaledVector(direction, light.height);
    light.spotlight.target.updateMatrixWorld();
    light.beam.position.copy(light.source).addScaledVector(direction, light.height * 0.5);
    light.beam.quaternion.setFromUnitVectors(up, direction.clone().negate());
    const dropAge = (time - state.searchlightPulseAt) / 1000;
    const dropPulse = dropAge >= 0 && dropAge < 1.4
      ? Math.sin(Math.PI * dropAge / 1.4) * (1 - dropAge / 1.4)
      : 0;
    const pulse = 0.86 + Math.sin(phase * 1.2) * 0.14;
    light.spotlight.intensity = 30 * pulse + dropPulse * 72;
    light.beam.material.opacity = 0.12 * pulse + dropPulse * 0.3;
  });
}

function createAtmosphericParticles() {
  const count = 520;
  const positions = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const phases = new Float32Array(count);
  const speeds = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    positions[i * 3] = (Math.random() - 0.5) * 1120;
    positions[i * 3 + 1] = -48 + Math.random() * 245;
    positions[i * 3 + 2] = (Math.random() - 0.5) * 950;
    sizes[i] = 0.8 + Math.random() * 1.3;
    phases[i] = Math.random() * 120;
    speeds[i] = 0.8 + Math.random() * 2;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
  geometry.setAttribute("aPhase", new THREE.BufferAttribute(phases, 1));
  geometry.setAttribute("aSpeed", new THREE.BufferAttribute(speeds, 1));
  ambientParticleMaterial = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: renderer.getPixelRatio() }
    },
    vertexShader: `
      attribute float aSize;
      attribute float aPhase;
      attribute float aSpeed;
      uniform float uTime;
      uniform float uPixelRatio;
      varying float vAlpha;
      void main() {
        vec3 p = position;
        p.y += mod(uTime * aSpeed + aPhase, 64.0) - 32.0;
        p.x += sin(uTime * 0.18 + aPhase) * 1.6;
        vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        gl_PointSize = clamp(aSize * uPixelRatio * (360.0 / max(30.0, -mvPosition.z)), 1.0, 5.0);
        vAlpha = 0.28 + 0.22 * sin(uTime * 0.8 + aPhase);
      }
    `,
    fragmentShader: `
      varying float vAlpha;
      void main() {
        float distanceFromCenter = length(gl_PointCoord - vec2(0.5));
        float glow = 1.0 - smoothstep(0.04, 0.5, distanceFromCenter);
        gl_FragColor = vec4(0.43, 0.76, 1.0, vAlpha * glow);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `
  });
  const particles = new THREE.Points(geometry, ambientParticleMaterial);
  particles.frustumCulled = false;
  scene.add(particles);
}

function createFireworkSystem() {
  const slotCount = 8;
  const particlesPerFirework = 128;
  const total = slotCount * particlesPerFirework;
  const positions = new Float32Array(total * 3);
  const colors = new Float32Array(total * 3);
  const opacity = new Float32Array(total);
  const sizes = new Float32Array(total);
  fireworkGeometry = new THREE.BufferGeometry();
  fireworkGeometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  fireworkGeometry.setAttribute("aColor", new THREE.BufferAttribute(colors, 3));
  fireworkGeometry.setAttribute("aOpacity", new THREE.BufferAttribute(opacity, 1));
  fireworkGeometry.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
  fireworkAttributes = { positions, colors, opacity, sizes, particlesPerFirework };
  fireworkMaterial = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uPixelRatio: { value: renderer.getPixelRatio() } },
    vertexShader: `
      attribute vec3 aColor;
      attribute float aOpacity;
      attribute float aSize;
      uniform float uPixelRatio;
      varying vec3 vColor;
      varying float vOpacity;
      void main() {
        vColor = aColor;
        vOpacity = aOpacity;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        gl_PointSize = clamp(aSize * uPixelRatio * (520.0 / max(24.0, -mvPosition.z)), 2.0, 18.0);
      }
    `,
    fragmentShader: `
      varying vec3 vColor;
      varying float vOpacity;
      void main() {
        float distanceFromCenter = length(gl_PointCoord - vec2(0.5));
        float glow = 1.0 - smoothstep(0.02, 0.5, distanceFromCenter);
        gl_FragColor = vec4(vColor, vOpacity * glow);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `
  });
  const particles = new THREE.Points(fireworkGeometry, fireworkMaterial);
  particles.frustumCulled = false;
  scene.add(particles);
  for (let i = 0; i < slotCount; i++) {
    fireworkSlots.push({ active: false, particles: [] });
  }
}

function spawnFirework(colorValue, large = false, immediate = false, sparkle = false) {
  const slot = fireworkSlots.find(candidate => !candidate.active);
  if (!slot) return false;
  const styles = ["burst", "starburst", "ring", "cascade", "golden", "multicolor", "ground", "distant"];
  const style = styles[fireworkSerial++ % styles.length];
  const palette = [0xff4a75, 0x36dfff, 0x8c65ff, 0xffc957, 0x54f0a3, 0xf6e8ff];
  const chosenColor = colorValue ? new THREE.Color(colorValue) : new THREE.Color(palette[Math.floor(Math.random() * palette.length)]);
  const side = Math.random() < 0.5 ? -1 : 1;
  camera.updateMatrixWorld();
  const cameraRight = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
  cameraRight.y = 0;
  if (cameraRight.lengthSq() < 0.01) cameraRight.set(1, 0, 0);
  cameraRight.normalize();
  const lateralDistance = 320 + Math.random() * 70;
  const origin = new THREE.Vector3(
    cameraRight.x * side * lateralDistance,
    -57,
    AIRSPACE.z + cameraRight.z * side * lateralDistance
  );
  const isGround = style === "ground";
  const apex = new THREE.Vector3(
    origin.x + cameraRight.x * side * 22,
    isGround ? -12 : 325 + Math.random() * 75,
    origin.z + cameraRight.z * side * 22
  );
  const launchDuration = isGround ? 0.55 : 1.35 + Math.random() * 0.35;
  const particleCount = fireworkAttributes.particlesPerFirework - 8;
  slot.active = true;
  slot.style = style;
  slot.startedAt = getShowTime() - (immediate ? launchDuration * 1000 : 0);
  slot.launchDuration = launchDuration;
  slot.origin = origin;
  slot.apex = apex;
  slot.explodeAt = null;
  slot.particles = [];
  slot.large = large;
  slot.maxLife = sparkle ? 1.2 : 4.1;
  slot.baseIndex = fireworkSlots.indexOf(slot) * fireworkAttributes.particlesPerFirework;
  for (let i = 0; i < particleCount; i++) {
    const angle = Math.random() * Math.PI * 2;
    const elevation = Math.acos(2 * Math.random() - 1);
    const speed = sparkle
      ? 12 + Math.random() * 15
      : (large ? 42 : 30) + Math.random() * (large ? 55 : 42);
    let vx = Math.sin(elevation) * Math.cos(angle) * speed;
    let vy = Math.cos(elevation) * speed;
    let vz = Math.sin(elevation) * Math.sin(angle) * speed;
    if (style === "ring") {
      vx = Math.cos(angle) * speed;
      vy = (Math.random() - 0.5) * 7;
      vz = Math.sin(angle) * speed;
    } else if (style === "cascade") {
      vy = 8 + Math.random() * 28;
    } else if (style === "starburst") {
      const spikes = 8;
      const spikeAngle = Math.round(angle / (Math.PI * 2) * spikes) / spikes * Math.PI * 2;
      vx = Math.sin(elevation) * Math.cos(spikeAngle) * speed;
      vz = Math.sin(elevation) * Math.sin(spikeAngle) * speed;
    }
    let particleColor = chosenColor;
    if (style === "golden" || style === "cascade") particleColor = new THREE.Color(0xffc34f);
    if (style === "multicolor") particleColor = new THREE.Color(palette[Math.floor(Math.random() * palette.length)]);
    if (style === "starburst" && i % 8 === 0) particleColor = new THREE.Color(0xffffff);
    slot.particles.push({
      vx,
      vy,
      vz,
      life: sparkle ? 0.65 + Math.random() * 0.55 : 1.7 + Math.random() * 1.7,
      size: sparkle ? 0.8 + Math.random() * 0.8 : (large ? 2.8 : 2.1) + Math.random() * (large ? 2.5 : 1.6),
      color: particleColor,
      gravity: style === "cascade" ? 25 : 17
    });
  }
  const positions = fireworkAttributes.positions;
  const opacity = fireworkAttributes.opacity;
  for (let i = 0; i < fireworkAttributes.particlesPerFirework; i++) {
    opacity[slot.baseIndex + i] = 0;
    positions[(slot.baseIndex + i) * 3 + 1] = -10000;
  }
  return true;
}

function updateFireworks(time) {
  if (!fireworkAttributes) return;
  if (!nextFireworkAt) nextFireworkAt = time + 1700;
  if (time >= nextFireworkAt) {
    spawnFirework();
    nextFireworkAt = time + (7800 + Math.random() * 5200);
  }
  const { positions, colors, opacity, sizes, particlesPerFirework } = fireworkAttributes;
  fireworkSlots.forEach(slot => {
    if (!slot.active) return;
    const age = Math.max(0, (time - slot.startedAt) / 1000);
    const base = slot.baseIndex;
    if (age < slot.launchDuration) {
      const progress = age / slot.launchDuration;
      for (let trail = 0; trail < 8; trail++) {
        const trailProgress = Math.max(0, progress - trail * 0.045);
        const index = base + trail;
        positions[index * 3] = THREE.MathUtils.lerp(slot.origin.x, slot.apex.x, trailProgress);
        positions[index * 3 + 1] = THREE.MathUtils.lerp(slot.origin.y, slot.apex.y, trailProgress);
        positions[index * 3 + 2] = THREE.MathUtils.lerp(slot.origin.z, slot.apex.z, trailProgress);
        colors[index * 3] = 1;
        colors[index * 3 + 1] = 0.8;
        colors[index * 3 + 2] = 0.42;
        opacity[index] = (1 - trail / 8) * (0.7 + Math.sin(time * 0.02) * 0.16);
        sizes[index] = 3.2 - trail * 0.18;
      }
      return;
    }
    if (slot.explodeAt === null) slot.explodeAt = slot.startedAt + slot.launchDuration * 1000;
    const burstAge = Math.max(0, (time - slot.explodeAt) / 1000);
    if (burstAge > slot.maxLife) {
      slot.active = false;
      for (let i = 0; i < particlesPerFirework; i++) opacity[base + i] = 0;
      return;
    }
    for (let i = 0; i < slot.particles.length; i++) {
      const particle = slot.particles[i];
      const index = base + i + 8;
      const particleAge = burstAge;
      const fade = Math.max(0, 1 - particleAge / particle.life);
      positions[index * 3] = slot.apex.x + particle.vx * particleAge;
      positions[index * 3 + 1] = slot.apex.y + particle.vy * particleAge -
        0.5 * particle.gravity * particleAge * particleAge;
      positions[index * 3 + 2] = slot.apex.z + particle.vz * particleAge;
      colors[index * 3] = particle.color.r;
      colors[index * 3 + 1] = particle.color.g;
      colors[index * 3 + 2] = particle.color.b;
      opacity[index] = fade * Math.min(1, particleAge * 6);
      sizes[index] = particle.size * (slot.style === "distant" ? 0.65 : 1);
    }
  });
  fireworkGeometry.attributes.position.needsUpdate = true;
  fireworkGeometry.attributes.aColor.needsUpdate = true;
  fireworkGeometry.attributes.aOpacity.needsUpdate = true;
  fireworkGeometry.attributes.aSize.needsUpdate = true;
}

function getCurrentFormationColor() {
  if (droneGeometry && state.activeCount > 0) {
    const colors = droneGeometry.attributes.color.array;
    return new THREE.Color(colors[0], colors[1], colors[2]);
  }
  return new THREE.Color(0x27dfff);
}

function updateAnimatedWindows(time) {
  if (!windowInstances || !windowInstancesCount || time - lastWindowFlickerAt < 360) return;
  const palette = [0xffc96e, 0x78d8ff, 0xb7e6ff, 0x9d8aff, 0x25314b];
  const color = new THREE.Color();
  const changes = Math.min(28, windowInstancesCount);
  for (let i = 0; i < changes; i++) {
    const index = Math.floor(Math.random() * windowInstancesCount);
    color.setHex(palette[Math.floor(Math.random() * palette.length)]);
    windowInstances.setColorAt(index, color);
  }
  if (windowInstances.instanceColor) windowInstances.instanceColor.needsUpdate = true;
  lastWindowFlickerAt = time;
}

function updateCityEnvironment(time) {
  const deltaSeconds = lastEnvironmentTime
    ? THREE.MathUtils.clamp((time - lastEnvironmentTime) / 1000, 0, 0.05)
    : 0.016;
  lastEnvironmentTime = time;
  updateTraffic(time, deltaSeconds);
  updateConcertSearchlights(time);
  updateFireworks(time);
  updateAnimatedWindows(time);
  if (ambientParticleMaterial) {
    ambientParticleMaterial.uniforms.uTime.value = (time % 120000) * 0.001;
    ambientParticleMaterial.uniforms.uPixelRatio.value = renderer.getPixelRatio();
  }
  if (fireworkMaterial) fireworkMaterial.uniforms.uPixelRatio.value = renderer.getPixelRatio();
  if (beaconGeometry && time - lastBeaconUpdate > 150) {
    const colors = beaconGeometry.attributes.color.array;
    for (let i = 0; i < colors.length / 3; i++) {
      animatedBeaconColor.setHSL((time * 0.00008 + i * 0.11) % 1, 0.9, 0.58);
      colors[i * 3] = animatedBeaconColor.r;
      colors[i * 3 + 1] = animatedBeaconColor.g;
      colors[i * 3 + 2] = animatedBeaconColor.b;
    }
    beaconGeometry.attributes.color.needsUpdate = true;
    lastBeaconUpdate = time;
  }
}

createStars();
createCity();
createRoadNetwork();
createTrafficSystem();
createConcertSearchlights();
createAtmosphericParticles();
createFireworkSystem();

let droneGeometry;
let drones;
let droneColors;
let droneMaterial;
let droneBasePositions;
let dronePositionAttribute;
let droneHoverPhase;
let droneHoverFrequency;
let droneHoverAmplitude;
let droneHoverHorizontalAmplitude;
let droneHoverStabilization;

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

function getFormationHoverScale(positions, activeCount) {
  if (!activeCount) return state.hoverScale;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < activeCount; i++) {
    const offset = i * 3;
    minX = Math.min(minX, positions[offset]);
    maxX = Math.max(maxX, positions[offset]);
    minY = Math.min(minY, positions[offset + 1]);
    maxY = Math.max(maxY, positions[offset + 1]);
  }
  const span = Math.max(maxX - minX, maxY - minY);
  return THREE.MathUtils.clamp(0.95 + span / 900, 0.95, 1.35);
}

function createDroneField(count) {
  droneBasePositions = createHomePositions(count);
  const renderedPositions = new Float32Array(droneBasePositions);
  droneColors = new Float32Array(count * 3);
  droneHoverPhase = new Float32Array(count);
  droneHoverFrequency = new Float32Array(count);
  droneHoverAmplitude = new Float32Array(count);
  droneHoverHorizontalAmplitude = new Float32Array(count);
  droneHoverStabilization = new Float32Array(count);
  const lightIntensity = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    droneHoverPhase[i] = Math.random() * Math.PI * 2;
    droneHoverFrequency[i] = 0.85 + Math.random() * 0.55;
    droneHoverAmplitude[i] = 0.42 + Math.random() * 0.38;
    droneHoverHorizontalAmplitude[i] = 0.08 + Math.random() * 0.1;
    droneHoverStabilization[i] = 0.82 + Math.random() * 0.18;
    lightIntensity[i] = 0.7 + Math.random() * 0.3;
  }
  droneGeometry = new THREE.BufferGeometry();
  dronePositionAttribute = new THREE.BufferAttribute(renderedPositions, 3);
  dronePositionAttribute.setUsage(THREE.DynamicDrawUsage);
  droneGeometry.setAttribute("position", dronePositionAttribute);
  droneGeometry.setAttribute("color", new THREE.BufferAttribute(droneColors, 3));
  droneGeometry.setAttribute("aLightIntensity", new THREE.BufferAttribute(lightIntensity, 1));
  droneMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uPixelRatio: { value: renderer.getPixelRatio() },
      uAudioLevel: { value: 0 },
      uAudioTint: { value: new THREE.Color(0x20e7ff) },
      uAudioTintStrength: { value: 0 }
    },
    vertexShader: `
      attribute vec3 color;
      attribute float aLightIntensity;
      uniform float uPixelRatio;
      varying vec3 vColor;
      varying float vLight;
      void main() {
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        gl_PointSize = clamp((2.8 + aLightIntensity * 0.55) * (400.0 / max(1.0, -mvPosition.z)) * uPixelRatio, 1.8 * uPixelRatio, 8.5 * uPixelRatio);
        vColor = color;
        vLight = aLightIntensity;
      }
    `,
    fragmentShader: `
      uniform float uAudioLevel;
      uniform vec3 uAudioTint;
      uniform float uAudioTintStrength;
      varying vec3 vColor;
      varying float vLight;
      void main() {
        float radius = length(gl_PointCoord - vec2(0.5)) * 2.0;
        float core = 1.0 - smoothstep(0.08, 0.42, radius);
        float glow = 1.0 - smoothstep(0.25, 1.0, radius);
        float brightness = 0.88 + vLight * 0.16 + uAudioLevel * 0.2;
        float alpha = (core * 0.78 + glow * 0.32) * brightness;
        vec3 syncedColor = mix(vColor, uAudioTint, uAudioTintStrength * 0.38);
        if (alpha < 0.02) discard;
        gl_FragColor = vec4(syncedColor * brightness, alpha);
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
  const delayedStyles = ["bottom-up", "top-down", "left-right", "right-left", "wave", "spiral", "explosion", "center-out"];
  if (!delayedStyles.includes(style)) return delays;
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
    } else if (style === "top-down") {
      delays[i] = ((maxY - y) / Math.max(1, maxY - minY)) * 0.3;
    } else if (style === "left-right") {
      delays[i] = ((x - minX) / Math.max(1, maxX - minX)) * 0.3;
    } else if (style === "right-left") {
      delays[i] = ((maxX - x) / Math.max(1, maxX - minX)) * 0.3;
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
  const currentColors = droneGeometry.attributes.color.array;
  if (activeCount) state.hoverScale = getFormationHoverScale(positions, activeCount);
  state.transition = {
    fromPositions: new Float32Array(droneBasePositions),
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

function createChoreographyPositions(formation, mode) {
  const positions = new Float32Array(formation.positions);
  const center = getFormationCenter(formation);
  const radius = Math.max(70, Math.min(230, getFormationWidthLimit() * 0.58));
  const count = formation.activeCount;
  for (let i = 0; i < count; i++) {
    const offset = i * 3;
    const x = formation.positions[offset];
    const y = formation.positions[offset + 1];
    const z = formation.positions[offset + 2];
    const progress = i / Math.max(1, count - 1);
    const angle = progress * Math.PI * 2;
    const goldenAngle = i * 2.399963229728653;
    const distance = radius * (0.32 + (i % 97) / 97 * 0.68);

    if (mode === "center-expansion") {
      positions[offset] = center.x + (x - center.x) * 1.65;
      positions[offset + 1] = center.y + (y - center.y) * 1.65;
      positions[offset + 2] = z + Math.sin(goldenAngle) * 24;
    } else if (mode === "circle" || mode === "orbit") {
      positions[offset] = center.x + Math.cos(angle) * radius;
      positions[offset + 1] = center.y + Math.sin(angle * 2) * radius * 0.22;
      positions[offset + 2] = center.z + Math.sin(angle) * radius * (mode === "orbit" ? 0.5 : 0.72);
    } else if (mode === "helix" || mode === "double-spiral") {
      const strand = mode === "double-spiral" && i % 2 ? Math.PI : 0;
      const spiralAngle = progress * Math.PI * 14 + strand;
      positions[offset] = center.x + Math.cos(spiralAngle) * radius * 0.55;
      positions[offset + 1] = center.y + (progress - 0.5) * radius * 1.05;
      positions[offset + 2] = center.z + Math.sin(spiralAngle) * radius * 0.38;
    } else if (mode === "sphere") {
      const sphereY = 1 - 2 * progress;
      const sphereRadius = Math.sqrt(Math.max(0, 1 - sphereY * sphereY));
      positions[offset] = center.x + Math.cos(goldenAngle) * sphereRadius * radius * 0.68;
      positions[offset + 1] = center.y + sphereY * radius * 0.68;
      positions[offset + 2] = center.z + Math.sin(goldenAngle) * sphereRadius * radius * 0.45;
    } else if (mode === "rain" || mode === "fall") {
      positions[offset] = x;
      positions[offset + 1] = center.y + radius * (0.48 + (i % 23) / 23 * 0.42);
      positions[offset + 2] = z + Math.sin(goldenAngle) * 12;
    } else if (mode === "horizontal-wave" || mode === "ripple") {
      const wave = Math.sin(x * 0.045 + progress * Math.PI * 8) * (mode === "ripple" ? 26 : 20);
      positions[offset + 1] = y + wave;
      positions[offset + 2] = z + Math.cos(x * 0.035 + progress * Math.PI * 4) * 13;
    } else if (mode === "infinity") {
      positions[offset] = center.x + Math.sin(angle) * radius * 0.82;
      positions[offset + 1] = center.y + Math.sin(angle * 2) * radius * 0.35;
      positions[offset + 2] = center.z + Math.cos(angle) * radius * 0.35;
    } else if (mode === "diamond") {
      const diagonal = Math.abs(Math.cos(angle)) + Math.abs(Math.sin(angle));
      positions[offset] = center.x + Math.cos(angle) * radius / Math.max(1, diagonal) * 1.7;
      positions[offset + 1] = center.y + Math.sin(angle) * radius / Math.max(1, diagonal) * 1.15;
      positions[offset + 2] = z + Math.sin(goldenAngle) * 14;
    } else if (mode === "starburst" || mode === "explosion" || mode === "reverse-explosion") {
      const direction = mode === "reverse-explosion" ? -1 : 1;
      const burstRadius = mode === "explosion" ? distance : radius * (0.45 + (i % 7) * 0.12);
      positions[offset] = x + Math.cos(goldenAngle) * burstRadius * direction;
      positions[offset + 1] = y + Math.sin(goldenAngle * 1.7) * burstRadius * 0.52 * direction;
      positions[offset + 2] = z + Math.sin(goldenAngle) * burstRadius * 0.62 * direction;
    } else if (mode === "curtain") {
      const columns = Math.max(1, Math.ceil(Math.sqrt(count * 1.65)));
      const column = i % columns;
      const row = Math.floor(i / columns);
      positions[offset] = center.x + (column / Math.max(1, columns - 1) - 0.5) * radius * 1.7;
      positions[offset + 1] = center.y + (0.5 - row / Math.max(1, Math.ceil(count / columns))) * radius * 0.9;
      positions[offset + 2] = center.z + Math.sin(column * 0.12) * 8;
    } else if (mode === "rotating") {
      const rotation = Math.PI * 0.7;
      const dx = x - center.x;
      const dy = y - center.y;
      positions[offset] = center.x + dx * Math.cos(rotation) - dy * Math.sin(rotation);
      positions[offset + 1] = center.y + dx * Math.sin(rotation) + dy * Math.cos(rotation);
      positions[offset + 2] = z + Math.sin(goldenAngle) * 16;
    } else if (mode === "floating") {
      positions[offset + 1] = y + 34 + Math.sin(goldenAngle) * 20;
      positions[offset + 2] = z + Math.cos(goldenAngle) * 15;
    } else {
      positions[offset] = x + Math.cos(goldenAngle) * distance;
      positions[offset + 1] = y + 16 + Math.sin(goldenAngle * 1.7) * distance * 0.5;
      positions[offset + 2] = z + Math.sin(goldenAngle) * distance * 0.7;
    }
  }
  return positions;
}

function createCinematicSequence(type) {
  const colorScenes = type === "image"
    ? [
      { action: "color", label: "Full color", mode: "color", duration: 2400, hold: 700 },
      { action: "color", label: "Gradient color", mode: "gradient", duration: 2400, hold: 700 },
      { action: "color", label: "Neon color", mode: "neon", duration: 2400, hold: 700 },
      { action: "color", label: "Black & white", mode: "bw", duration: 2400, hold: 700 }
    ]
    : [
      { action: "color", label: "Cyan to purple", mode: "cyan-purple", duration: 2200, hold: 650 },
      { action: "color", label: "Blue to pink", mode: "blue-pink", duration: 2200, hold: 650 },
      { action: "color", label: "Gold", mode: "gold", duration: 2200, hold: 650 },
      { action: "color", label: "Rainbow", mode: "rainbow", duration: 2500, hold: 700 },
      { action: "color", label: "Bright white", mode: "white", duration: 2000, hold: 650 }
    ];
  const animations = [
    { label: "Bottom-to-top assembly", mode: "scatter", style: "bottom-up" },
    { label: "Top-to-bottom assembly", mode: "scatter", style: "top-down" },
    { label: "Center expansion", mode: "center-expansion", style: "center-out" },
    { label: "Spiral assembly", mode: "scatter", style: "spiral" },
    { label: "Wave assembly", mode: "horizontal-wave", style: "wave" },
    { label: "Explosive formation", mode: "explosion", style: "explosion" },
    { label: "Particle scattering", mode: "scatter", style: "explosion" },
    { label: "Reverse explosion", mode: "reverse-explosion", style: "center-out" },
    { label: "Circular assembly", mode: "circle", style: "spiral" },
    { label: "Helix formation", mode: "helix", style: "wave" },
    { label: "Double spiral", mode: "double-spiral", style: "spiral" },
    { label: "Vertical rain formation", mode: "rain", style: "top-down" },
    { label: "Horizontal wave", mode: "horizontal-wave", style: "left-right" },
    { label: "Sequential letter formation", mode: "scatter", style: "left-right" },
    { label: "Sequential image formation", mode: "scatter", style: "top-down" },
    { label: "Ripple formation", mode: "ripple", style: "center-out" },
    { label: "Orbit formation", mode: "orbit", style: "spiral" },
    { label: "3D sphere formation", mode: "sphere", style: "center-out" },
    { label: "Falling particle formation", mode: "fall", style: "top-down" },
    { label: "Floating reassembly", mode: "floating", style: "wave" },
    { label: "Diamond formation", mode: "diamond", style: "center-out" },
    { label: "Infinity formation", mode: "infinity", style: "wave" },
    { label: "Starburst formation", mode: "starburst", style: "explosion" },
    { label: "Curtain reveal", mode: "curtain", style: "top-down" },
    { label: "Rotating formation", mode: "rotating", style: "spiral" }
  ];
  const sequence = [...colorScenes];
  for (const animation of animations) {
    sequence.push(
      { action: "move", label: animation.label, mode: animation.mode, style: animation.style, duration: 1900, hold: 500 },
      {
        action: "assemble",
        label: `${animation.label} · reassembly`,
        mode: type === "image" ? "color" : "rainbow",
        style: animation.style,
        duration: 2400,
        hold: 650
      }
    );
  }
  return sequence;
}

const cameraShots = [
  { offset: [0, 76, 470], duration: 5400, hold: 1500 },
  { offset: [0, 32, 270], duration: 5200, hold: 1400 },
  { offset: [0, -82, 420], duration: 5400, hold: 1400 },
  { offset: [0, 220, 470], duration: 5600, hold: 1400 },
  { offset: [0, 470, 32], duration: 6000, hold: 1300 },
  { offset: [0, -125, 250], duration: 5600, hold: 1300 },
  { offset: [-430, 50, 80], duration: 5600, hold: 1400 },
  { offset: [430, 50, 80], duration: 5600, hold: 1400 },
  { offset: [-300, 115, 340], duration: 5400, hold: 1400 },
  { offset: [0, 190, 760], duration: 6200, hold: 1300 },
  { offset: [0, 82, 470], orbit: 0.000055, duration: 6900, hold: 1200 },
  { offset: [0, 92, 470], orbit: 0.00012, duration: 6600, hold: 1200 },
  { offset: [340, 175, 350], duration: 5500, hold: 1300 },
  { offset: [-80, 320, 365], duration: 5700, hold: 1300 },
  { offset: [0, 40, 315], duration: 5200, hold: 1400 },
  { offset: [0, 110, 650], duration: 5600, hold: 1400 },
  { offset: [150, 25, 190], duration: 5500, hold: 1300 },
  { offset: [230, -20, 155], duration: 5500, hold: 1300 },
  { offset: [0, 100, 550], duration: 5500, hold: 1400 },
  { offset: [180, 360, 330], duration: 5900, hold: 1300 },
  { offset: [-95, 4, 250], duration: 5200, hold: 1400 },
  { offset: [0, -40, 560], duration: 5700, hold: 1300 }
];

const introKeyframes = [
  { time: 0, position: [0, 450, 700], target: [0, 35, -20] },
  { time: 1.5, position: [0, 235, 600], target: [0, 35, -25] },
  { time: 3.5, position: [-70, 145, 210], target: [0, 100, -90] },
  { time: 5, position: [150, 320, 320], target: [0, AIRSPACE.y, AIRSPACE.z] },
  { time: 6, position: [60, 315, 360], target: [0, AIRSPACE.y, AIRSPACE.z] },
  { time: 7, position: [0, 360, 430], target: [0, AIRSPACE.y, AIRSPACE.z] },
  { time: 8, position: [0, 360, 430], target: [0, AIRSPACE.y, AIRSPACE.z] }
];

function getIntroPose(seconds) {
  let segment = 0;
  while (segment < introKeyframes.length - 2 && seconds > introKeyframes[segment + 1].time) segment++;
  const from = introKeyframes[segment];
  const to = introKeyframes[segment + 1];
  const progress = THREE.MathUtils.clamp((seconds - from.time) / (to.time - from.time), 0, 1);
  const eased = easeInOut(progress);
  return {
    position: new THREE.Vector3(...from.position).lerp(new THREE.Vector3(...to.position), eased),
    target: new THREE.Vector3(...from.target).lerp(new THREE.Vector3(...to.target), eased)
  };
}

function keepIntroCameraAboveBuildings(position) {
  const safe = position.clone();
  for (const building of cityBuildingBounds) {
    if (safe.x >= building.minX - 7 && safe.x <= building.maxX + 7 &&
        safe.z >= building.minZ - 7 && safe.z <= building.maxZ + 7) {
      safe.y = Math.max(safe.y, building.roof + 10);
    }
  }
  return safe;
}

function beginIntroFormation() {
  if (!state.intro || state.intro.revealed || !state.draft) return;
  state.intro.revealed = true;
  transitionTo(
    state.draft.positions,
    state.draft.colors,
    "assembly",
    1500,
    state.draft.activeCount,
    () => setStatus(`Pose preview · ${state.draft.name}`)
  );
}

function completeIntro(skipped = false) {
  if (!state.intro) return;
  if (!state.intro.revealed) {
    beginIntroFormation();
    if (skipped) state.transition.duration = Math.min(state.transition.duration, 900);
  }
  if (skipped) {
    state.introCameraReturn = {
      fromPosition: camera.position.clone(),
      fromTarget: controls.target.clone(),
      startedAt: performance.now(),
      duration: 1000
    };
  } else {
    camera.position.set(0, 360, 430);
    controls.target.set(0, AIRSPACE.y, AIRSPACE.z);
    camera.lookAt(controls.target);
  }
  state.intro = null;
  ui.app.classList.remove("intro-active", "intro-brand-visible", "intro-tools-visible");
  ui.introSkip.hidden = true;
  document.body.classList.remove("intro-pending");
  controls.enabled = !skipped;
  setStatus("Ready to create");
  try {
    sessionStorage.setItem("skypixelIntroSeen", "1");
  } catch {
    setStatus("Ready to create");
  }
}

function updateIntro(now) {
  if (state.intro) {
    const seconds = (now - state.intro.startedAt) / 1000;
    const pose = getIntroPose(seconds);
    camera.position.copy(keepIntroCameraAboveBuildings(pose.position));
    controls.target.copy(pose.target);
    camera.lookAt(controls.target);

    if (seconds >= 3.5) beginIntroFormation();
    if (seconds >= 6) ui.app.classList.add("intro-brand-visible");
    if (seconds >= 7) ui.app.classList.add("intro-tools-visible");
    if (seconds >= 8) completeIntro();
    return;
  }
  const transition = state.introCameraReturn;
  if (!transition) return;
  const progress = Math.min(1, (now - transition.startedAt) / transition.duration);
  const eased = easeInOut(progress);
  camera.position.lerpVectors(transition.fromPosition, new THREE.Vector3(0, 360, 430), eased);
  controls.target.lerpVectors(transition.fromTarget, new THREE.Vector3(0, AIRSPACE.y, AIRSPACE.z), eased);
  camera.lookAt(controls.target);
  if (progress === 1) {
    state.introCameraReturn = null;
    controls.enabled = !state.cinematic;
  }
}

function startIntroIfNeeded() {
  let alreadySeen = false;
  try {
    alreadySeen = sessionStorage.getItem("skypixelIntroSeen") === "1";
  } catch {
    alreadySeen = false;
  }
  if (alreadySeen) {
    document.body.classList.remove("intro-pending");
    ui.introSkip.hidden = true;
    return;
  }
  state.intro = { startedAt: performance.now(), revealed: false };
  ui.app.classList.add("intro-active");
  ui.introSkip.hidden = false;
  controls.enabled = false;
  const pose = getIntroPose(0);
  camera.position.copy(pose.position);
  controls.target.copy(pose.target);
  camera.lookAt(controls.target);
}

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
      const angle = (time - state.orbitStartAt) * shot.orbit;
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

function updateAudioCameraZoom() {
  const energy = state.audioEnergy.low + state.audioEnergy.mid + state.audioEnergy.high;
  const targetFov = state.cinematic && state.pausedAt === null
    ? 54 - THREE.MathUtils.clamp((energy - 0.18) * 10, 0, 5)
    : 54;
  const nextFov = THREE.MathUtils.lerp(camera.fov, targetFov, 0.035);
  if (Math.abs(nextFov - camera.fov) > 0.01) {
    camera.fov = nextFov;
    camera.updateProjectionMatrix();
  }
}

function updateCameraReturn(now) {
  const transition = state.cameraReturn;
  if (!transition) return;
  const progress = Math.min(1, (now - transition.startedAt) / transition.duration);
  const eased = easeInOut(progress);
  camera.position.lerpVectors(transition.fromPosition, transition.toPosition, eased);
  controls.target.lerpVectors(transition.fromTarget, transition.toTarget, eased);
  camera.lookAt(controls.target);
  if (progress === 1) {
    state.cameraReturn = null;
    controls.enabled = true;
  }
}

function finishCinematicScene(scene) {
  if (!state.cinematic) return;
  if (scene.action === "assemble") {
    state.cinematic.fireworkRevealCount = (state.cinematic.fireworkRevealCount || 0) + 1;
    if (state.cinematic.fireworkRevealCount === 1 || state.cinematic.fireworkRevealCount % 4 === 0) {
      spawnFirework(getCurrentFormationColor(), state.cinematic.fireworkRevealCount === 1);
    }
  } else if (scene.action === "color" && state.cinematic.sceneIndex % 3 === 0) {
    spawnFirework(getCurrentFormationColor());
  }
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
  const targets = scene.mode === "scatter"
    ? createScatterPositions(formation)
    : createChoreographyPositions(formation, scene.mode);
  transitionTo(
    targets,
    new Float32Array(droneGeometry.attributes.color.array),
    "choreography",
    scene.duration,
    formation.activeCount,
    onComplete,
    scene.style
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
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) {
    setStatus("Web Audio is unavailable; the show will continue without music");
    return;
  }
  const requestId = ++state.audioRequestId;
  state.musicStartPending = true;
  try {
    if (!audioContext) {
      audioContext = new AudioContextClass();
      audioAnalyser = audioContext.createAnalyser();
      audioAnalyser.fftSize = 2048;
      audioAnalyser.smoothingTimeConstant = 0.68;
      audioSamples = new Uint8Array(audioAnalyser.frequencyBinCount);
      audioSource = audioContext.createMediaElementSource(audio);
      audioSource.connect(audioAnalyser);
      audioAnalyser.connect(audioContext.destination);
    }
    if (restart) audio.currentTime = 0;
    const resumeContext = audioContext.resume();
    const startPlayback = audio.play();
    await Promise.all([resumeContext, startPlayback]);
    if (requestId !== state.audioRequestId) return;
    if (state.pausedAt !== null) {
      audio.pause();
      ui.musicToggle.textContent = "Play";
      return;
    }
    state.musicWasPlaying = true;
    ui.musicToggle.textContent = "Pause";
  } catch {
    if (requestId === state.audioRequestId) {
      state.musicWasPlaying = false;
      ui.musicToggle.textContent = "Play";
    }
    setStatus("Music could not be played; the show will continue without audio");
  } finally {
    if (requestId === state.audioRequestId) state.musicStartPending = false;
  }
}

function updateMusicLevel(now) {
  if (!audioAnalyser || state.pausedAt !== null) {
    state.audioLevel *= 0.92;
    state.audioEnergy.beatIntensity *= 0.82;
    return;
  }
  if (audio.paused) {
    state.audioLevel *= 0.92;
    state.audioEnergy.low *= 0.92;
    state.audioEnergy.mid *= 0.92;
    state.audioEnergy.high *= 0.92;
    state.audioEnergy.highPeak *= 0.92;
    state.audioEnergy.beatIntensity *= 0.82;
    return;
  }
  if (now - lastAudioRead < 50) return;
  lastAudioRead = now;
  audioAnalyser.getByteFrequencyData(audioSamples);

  const binWidth = audioContext.sampleRate / audioAnalyser.fftSize;
  const bandEnergy = (fromHz, toHz) => {
    const start = Math.max(0, Math.floor(fromHz / binWidth));
    const end = Math.min(audioSamples.length, Math.ceil(toHz / binWidth));
    let sum = 0;
    for (let i = start; i < end; i++) sum += audioSamples[i];
    return end > start ? sum / ((end - start) * 255) : 0;
  };
  const bandPeak = (fromHz, toHz) => {
    const start = Math.max(0, Math.floor(fromHz / binWidth));
    const end = Math.min(audioSamples.length, Math.ceil(toHz / binWidth));
    let peak = 0;
    for (let i = start; i < end; i++) peak = Math.max(peak, audioSamples[i]);
    return peak / 255;
  };
  const low = bandEnergy(30, 160);
  const mid = bandEnergy(160, 2500);
  const high = bandEnergy(2500, Math.min(12000, audioContext.sampleRate / 2));
  const highPeak = bandPeak(2500, Math.min(12000, audioContext.sampleRate / 2));
  const overall = low * 0.5 + mid * 0.32 + high * 0.18;
  state.audioEnergy.beatIntensity *= 0.72;
  const lowRise = low - previousAudioBands.low;
  const overallRise = overall - previousAudioBands.overall;
  const energyThreshold = Math.max(0.09, audioEnergyBaseline * 1.2);
  const bassBeat = low > 0.095 && low > Math.max(0.045, bassEnergyBaseline * 1.3) && lowRise > 0.012;
  const beat = bassBeat ||
    (overall > energyThreshold && overallRise > 0.018 && now - state.lastAudioBeatAt > 220);

  if (beat && now - state.lastAudioBeatAt > 220) {
    state.audioBeatSerial++;
    state.lastAudioBeatAt = now;
    const intensity = THREE.MathUtils.clamp(
      Math.max((overall - audioEnergyBaseline) * 4.2, lowRise * 8, overall * 0.9),
      0,
      1
    );
    state.audioEnergy.beatIntensity = intensity;
    recentBeatTimes.push(now);
    if (recentBeatTimes.length > 9) recentBeatTimes.shift();
    const intervals = recentBeatTimes.slice(1).map((beatTime, index) => beatTime - recentBeatTimes[index])
      .filter(interval => interval >= 300 && interval <= 1500)
      .sort((a, b) => a - b);
    if (intervals.length) {
      const median = intervals[Math.floor(intervals.length / 2)];
      state.audioEnergy.bpm = Math.round(60000 / median);
    }
    if (intensity >= 0.34) {
      state.lastStrongBeatAt = now;
      state.audioPaletteIndex = (state.audioPaletteIndex + 1) % AUDIO_PALETTE.length;
      const beatColor = new THREE.Color(AUDIO_PALETTE[state.audioPaletteIndex]);
      droneMaterial.uniforms.uAudioTint.value.copy(beatColor);
      state.audioTintStrength = 0.62;
      concertSearchlights.forEach(light => {
        light.color.copy(beatColor);
        light.spotlight.color.copy(beatColor);
        light.beam.material.color.copy(beatColor);
      });
    }
  }

  if (highPeak > 0.24 && high > 0.003 && now - state.lastSparkleAt > 1800) {
    state.lastSparkleAt = now;
    spawnFirework(AUDIO_PALETTE[state.audioPaletteIndex], false, true, true);
  }

  const dropThreshold = Math.max(0.14, bassEnergyBaseline * 2.15);
  if (low > dropThreshold && lowRise > 0.045 && overall > 0.12 && now - state.lastBassDropAt > 2200) {
    state.lastBassDropAt = now;
    state.bassDropSerial++;
    triggerBassDrop(now);
  }
  if (beat && state.audioEnergy.beatIntensity >= 0.68 &&
      now - state.lastBeatFireworkAt > 1500 && now - state.lastBassDropAt > 1800) {
    state.lastBeatFireworkAt = now;
    spawnFirework(AUDIO_PALETTE[state.audioPaletteIndex], false);
  }

  audioEnergyBaseline += (overall - audioEnergyBaseline) * 0.035;
  bassEnergyBaseline += (low - bassEnergyBaseline) * 0.025;
  previousAudioBands = { low, mid, high, overall };
  state.audioEnergy.low = low;
  state.audioEnergy.mid = mid;
  state.audioEnergy.high = high;
  state.audioEnergy.highPeak = highPeak;
  state.audioLevel += (Math.min(1, overall * 1.8) - state.audioLevel) * 0.24;
  if (now - state.lastStrongBeatAt < 120) {
    state.audioLevel = Math.min(1, state.audioLevel + state.audioEnergy.beatIntensity * 0.35);
  }
}

function triggerBassDrop(now) {
  const show = state.cinematic;
  const color = AUDIO_PALETTE[state.audioPaletteIndex];
  state.searchlightPulseAt = getShowTime(now);
  droneMaterial.uniforms.uAudioTint.value.setHex(color);
  state.audioTintStrength = 0.95;
  concertSearchlights.forEach((light, index) => {
    const syncedColor = new THREE.Color(AUDIO_PALETTE[(state.audioPaletteIndex + index) % AUDIO_PALETTE.length]);
    light.color.copy(syncedColor);
    light.spotlight.color.copy(syncedColor);
    light.beam.material.color.copy(syncedColor);
  });
  spawnFirework(color, true, true);
  spawnFirework(AUDIO_PALETTE[(state.audioPaletteIndex + 3) % AUDIO_PALETTE.length], false, true);

  if (!show || !state.activeCount) return;
  const formation = show.formation;
  const mode = ["neon", "cyan-purple", "blue-pink", "gold", "rainbow"][state.audioPaletteIndex % 5];
  const currentColors = new Float32Array(droneGeometry.attributes.color.array);
  state.transition = null;
  transitionTo(
    createScatterPositions(formation),
    currentColors,
    "choreography",
    620,
    formation.activeCount,
    () => transitionTo(
      formation.positions,
      makeFormationColors(formation, mode),
      "assembly",
      1120,
      formation.activeCount,
      () => setStatus(`Bass drop · ${formation.name}`),
      "explosion"
    ),
    "explosion"
  );

  const center = getFormationCenter(formation);
  state.cameraTransition = {
    fromPosition: camera.position.clone(),
    toPosition: center.clone().add(new THREE.Vector3(0, 158, 340)),
    fromTarget: controls.target.clone(),
    toTarget: center,
    startedAt: getShowTime(now),
    duration: 1350
  };
  state.nextCameraShotAt = getShowTime(now) + 1850;
}

function pauseMusic() {
  state.audioRequestId++;
  state.musicStartPending = false;
  state.musicWasPlaying = false;
  audio.pause();
  if (audioContext?.state === "running") void audioContext.suspend();
  ui.musicToggle.textContent = "Play";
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
  state.cameraReturn = null;
  state.introCameraReturn = null;
  state.pausedAt = null;
  state.pausedDuration = 0;
  state.cinematic = {
    formation,
    sequence: createCinematicSequence(formation.type),
    sceneIndex: -1,
    holdUntil: Infinity,
    editorCameraPosition: camera.position.clone(),
    editorCameraTarget: controls.target.clone()
  };
  state.showRunning = true;
  state.landed = false;
  ui.stopShow.disabled = false;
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
    spawnFirework(getCurrentFormationColor(), true);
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
  ui.musicToggle.textContent = "Play";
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
  const show = state.cinematic;
  const formation = show.formation;
  state.cinematic = null;
  state.transition = null;
  state.showRunning = false;
  ui.stopShow.disabled = true;
  state.pausedAt = null;
  state.pausedDuration = 0;
  state.cameraTransition = null;
  state.cameraShotIndex = -1;
  state.audioLevel = 0;
  state.audioRequestId++;
  state.musicStartPending = false;
  state.cameraReturn = {
    fromPosition: camera.position.clone(),
    toPosition: show.editorCameraPosition,
    fromTarget: controls.target.clone(),
    toTarget: show.editorCameraTarget,
    startedAt: performance.now(),
    duration: 1100
  };
  controls.enabled = false;
  ui.viewport.classList.remove("cinematic-show-active");
  ui.resumeShow.textContent = "Show / Resume";
  audio.pause();
  ui.musicToggle.textContent = "Play";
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

async function detectFaceRegions(image) {
  if (typeof window.FaceDetector !== "function") return [];
  try {
    const detector = new window.FaceDetector({ fastMode: false, maxDetectedFaces: 8 });
    const detections = await detector.detect(image);
    return detections.map(({ boundingBox }) => ({
      left: Math.max(0, boundingBox.x / image.naturalWidth),
      top: Math.max(0, boundingBox.y / image.naturalHeight),
      right: Math.min(1, (boundingBox.x + boundingBox.width) / image.naturalWidth),
      bottom: Math.min(1, (boundingBox.y + boundingBox.height) / image.naturalHeight)
    }));
  } catch {
    return [];
  }
}

function imageFormation(image, mode, faceRegions = []) {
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
    const sampleX = Math.max(0, Math.min(width - 1, x));
    const sampleY = Math.max(0, Math.min(height - 1, y));
    const offset = (sampleY * width + sampleX) * 4;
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
  const sobelMagnitudeAt = (x, y) => {
    const left = x - step;
    const right = x + step;
    const top = y - step;
    const bottom = y + step;
    const gx = -luminanceAt(left, top) - 2 * luminanceAt(left, y) - luminanceAt(left, bottom) +
      luminanceAt(right, top) + 2 * luminanceAt(right, y) + luminanceAt(right, bottom);
    const gy = -luminanceAt(left, top) - 2 * luminanceAt(x, top) - luminanceAt(right, top) +
      luminanceAt(left, bottom) + 2 * luminanceAt(x, bottom) + luminanceAt(right, bottom);
    return Math.min(1, Math.hypot(gx, gy) * 0.22);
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
      const luminanceEdge = sobelMagnitudeAt(x, y);
      const colorEdge = colorDifferenceAt(x, y, x + step, y) +
        colorDifferenceAt(x, y, x, y + step);
      const edge = Math.min(1, Math.max(luminanceEdge, colorEdge * 0.55));
      if (background) {
        const distance = Math.abs(red - background[0]) + Math.abs(green - background[1]) + Math.abs(blue - background[2]);
        if (distance < 45 && edge < 0.045) continue;
      }
      const nx = x / width;
      const ny = y / height;
      const facePriority = faceRegions.some(face =>
        nx >= face.left && nx <= face.right && ny >= face.top && ny <= face.bottom
      ) ? 1 : 0;
      candidates.push({ x, y, edge, facePriority, red, green, blue, luminance, index: candidates.length });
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
        candidates.push({ x, y, edge: 0, facePriority: 0, red, green, blue, luminance: luminanceAt(x, y), index: candidates.length });
      }
    }
  }
  if (!candidates.length) throw new Error("No visible pixels found in that image");

  const desired = Math.round(candidates.length * 0.18 + edgeCount * 0.35);
  const activeCount = Math.min(state.count, candidates.length, Math.max(Math.min(state.count, 5000), desired));
  const uniformCount = Math.max(1, Math.floor(activeCount * 0.65));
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
    const score = dx * dx + dy * dy - Math.min(candidate.edge, 0.5) * 0.25 - candidate.facePriority * 0.5;
    const previous = spatialBins.get(bin);
    if (!previous || score < previous.score) spatialBins.set(bin, { candidate, score });
  }
  for (const entry of spatialBins.values()) {
    if (selected.length >= uniformCount) break;
    selected.push(entry.candidate);
    selectedIds.add(entry.candidate.index);
  }
  const faceCandidates = candidates
    .filter(candidate => candidate.facePriority && !selectedIds.has(candidate.index))
    .sort((a, b) => b.edge - a.edge);
  const faceTarget = Math.min(Math.floor(activeCount * 0.35), faceCandidates.length);
  for (let i = 0; i < faceTarget && selected.length < activeCount; i++) {
    selected.push(faceCandidates[i]);
    selectedIds.add(faceCandidates[i].index);
  }
  if (selected.length < activeCount) {
    const edgeCandidates = candidates.filter(candidate => candidate.edge > 0.04);
    edgeCandidates.sort((a, b) =>
      (b.edge + b.facePriority * 0.25) - (a.edge + a.facePriority * 0.25)
    );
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
  image.onload = async () => {
    try {
      const faceRegions = await detectFaceRegions(image);
      const formation = imageFormation(image, ui.imageMode.value, faceRegions);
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
ui.stopShow.addEventListener("click", stopCinematicShow);
ui.takeoff.addEventListener("click", () => launch(false));
ui.landing.addEventListener("click", landDrones);
ui.resumeShow.addEventListener("click", resumeCinematicShow);
ui.pauseShow.addEventListener("click", pauseCinematicShow);
ui.stopCinematic.addEventListener("click", stopCinematicShow);
ui.exitShow.addEventListener("click", () => {
  void exitFullscreen();
});
ui.introSkip.addEventListener("click", () => completeIntro(true));
ui.musicVolume.addEventListener("input", () => {
  audio.volume = Number(ui.musicVolume.value);
});
ui.musicToggle.addEventListener("click", () => {
  if (audio.paused) void playMusic(false);
  else pauseMusic();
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
  state.audioRequestId++;
  state.musicWasPlaying = false;
  state.musicObjectUrl = URL.createObjectURL(file);
  previousAudioBands = { low: 0, mid: 0, high: 0, overall: 0 };
  audioEnergyBaseline = 0.035;
  bassEnergyBaseline = 0.025;
  recentBeatTimes = [];
  state.audioEnergy.bpm = 0;
  lastAudioRead = 0;
  audio.pause();
  if (audioContext?.state === "running") void audioContext.suspend();
  audio.src = state.musicObjectUrl;
  audio.load();
  ui.musicToggle.disabled = false;
  ui.musicToggle.textContent = "Play";
  ui.musicName.textContent = file.name;
  ui.musicName.title = file.name;
  setStatus("Music ready · it will play when the show starts");
});
audio.addEventListener("ended", () => {
  state.musicWasPlaying = false;
  ui.musicToggle.textContent = "Play";
  if (state.cinematic) setStatus(`Music ended · show continues · ${state.cinematic.formation.name}`);
});

function updateTransition(now) {
  const transition = state.transition;
  if (!transition) return;
  const progress = Math.min(1, (now - transition.startedAt) / transition.duration);
  const positions = droneBasePositions;
  const colors = droneGeometry.attributes.color.array;
  let arcAmount = transition.kind === "takeoff" ? 36 : transition.kind === "landing" ? 13 : 0;
  if (transition.style === "spiral") arcAmount = 20;
  else if (["wave", "bottom-up", "top-down", "left-right", "right-left"].includes(transition.style)) {
    arcAmount = Math.max(arcAmount, 12);
  }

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
  droneGeometry.attributes.color.needsUpdate = true;

  if (progress === 1) {
    const complete = transition.onComplete;
    state.transition = null;
    state.activeCount = transition.activeCount;
    complete?.();
  }
}

function updateDroneRenderPositions(elapsedMilliseconds) {
  const time = elapsedMilliseconds * 0.001;
  const scale = state.hoverScale;
  const groupBob = Math.sin(time * 0.92) * 0.46 * scale;
  const groupDriftX = Math.sin(time * 0.58) * 0.12 * scale;
  const groupDriftZ = Math.cos(time * 0.51) * 0.1 * scale;
  const positions = dronePositionAttribute.array;
  const activeCount = Math.max(state.activeCount, state.transition?.activeCount || 0);
  if (!activeCount) return;

  for (let i = 0; i < activeCount; i++) {
    const offset = i * 3;
    const phase = droneHoverPhase[i];
    const frequency = droneHoverFrequency[i];
    const stability = droneHoverStabilization[i];
    const amplitude = droneHoverAmplitude[i] * scale * stability;
    const horizontalAmplitude = droneHoverHorizontalAmplitude[i] * scale * stability;

    positions[offset] = droneBasePositions[offset] + groupDriftX +
      Math.sin(time * frequency * 0.68 + phase * 1.21) * horizontalAmplitude;
    positions[offset + 1] = droneBasePositions[offset + 1] + groupBob +
      Math.sin(time * frequency + phase) * amplitude +
      Math.sin(time * 2.7 + droneBasePositions[offset] * 0.018) * state.audioEnergy.low * 8;
    positions[offset + 2] = droneBasePositions[offset + 2] + groupDriftZ +
      Math.cos(time * frequency * 0.73 + phase * 0.87) * horizontalAmplitude;
  }
  dronePositionAttribute.needsUpdate = true;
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
    updateIntro(now);
    if (!state.cinematic && !state.intro && !state.introCameraReturn && !state.cameraReturn) controls.update();
    updateTransition(showTime);
    updateDroneRenderPositions(showTime);
    updateCinematicCamera(showTime);
    updateCameraReturn(now);
    updateAudioCameraZoom();
    updateCinematicShow(showTime);
    updateMusicLevel(now);
    state.audioTintStrength *= 0.94;
    updateCityEnvironment(showTime);
  }
  droneMaterial.uniforms.uAudioLevel.value = state.audioLevel;
  droneMaterial.uniforms.uAudioTintStrength.value = state.audioTintStrength;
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
startIntroIfNeeded();

window.skypixelStats = () => ({
  fps: state.fps,
  activeDrones: state.activeCount,
  capacity: state.count,
  pixelRatio: renderer.getPixelRatio(),
  hoverTime: Number((getShowTime() / 1000).toFixed(2)),
  hoverScale: Number(state.hoverScale.toFixed(3)),
  hoverProbe: {
    base: Array.from(droneBasePositions.slice(0, 3)),
    rendered: Array.from(dronePositionAttribute.array.slice(0, 3)),
    phase: Number(droneHoverPhase[0].toFixed(3)),
    frequency: Number(droneHoverFrequency[0].toFixed(3))
  },
  transition: state.transition?.kind ?? null,
  showRunning: Boolean(state.cinematic),
  showPaused: state.pausedAt !== null,
  showScene: state.cinematic?.sequence[state.cinematic.sceneIndex]?.label || "Assembly",
  cameraShot: state.cameraShotIndex,
  musicPlaying: !audio.paused,
  musicTime: audio.currentTime,
  audioLevel: Number(state.audioLevel.toFixed(3)),
  audioBands: {
    low: Number(state.audioEnergy.low.toFixed(3)),
    mid: Number(state.audioEnergy.mid.toFixed(3)),
    high: Number(state.audioEnergy.high.toFixed(3)),
    highPeak: Number(state.audioEnergy.highPeak.toFixed(3)),
    beatIntensity: Number(state.audioEnergy.beatIntensity.toFixed(3)),
    bpm: state.audioEnergy.bpm,
    beatSerial: state.audioBeatSerial,
    bassDropSerial: state.bassDropSerial
  },
  fullscreen: document.fullscreenElement === ui.viewport,
  city: {
    vehicles: trafficRoutes.vehicles?.length || 0,
    movingVehicles: trafficRoutes.vehicles?.filter(vehicle => vehicle.currentSpeed > 0.1).length || 0,
    trafficIntersections: (trafficRoutes.signalHeads?.length || 0) / 2,
    searchlights: concertSearchlights.length,
    activeFireworks: fireworkSlots.filter(slot => slot.active).length,
    visibleFireworkParticles: fireworkAttributes
      ? fireworkAttributes.opacity.reduce((count, alpha) => count + (alpha > 0.05 ? 1 : 0), 0)
      : 0,
    trafficProbe: trafficRoutes.vehicles?.[0]
      ? [Number(trafficRoutes.vehicles[0].x.toFixed(2)), Number(trafficRoutes.vehicles[0].z.toFixed(2))]
      : null
  },
  intro: state.intro ? Number(((performance.now() - state.intro.startedAt) / 1000).toFixed(2)) : null,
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
