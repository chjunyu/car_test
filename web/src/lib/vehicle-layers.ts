import * as THREE from "three";
import type { VehicleSkeleton24 } from "./api";

export type VehicleViewLayer = "exterior" | "interior" | "biw_chassis" | "indexed_shader";

function kpVec(skeleton: VehicleSkeleton24, id: string, fallback: [number, number, number]): THREE.Vector3 {
  const found = skeleton.keypoints.find((k) => k.id === id);
  const xyz = found ? found.xyz : fallback;
  return new THREE.Vector3(xyz[0], xyz[1], xyz[2]);
}

function addTubeBetween(
  group: THREE.Group,
  a: THREE.Vector3,
  b: THREE.Vector3,
  radius: number,
  mat: THREE.Material
): void {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  if (len < 0.001) return;
  const geo = new THREE.CylinderGeometry(radius, radius, len, 10);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  group.add(mesh);
}

/**
 * Layer 2: Procedural 3D Interior (Bucket Seats, Rear Seats, Steering Wheel,
 * Dashboard, Center Console, and Engine / Dual-Motor Powertrain) scaled to
 * the vehicle's real metric BioMorph-24 dimensions.
 */
export function buildInteriorGroup(skeleton: VehicleSkeleton24 | null, accentHex: string): THREE.Group {
  const group = new THREE.Group();
  group.name = "ProceduralInterior";

  const width = skeleton?.metrics.body_width_m ?? 1.94;
  const roofH = skeleton?.metrics.roof_height_m ?? 1.28;
  const isTall = roofH > 1.55;
  const floorY = isTall ? 0.56 : 0.34;
  const seatX = Math.min(0.46, width * 0.23);

  const leatherMat = new THREE.MeshStandardMaterial({ color: 0x161922, roughness: 0.65, metalness: 0.1 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x2a3140, roughness: 0.4, metalness: 0.5 });
  const accentMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(accentHex),
    roughness: 0.35,
    metalness: 0.6,
  });
  const screenMat = new THREE.MeshStandardMaterial({
    color: 0x0ea5e9,
    emissive: 0x0284c7,
    emissiveIntensity: 1.2,
    roughness: 0.1,
  });
  const engineMat = new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.85, roughness: 0.28 });

  // Helper to build a sport bucket seat
  const addSeat = (x: number, z: number, scale = 1.0) => {
    const seat = new THREE.Group();
    seat.position.set(x, floorY, z);

    const cushion = new THREE.Mesh(new THREE.BoxGeometry(0.48 * scale, 0.11, 0.50 * scale), leatherMat);
    cushion.position.set(0, 0.12, 0);
    seat.add(cushion);

    const backrest = new THREE.Mesh(new THREE.BoxGeometry(0.46 * scale, 0.62 * scale, 0.11), leatherMat);
    backrest.position.set(0, 0.42 * scale, -0.22 * scale);
    backrest.rotation.x = -0.22;
    seat.add(backrest);

    const headrest = new THREE.Mesh(new THREE.BoxGeometry(0.24 * scale, 0.18 * scale, 0.09), accentMat);
    headrest.position.set(0, 0.78 * scale, -0.29 * scale);
    seat.add(headrest);

    // Side bolsters
    for (const side of [-1, 1]) {
      const bolster = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.44 * scale, 0.16), trimMat);
      bolster.position.set(side * 0.23 * scale, 0.36 * scale, -0.16 * scale);
      bolster.rotation.x = -0.2;
      seat.add(bolster);
    }
    group.add(seat);
  };

  // Front sport bucket seats (Driver + Passenger)
  addSeat(-seatX, 0.05, 1.0);
  addSeat(seatX, 0.05, 1.0);

  // Rear seats (compact for coupes, full for SUV/Truck)
  addSeat(-seatX * 0.92, -0.78, isTall ? 0.95 : 0.78);
  addSeat(seatX * 0.92, -0.78, isTall ? 0.95 : 0.78);

  // Center console tunnel
  const consoleMesh = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.26, 1.55), trimMat);
  consoleMesh.position.set(0, floorY + 0.18, 0.08);
  group.add(consoleMesh);

  // Dashboard beam
  const dash = new THREE.Mesh(new THREE.BoxGeometry(width * 0.76, 0.26, 0.42), leatherMat);
  dash.position.set(0, floorY + 0.48, 0.78);
  group.add(dash);

  // Central infotainment display + digital gauge cluster
  const centerScreen = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.18, 0.03), screenMat);
  centerScreen.position.set(0, floorY + 0.56, 0.58);
  centerScreen.rotation.x = -0.18;
  group.add(centerScreen);

  const cluster = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.12, 0.03), screenMat);
  cluster.position.set(-seatX, floorY + 0.58, 0.62);
  group.add(cluster);

  // Steering wheel & column (left-hand drive)
  const wheelRim = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.022, 10, 24), leatherMat);
  wheelRim.position.set(-seatX, floorY + 0.55, 0.48);
  wheelRim.rotation.x = -0.35;
  group.add(wheelRim);

  const steerCol = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 0.34, 10), trimMat);
  steerCol.position.set(-seatX, floorY + 0.52, 0.64);
  steerCol.rotation.x = Math.PI * 0.5 - 0.35;
  group.add(steerCol);

  // Powertrain / Engine block under hood
  const engineBlock = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.36, 0.82), engineMat);
  engineBlock.position.set(0, floorY + 0.16, 1.48);
  group.add(engineBlock);

  const valveCover = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.07, 0.62), accentMat);
  valveCover.position.set(0, floorY + 0.36, 1.48);
  group.add(valveCover);

  return group;
}

