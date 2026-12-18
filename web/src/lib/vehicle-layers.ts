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

import type { BespokeConfig } from "./bespoke-config";

const _stitchCache = new Map<string, THREE.CanvasTexture>();

function getSeatStitchTexture(style: string, primaryHex: string, secondaryHex: string): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const key = `${style}_${primaryHex}_${secondaryHex}`;
  const hit = _stitchCache.get(key);
  if (hit) return hit;

  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.fillStyle = primaryHex;
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = secondaryHex;
  ctx.lineWidth = 2.5;

  if (style === "diamond") {
    for (let i = -256; i < 512; i += 32) {
      ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + 256, 256); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(i + 256, 0); ctx.lineTo(i, 256); ctx.stroke();
    }
  } else if (style === "honeycomb") {
    for (let y = 0; y < 256; y += 24) {
      for (let x = 0; x < 256; x += 28) {
        const ox = (Math.floor(y / 24) % 2) * 14;
        ctx.strokeRect(x + ox, y, 18, 16);
      }
    }
  } else if (style === "vertical") {
    for (let x = 16; x < 256; x += 28) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 256); ctx.stroke();
    }
  } else {
    ctx.setLineDash([8, 6]);
    for (let x = 32; x < 256; x += 64) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 256); ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  _stitchCache.set(key, tex);
  return tex;
}

/**
 * Layer 2: Bespoke 3D Interior (Primary/Secondary Leather, Stitching, Seatbelts,
 * Veneer Trim, Ambient Light Strip, and 3D Audio Hardware: Standard / Metal / Rising Illuminated Tweeters).
 */