/**
 * Layer 3: Body-in-White (BIW) Metallic Chassis Spaceframe (like Reference Image 3)
 * constructed mathematically from the vehicle's BioMorph-24 metric keypoints.
 */
export function buildBiwChassisGroup(skeleton: VehicleSkeleton24 | null): THREE.Group {
  const group = new THREE.Group();
  group.name = "BiwChassisFrame";
  if (!skeleton) return group;

  const steelMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    metalness: 0.88,
    roughness: 0.26,
  });
  const darkSteelMat = new THREE.MeshStandardMaterial({
    color: 0x64748b,
    metalness: 0.82,
    roughness: 0.38,
  });

  const fl = kpVec(skeleton, "KP01", [-0.84, 0.35, 1.32]);
  const fr = kpVec(skeleton, "KP02", [0.84, 0.35, 1.32]);
  const rl = kpVec(skeleton, "KP03", [-0.84, 0.35, -1.26]);
  const rr = kpVec(skeleton, "KP04", [0.84, 0.35, -1.26]);

  const aL = kpVec(skeleton, "KP05", [-0.6, 1.24, 0.35]);
  const aR = kpVec(skeleton, "KP06", [0.6, 1.24, 0.35]);
  const bL = kpVec(skeleton, "KP07", [-0.62, 1.28, -0.45]);
  const bR = kpVec(skeleton, "KP08", [0.62, 1.28, -0.45]);
  const cL = kpVec(skeleton, "KP09", [-0.58, 1.0, -1.45]);
  const cR = kpVec(skeleton, "KP10", [0.58, 1.0, -1.45]);

  const hL = kpVec(skeleton, "KP11", [-0.68, 0.64, 2.2]);
  const hR = kpVec(skeleton, "KP12", [0.68, 0.64, 2.2]);
  const tL = kpVec(skeleton, "KP13", [-0.65, 0.76, -2.2]);
  const tR = kpVec(skeleton, "KP14", [0.65, 0.76, -2.2]);

  const sillY = fl.y;
  const hw = skeleton.metrics.body_width_m * 0.45;
  const sillFL = new THREE.Vector3(-hw, sillY, fl.z);
  const sillFR = new THREE.Vector3(hw, sillY, fr.z);
  const sillRL = new THREE.Vector3(-hw, sillY, rl.z);
  const sillRR = new THREE.Vector3(hw, sillY, rr.z);
  const sillMidL = new THREE.Vector3(-hw, sillY, bL.z);
  const sillMidR = new THREE.Vector3(hw, sillY, bR.z);

  // Longitudinal floor sills & crossmembers
  addTubeBetween(group, sillFL, sillRL, 0.065, steelMat);
  addTubeBetween(group, sillFR, sillRR, 0.065, steelMat);
  addTubeBetween(group, sillFL, sillFR, 0.055, darkSteelMat);
  addTubeBetween(group, sillMidL, sillMidR, 0.055, darkSteelMat);
  addTubeBetween(group, sillRL, sillRR, 0.055, darkSteelMat);

  // Front & rear crash rails + bumper crossbars
  addTubeBetween(group, sillFL, hL, 0.055, steelMat);
  addTubeBetween(group, sillFR, hR, 0.055, steelMat);
  addTubeBetween(group, hL, hR, 0.06, steelMat);
  addTubeBetween(group, sillRL, tL, 0.055, steelMat);
  addTubeBetween(group, sillRR, tR, 0.055, steelMat);
  addTubeBetween(group, tL, tR, 0.055, steelMat);

  // A, B, C structural pillars
  const cowlL = new THREE.Vector3(-hw * 0.92, sillY + 0.42, fl.z - 0.35);
  const cowlR = new THREE.Vector3(hw * 0.92, sillY + 0.42, fr.z - 0.35);
  addTubeBetween(group, sillFL, cowlL, 0.05, steelMat);
  addTubeBetween(group, sillFR, cowlR, 0.05, steelMat);
  addTubeBetween(group, cowlL, cowlR, 0.05, darkSteelMat);
  addTubeBetween(group, cowlL, aL, 0.048, steelMat);
  addTubeBetween(group, cowlR, aR, 0.048, steelMat);

  addTubeBetween(group, sillMidL, bL, 0.05, steelMat);
  addTubeBetween(group, sillMidR, bR, 0.05, steelMat);
  addTubeBetween(group, sillRL, cL, 0.052, steelMat);
  addTubeBetween(group, sillRR, cR, 0.052, steelMat);

  // Roof perimeter rails & cross-bows
  addTubeBetween(group, aL, aR, 0.045, steelMat);
  addTubeBetween(group, bL, bR, 0.045, steelMat);
  addTubeBetween(group, cL, cR, 0.045, steelMat);
  addTubeBetween(group, aL, bL, 0.048, steelMat);
  addTubeBetween(group, bL, cL, 0.048, steelMat);
  addTubeBetween(group, aR, bR, 0.048, steelMat);
  addTubeBetween(group, bR, cR, 0.048, steelMat);

  // Stamped floor pan + central tunnel
  const floorLen = Math.abs(fl.z - rl.z) * 0.92;
  const floorPan = new THREE.Mesh(new THREE.BoxGeometry(hw * 1.9, 0.05, floorLen), darkSteelMat);
  floorPan.position.set(0, sillY - 0.01, (fl.z + rl.z) * 0.5);
  group.add(floorPan);

  const tunnel = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.22, floorLen * 0.9), steelMat);
  tunnel.position.set(0, sillY + 0.1, (fl.z + rl.z) * 0.5);
  group.add(tunnel);

  return group;
}