export function buildInteriorGroup(skeleton: VehicleSkeleton24 | null, bespoke: BespokeConfig): THREE.Group {
  const group = new THREE.Group();
  group.name = "ProceduralInterior";

  const width = skeleton?.metrics.body_width_m ?? 1.94;
  const roofH = skeleton?.metrics.roof_height_m ?? 1.28;
  const isTall = roofH > 1.55;
  const floorY = isTall ? 0.56 : 0.34;
  const seatX = Math.min(0.46, width * 0.23);

  const stitchTex = getSeatStitchTexture(bespoke.stitching, bespoke.interiorPrimary, bespoke.interiorSecondary);
  const leatherMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(bespoke.interiorPrimary),
    map: stitchTex,
    roughness: bespoke.seatMaterial === "alcantara" ? 0.92 : bespoke.seatMaterial === "nappa" ? 0.48 : 0.72,
    metalness: 0.08,
  });
  const secondaryMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(bespoke.interiorSecondary),
    roughness: 0.42,
    metalness: 0.35,
  });

  const veneerColor =
    bespoke.trimVeneer === "walnut_wood"
      ? 0x5c3a21
      : bespoke.trimVeneer === "brushed_alu"
        ? 0xcbd5e1
        : bespoke.trimVeneer === "gloss_carbon"
          ? 0x1e293b
          : 0x090b0f;
  const veneerMat = new THREE.MeshStandardMaterial({
    color: veneerColor,
    metalness: bespoke.trimVeneer === "brushed_alu" ? 0.9 : bespoke.trimVeneer === "gloss_carbon" ? 0.55 : 0.25,
    roughness: bespoke.trimVeneer === "piano_black" ? 0.08 : 0.28,
  });

  const beltMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(bespoke.seatbeltColor), roughness: 0.7 });
  const ambientMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(bespoke.ambientLightColor),
    emissive: new THREE.Color(bespoke.ambientLightColor),
    emissiveIntensity: 2.0,
  });
  const screenMat = new THREE.MeshStandardMaterial({
    color: 0x0ea5e9,
    emissive: 0x0284c7,
    emissiveIntensity: 1.2,
    roughness: 0.1,
  });
  const engineMat = new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.85, roughness: 0.28 });

  const addSeat = (x: number, z: number, scale = 1.0, withBelt = false) => {
    const seat = new THREE.Group();
    seat.position.set(x, floorY, z);

    const cushion = new THREE.Mesh(new THREE.BoxGeometry(0.48 * scale, 0.11, 0.50 * scale), leatherMat);
    cushion.position.set(0, 0.12, 0);
    seat.add(cushion);

    const backrest = new THREE.Mesh(new THREE.BoxGeometry(0.46 * scale, 0.62 * scale, 0.11), leatherMat);
    backrest.position.set(0, 0.42 * scale, -0.22 * scale);
    backrest.rotation.x = -0.22;
    seat.add(backrest);

    const headrest = new THREE.Mesh(new THREE.BoxGeometry(0.24 * scale, 0.18 * scale, 0.09), secondaryMat);
    headrest.position.set(0, 0.78 * scale, -0.29 * scale);
    seat.add(headrest);

    for (const side of [-1, 1]) {
      const bolster = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.44 * scale, 0.16), secondaryMat);
      bolster.position.set(side * 0.23 * scale, 0.36 * scale, -0.16 * scale);
      bolster.rotation.x = -0.2;
      seat.add(bolster);
    }

    if (withBelt) {
      const belt = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.58 * scale, 0.02), beltMat);
      belt.position.set(0, 0.44 * scale, -0.15 * scale);
      belt.rotation.z = x < 0 ? 0.38 : -0.38;
      belt.rotation.x = -0.2;
      seat.add(belt);
    }
    group.add(seat);
  };

  addSeat(-seatX, 0.05, 1.0, true);
  addSeat(seatX, 0.05, 1.0, true);
  addSeat(-seatX * 0.92, -0.78, isTall ? 0.95 : 0.78, false);
  addSeat(seatX * 0.92, -0.78, isTall ? 0.95 : 0.78, false);

  // Center console tunnel (Veneer inlay)
  const consoleMesh = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.26, 1.55), veneerMat);
  consoleMesh.position.set(0, floorY + 0.18, 0.08);
  group.add(consoleMesh);

  // Ambient Light Strips along console & dash
  const dashAmbient = new THREE.Mesh(new THREE.BoxGeometry(width * 0.74, 0.022, 0.025), ambientMat);
  dashAmbient.position.set(0, floorY + 0.44, 0.58);
  group.add(dashAmbient);

  // Dashboard beam
  const dash = new THREE.Mesh(new THREE.BoxGeometry(width * 0.76, 0.26, 0.42), secondaryMat);
  dash.position.set(0, floorY + 0.48, 0.78);
  group.add(dash);

  const dashInlay = new THREE.Mesh(new THREE.BoxGeometry(width * 0.72, 0.10, 0.04), veneerMat);
  dashInlay.position.set(0, floorY + 0.49, 0.56);
  group.add(dashInlay);

  const centerScreen = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.18, 0.03), screenMat);
  centerScreen.position.set(0, floorY + 0.56, 0.57);
  centerScreen.rotation.x = -0.18;
  group.add(centerScreen);

  // Steering wheel & 12-o'clock marker
  const wheelRim = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.022, 10, 24), leatherMat);
  wheelRim.position.set(-seatX, floorY + 0.55, 0.48);
  wheelRim.rotation.x = -0.35;
  group.add(wheelRim);

  if (bespoke.steeringMarker) {
    const marker12 = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.04, 0.04), beltMat);
    marker12.position.set(-seatX, floorY + 0.71, 0.42);
    group.add(marker12);
  }

  // Audio System 3D Hardware (Standard / Premium Metal / Rising Illuminated Tweeters)
  const speakerMat =
    bespoke.audioStyle === "standard"
      ? new THREE.MeshStandardMaterial({ color: 0x111318, roughness: 0.85, metalness: 0.1 })
      : new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.2, metalness: 0.94 });

  // A2: A-Pillar / Dash Corner Tweeters (elevated + ambient ring in Ambient High-End mode)
  const tweeterY = bespoke.audioStyle === "ambient_highend" ? floorY + 0.67 : floorY + 0.62;
  for (const side of [-1, 1]) {
    const tweeter = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.048, 0.07, 16), speakerMat);
    tweeter.position.set(side * (width * 0.34), tweeterY, 0.76);
    group.add(tweeter);
    if (bespoke.audioStyle === "ambient_highend") {
      const glowRing = new THREE.Mesh(new THREE.TorusGeometry(0.046, 0.008, 8, 20), ambientMat);
      glowRing.rotation.x = Math.PI / 2;
      glowRing.position.set(side * (width * 0.34), tweeterY + 0.036, 0.76);
      group.add(glowRing);
    }

    // A1: Front Door Woofer/Mid grilles
    const doorSpeaker = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.025, 18), speakerMat);
    doorSpeaker.rotation.z = Math.PI / 2;
    doorSpeaker.position.set(side * (width * 0.42), floorY + 0.26, 0.35);
    group.add(doorSpeaker);
    if (bespoke.audioStyle === "ambient_highend") {
      const doorRing = new THREE.Mesh(new THREE.TorusGeometry(0.115, 0.009, 8, 22), ambientMat);
      doorRing.rotation.y = Math.PI / 2;
      doorRing.position.set(side * (width * 0.415), floorY + 0.26, 0.35);
      group.add(doorRing);
    }
  }

  // A3: Center Dash Midrange Speaker
  const centerSpk = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.025, 18), speakerMat);
  centerSpk.position.set(0, floorY + 0.62, 0.80);
  group.add(centerSpk);

  // Powertrain block under hood
  const engineBlock = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.36, 0.82), engineMat);
  engineBlock.position.set(0, floorY + 0.16, 1.48);
  group.add(engineBlock);
  const valveCover = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.07, 0.62), secondaryMat);
  valveCover.position.set(0, floorY + 0.36, 1.48);
  group.add(valveCover);

  return group;
}