/**
 * Layer 4: Ultra-Low-Memory Indexed BufferGeometry + Vertex Colors +
 * Custom GLSL RBF Distance-Field Shader driven directly by the 24 JSON anchors
 * (ZERO textures, 288 bytes of vertex coordinates).
 */
export function buildIndexedAnchorShaderMesh(
  skeleton: VehicleSkeleton24 | null,
  primaryHex: string,
  secondaryHex: string
): THREE.Group {
  const group = new THREE.Group();
  group.name = "IndexedAnchorShaderGroup";
  if (!skeleton || skeleton.keypoints.length < 24) return group;

  // 1. Single shared Vertex Buffer: 24 anchors * 3 floats = 288 bytes!
  const positions = new Float32Array(24 * 3);
  const colors = new Float32Array(24 * 3);
  const anchorVecs: THREE.Vector3[] = [];
  const anchorCols: THREE.Color[] = [];

  const primary = new THREE.Color(primaryHex);
  const secondary = new THREE.Color(secondaryHex);
  const groupPalette: Record<string, THREE.Color> = {
    wheels: new THREE.Color("#22d3ee"),
    pillars: primary.clone().lerp(new THREE.Color("#facc15"), 0.35),
    lights: new THREE.Color("#f97316"),
    mirrors: new THREE.Color("#c084fc"),
    doors: primary.clone(),
    mounts: secondary.clone().lerp(new THREE.Color("#f43f5e"), 0.5),
  };

  for (let i = 0; i < 24; i++) {
    const kp = skeleton.keypoints[i];
    positions[i * 3] = kp.xyz[0];
    positions[i * 3 + 1] = kp.xyz[1];
    positions[i * 3 + 2] = kp.xyz[2];
    const col = groupPalette[kp.group] ?? primary;
    colors[i * 3] = col.r;
    colors[i * 3 + 1] = col.g;
    colors[i * 3 + 2] = col.b;
    anchorVecs.push(new THREE.Vector3(kp.xyz[0], kp.xyz[1], kp.xyz[2]));
    anchorCols.push(col);
  }

  // 2. Index Buffer connecting the 24 semantic anchors into a low-poly hull (zero duplicated vertices)
  // KP01..KP24 -> indices 0..23
  const indices = [
    // Roof & windshield panels (A/B/C pillars: 4=aL, 5=aR, 6=bL, 7=bR, 8=cL, 9=cR)
    4, 5, 7,  4, 7, 6,
    6, 7, 9,  6, 9, 8,
    // Hood & nose (10=headL, 11=headR, 20=hood, 23=splitter)
    4, 10, 20,  5, 20, 11,  4, 20, 5,
    10, 23, 20,  11, 20, 23,
    // Left side body (0=wFL, 2=wRL, 16=doorLHinge, 17=doorLLatch)
    10, 0, 16,  10, 16, 4,
    4, 16, 17,  4, 17, 6,
    6, 17, 2,   6, 2, 8,
    8, 2, 12,
    0, 2, 17,   0, 17, 16,
    // Right side body (1=wFR, 3=wRR, 18=doorRHinge, 19=doorRLatch)
    11, 18, 1,  11, 5, 18,
    5, 19, 18,  5, 7, 19,
    7, 3, 19,   7, 9, 3,
    9, 13, 3,
    1, 18, 19,  1, 19, 3,
    // Rear deck & bumper (12=tailL, 13=tailR, 22=spoiler)
    8, 9, 22,  8, 22, 12,  9, 13, 22,  12, 22, 13,
    // Underbody floor
    0, 1, 3,  0, 3, 2,
  ];

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  // 3. Custom GLSL RBF Distance-Field Fragment Shader (computes smooth anchor color field on GPU)
  const shaderMat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: {
      uAnchors: { value: anchorVecs },
      uAnchorColors: { value: anchorCols },
      uLightDir: { value: new THREE.Vector3(0.5, 0.8, 0.4).normalize() },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      varying vec3 vNormal;
      varying vec3 vVertexColor;
      void main() {
        vVertexColor = color;
        vNormal = normalize(normalMatrix * normal);
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = position;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uAnchors[24];
      uniform vec3 uAnchorColors[24];
      uniform vec3 uLightDir;
      varying vec3 vWorldPos;
      varying vec3 vNormal;
      varying vec3 vVertexColor;
      void main() {
        vec3 accumColor = vec3(0.0);
        float weightSum = 0.0;
        for (int i = 0; i < 24; i++) {
          float d = distance(vWorldPos, uAnchors[i]);
          float w = exp(-d * d * 2.8);
          accumColor += uAnchorColors[i] * w;
          weightSum += w;
        }
        vec3 rbfColor = accumColor / max(weightSum, 0.0001);
        vec3 baseColor = mix(vVertexColor, rbfColor, 0.72);
        float diff = max(dot(normalize(vNormal), uLightDir), 0.28);
        gl_FragColor = vec4(baseColor * (0.45 + 0.75 * diff), 0.94);
      }
    `,
    transparent: true,
    vertexColors: true,
  });

  const hullMesh = new THREE.Mesh(geo, shaderMat);
  group.add(hullMesh);

  // Crisp wireframe overlay showing exact Indexed triangles
  const wireMat = new THREE.MeshBasicMaterial({
    color: 0xe2e8f0,
    wireframe: true,
    transparent: true,
    opacity: 0.25,
  });
  group.add(new THREE.Mesh(geo, wireMat));

  return group;
}