/**
 * Exterior Bespoke Extras:
 * 1. Hand-Painted Coachline (single/double flank stripe anchored along KP17->KP18 body side)
 * 2. Puddle Welcome Lights (projected glow pools beside left & right doors)
 * 3. Tire Sidewall Accent Rings (around all 4 KP01..KP04 wheel centers)
 */
export function buildExteriorBespokeExtras(skeleton: VehicleSkeleton24 | null, bespoke: BespokeConfig): THREE.Group {
  const group = new THREE.Group();
  group.name = "ExteriorBespokeExtras";
  if (!skeleton) return group;

  const hw = skeleton.metrics.body_width_m * 0.5 + 0.032;
  const len = skeleton.metrics.length_m * 0.72;
  const doorHinge = kpVec(skeleton, "KP17", [-0.95, 0.6, 0.6]);

  // 1. Hand-Painted Coachline (Zero textures, pure anchor-mapped line geometry)
  if (bespoke.coachline.enabled) {
    const lineH = bespoke.coachline.thickness === "bold" ? 0.032 : bespoke.coachline.thickness === "medium" ? 0.02 : 0.011;
    const coachMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(bespoke.coachline.color),
      emissive: new THREE.Color(bespoke.coachline.color),
      emissiveIntensity: 0.35,
      metalness: 0.8,
      roughness: 0.2,
    });
    const yOffsets = bespoke.coachline.style === "double" ? [0.16, 0.11] : [0.15];
    for (const side of [-1, 1]) {
      for (const dy of yOffsets) {
        const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.012, lineH, len), coachMat);
        stripe.position.set(side * hw, doorHinge.y + dy, 0.0);
        group.add(stripe);
      }
    }
  }

  // 2. Puddle Welcome Lights (projected onto showroom turntable beside doors)
  if (bespoke.puddleLights) {
    const puddleMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(bespoke.ambientLightColor || "#38bdf8"),
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
    });
    for (const side of [-1, 1]) {
      const pool = new THREE.Mesh(new THREE.CircleGeometry(0.58, 28), puddleMat);
      pool.rotation.x = -Math.PI / 2;
      pool.position.set(side * (hw + 0.52), 0.015, 0.05);
      group.add(pool);
    }
  }

  // 3. Tire Sidewall Accent Rings
  if (bespoke.tireSidewall === "accent_stripe") {
    const ringMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(bespoke.coachline.color || "#d4af37"),
      side: THREE.DoubleSide,
    });
    for (const kpId of ["KP01", "KP02", "KP03", "KP04"]) {
      const wp = kpVec(skeleton, kpId, [0, 0.35, 0]);
      const side = wp.x < 0 ? -1 : 1;
      const ring = new THREE.Mesh(new THREE.RingGeometry(wp.y * 0.72, wp.y * 0.80, 28), ringMat);
      ring.rotation.y = Math.PI / 2;
      ring.position.set(wp.x + side * 0.155, wp.y, wp.z);
      group.add(ring);
    }
  }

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

const _patternCache = new Map<string, THREE.CanvasTexture>();

export function getProceduralPatternTexture(
  pattern: string | undefined,
  accentHex: string
): THREE.CanvasTexture | null {
  if (!pattern || pattern === "none" || typeof document === "undefined") return null;
  const key = `${pattern}_${accentHex}`;
  const cached = _patternCache.get(key);
  if (cached) return cached;

  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  if (pattern === "carbon_weave") {
    ctx.fillStyle = "#111827";
    ctx.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 16) {
      for (let x = 0; x < 256; x += 16) {
        const odd = ((x + y) / 16) % 2 === 0;
        ctx.fillStyle = odd ? "#1f2937" : "#374151";
        ctx.fillRect(x + 1, y + 1, 14, 14);
      }
    }
  } else if (pattern === "dragon_scales") {
    ctx.fillStyle = "#0f172a";
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = accentHex || "#d4af37";
    ctx.lineWidth = 3;
    for (let y = 0; y < 280; y += 28) {
      for (let x = 0; x < 280; x += 32) {
        const ox = (Math.floor(y / 28) % 2) * 16;
        ctx.beginPath();
        ctx.arc(x + ox, y, 16, 0, Math.PI);
        ctx.stroke();
      }
    }
  } else if (pattern === "hex_mesh") {
    ctx.fillStyle = "#090d16";
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = "#475569";
    ctx.lineWidth = 2;
    for (let y = 0; y < 256; y += 20) {
      for (let x = 0; x < 256; x += 24) {
        ctx.strokeRect(x + 2, y + 2, 18, 14);
      }
    }
  } else if (pattern === "racing_stripes") {
    ctx.fillStyle = accentHex || "#f8fafc";
    ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = "#111827";
    ctx.fillRect(88, 0, 32, 256);
    ctx.fillRect(136, 0, 32, 256);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  _patternCache.set(key, tex);
  return tex;
}

/**
 * Procedurally mounts 3D secondary-processed structural add-ons (vents, aero fins,
 * neon LED strips, armor ribs) directly onto a detached part's bounding box.
 */
export function syncPartAddons(mesh: THREE.Mesh, addons: string[] | undefined, accentHex: string): void {
  const sig = `${(addons || []).join(",")}_${accentHex}`;
  if (mesh.userData.addonsSig === sig) return;
  mesh.userData.addonsSig = sig;

  // Clear previous procedural add-ons on this part
  for (const child of [...mesh.children]) {
    if (child.userData.isProceduralAddon) {
      mesh.remove(child);
    }
  }
  if (!addons || addons.length === 0) return;

  mesh.geometry.computeBoundingBox();
  const bb = mesh.geometry.boundingBox;
  if (!bb) return;
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  bb.getSize(size);
  bb.getCenter(center);

  const darkMat = new THREE.MeshStandardMaterial({ color: 0x090d16, roughness: 0.45, metalness: 0.6 });
  const accentMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(accentHex || "#d4af37"),
    roughness: 0.25,
    metalness: 0.8,
  });
  const neonMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(accentHex || "#22d3ee"),
    emissive: new THREE.Color(accentHex || "#22d3ee"),
    emissiveIntensity: 2.2,
  });

  if (addons.includes("vents")) {
    // Sculpted 3D heat-extractor louver vents across the top surface
    for (let i = -1; i <= 1; i++) {
      const vent = new THREE.Mesh(
        new THREE.BoxGeometry(Math.max(0.18, size.x * 0.22), 0.045, Math.max(0.14, size.z * 0.12)),
        darkMat
      );
      vent.position.set(center.x + i * size.x * 0.26, bb.max.y + 0.015, center.z);
      vent.rotation.x = 0.22;
      vent.userData.isProceduralAddon = true;
      mesh.add(vent);
    }
  }

  if (addons.includes("aero_fins")) {
    // Dual sharp aerodynamic guide fins / canards
    for (const side of [-1, 1]) {
      const fin = new THREE.Mesh(
        new THREE.BoxGeometry(0.045, Math.max(0.12, size.y * 0.45), Math.max(0.28, size.z * 0.55)),
        accentMat
      );
      fin.position.set(center.x + side * size.x * 0.38, bb.max.y + 0.06, center.z);
      fin.userData.isProceduralAddon = true;
      mesh.add(fin);
    }
  }

  if (addons.includes("neon_strip")) {
    // Glowing 3D LED accent lightbar tracing the part's top edge
    const strip = new THREE.Mesh(
      new THREE.BoxGeometry(Math.max(0.25, size.x * 0.88), 0.032, 0.045),
      neonMat
    );
    strip.position.set(center.x, bb.max.y + 0.025, bb.max.z - 0.05);
    strip.userData.isProceduralAddon = true;
    mesh.add(strip);
  }

  if (addons.includes("armor_ribs")) {
    // Sculpted angular mecha/dragon armor ridge plates
    for (let i = 0; i < 3; i++) {
      const rib = new THREE.Mesh(
        new THREE.BoxGeometry(Math.max(0.22, size.x * 0.62), 0.055, Math.max(0.10, size.z * 0.14)),
        accentMat
      );
      rib.position.set(center.x, bb.max.y + 0.03, center.z + (i - 1) * size.z * 0.24);
      rib.userData.isProceduralAddon = true;
      mesh.add(rib);
    }
  }
}
