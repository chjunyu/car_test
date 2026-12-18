import * as THREE from "three";

export interface TrackSpec {
  straightHalfLen: number; // Half-length of each straight segment along Z
  curveRadius: number; // Centerline radius of the two semicircular turns
  trackWidth: number; // Asphalt width
  startX: number; // X coordinate of main straight centerline
  startZ: number; // Z coordinate of start/finish line
}

export const STANDARD_TRACK_SPEC: TrackSpec = {
  straightHalfLen: 36,
  curveRadius: 26,
  trackWidth: 13.5,
  startX: 26,
  startZ: 0,
};

/**
 * Sample a point & unit forward tangent along the closed oval stadium circuit.
 * Parameter t in [0, 1) goes counter-clockwise:
 *  - Main straight at x = +R, z from -L to +L (heading +Z)
 *  - North turn centered at (0, +L), angle 0 -> PI
 *  - Back straight at x = -R, z from +L to -L (heading -Z)
 *  - South turn centered at (0, -L), angle PI -> 2*PI
 */
export function sampleTrackPoint(t: number, spec: TrackSpec = STANDARD_TRACK_SPEC): {
  x: number;
  z: number;
  tx: number;
  tz: number;
  nx: number;
  nz: number;
  isCurve: boolean;
} {
  const { straightHalfLen: L, curveRadius: R } = spec;
  const straightLen = 2 * L;
  const arcLen = Math.PI * R;
  const totalLen = 2 * straightLen + 2 * arcLen;
  let s = (((t % 1) + 1) % 1) * totalLen;

  // 1) Main straight (+X side, moving +Z)
  if (s < straightLen) {
    return { x: R, z: -L + s, tx: 0, tz: 1, nx: 1, nz: 0, isCurve: false };
  }
  s -= straightLen;

  // 2) North semicircle (+Z end, sweeping from +X to -X)
  if (s < arcLen) {
    const a = s / R; // 0 -> PI
    const cosA = Math.cos(a);
    const sinA = Math.sin(a);
    return {
      x: R * cosA,
      z: L + R * sinA,
      tx: -sinA,
      tz: cosA,
      nx: cosA,
      nz: sinA,
      isCurve: true,
    };
  }
  s -= arcLen;

  // 3) Back straight (-X side, moving -Z)
  if (s < straightLen) {
    return { x: -R, z: L - s, tx: 0, tz: -1, nx: -1, nz: 0, isCurve: false };
  }
  s -= straightLen;

  // 4) South semicircle (-Z end, sweeping from -X to +X)
  const a = Math.PI + s / R; // PI -> 2*PI
  const cosA = Math.cos(a);
  const sinA = Math.sin(a);
  return {
    x: R * cosA,
    z: -L + R * sinA,
    tx: -sinA,
    tz: cosA,
    nx: cosA,
    nz: sinA,
    isCurve: true,
  };
}

/**
 * Signed distance from track centerline (positive = outside, negative = inside)
 * plus closest point on centerline for smooth guardrail clamping.
 */
export function evaluateTrackBounds(
  x: number,
  z: number,
  spec: TrackSpec = STANDARD_TRACK_SPEC
): {
  signedDistFromCenter: number;
  clampedX: number;
  clampedZ: number;
  isOffTrack: boolean;
  hitWall: boolean;
} {
  const { straightHalfLen: L, curveRadius: R, trackWidth: W } = spec;
  const maxOffset = W * 0.5 + 2.4; // asphalt half-width + kerb & run-off shoulder
  const asphaltHalf = W * 0.5;

  let cx = 0;
  let cz = 0;
  let radial = 0;
  let dirX = 1;
  let dirZ = 0;

  if (z > L) {
    // North curve centered at (0, L)
    const dx = x;
    const dz = z - L;
    const dist = Math.hypot(dx, dz) || 1;
    dirX = dx / dist;
    dirZ = dz / dist;
    radial = dist - R;
    cx = dirX * R;
    cz = L + dirZ * R;
  } else if (z < -L) {
    // South curve centered at (0, -L)
    const dx = x;
    const dz = z + L;
    const dist = Math.hypot(dx, dz) || 1;
    dirX = dx / dist;
    dirZ = dz / dist;
    radial = dist - R;
    cx = dirX * R;
    cz = -L + dirZ * R;
  } else if (x >= 0) {
    // Main straight (x = +R)
    radial = x - R;
    dirX = 1;
    dirZ = 0;
    cx = R;
    cz = z;
  } else {
    // Back straight (x = -R)
    radial = -x - R;
    dirX = -1;
    dirZ = 0;
    cx = -R;
    cz = z;
  }

  const clampedRadial = Math.max(-maxOffset, Math.min(maxOffset, radial));
  const hitWall = Math.abs(radial) > maxOffset;

  return {
    signedDistFromCenter: radial,
    clampedX: cx + dirX * clampedRadial,
    clampedZ: cz + dirZ * clampedRadial,
    isOffTrack: Math.abs(radial) > asphaltHalf,
    hitWall,
  };
}

function createAsphaltTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#1f242d";
  ctx.fillRect(0, 0, 256, 256);

  // Subtle deterministic asphalt grain
  let seed = 42;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  for (let i = 0; i < 4200; i++) {
    const x = Math.floor(rand() * 256);
    const y = Math.floor(rand() * 256);
    const v = 24 + Math.floor(rand() * 28);
    ctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
    ctx.fillRect(x, y, 2, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 52);
  return tex;
}

function createCheckerTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext("2d")!;
  const cell = 16;
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 16; c++) {
      ctx.fillStyle = (r + c) % 2 === 0 ? "#f8fafc" : "#0f172a";
      ctx.fillRect(c * cell, r * cell, cell, cell);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createBannerTexture(text: string, bg: string, fg: string): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 96;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 96);
  ctx.strokeStyle = "#d4af37";
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, 504, 88);
  ctx.fillStyle = fg;
  ctx.font = "bold 36px system-ui, -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, 256, 49);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds a ribbon BufferGeometry along the closed loop between innerOffset and outerOffset.
 */
function buildTrackRibbonGeometry(
  innerOffset: number,
  outerOffset: number,
  y: number,
  segments: number,
  spec: TrackSpec
): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const p = sampleTrackPoint(t, spec);
    const ix = p.x + p.nx * innerOffset;
    const iz = p.z + p.nz * innerOffset;
    const ox = p.x + p.nx * outerOffset;
    const oz = p.z + p.nz * outerOffset;

    positions.push(ix, y, iz, ox, y, oz);
    normals.push(0, 1, 0, 0, 1, 0);
    uvs.push(0, t, 1, t);

    if (i < segments) {
      const base = i * 2;
      indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

/**
 * Builds the complete Standard Automotive Test Track + Clean Motorsport Deco.
 */
export function buildDriveTrackGroup(spec: TrackSpec = STANDARD_TRACK_SPEC): THREE.Group {
  const root = new THREE.Group();
  root.name = "drive_track_root";
  const { straightHalfLen: L, curveRadius: R, trackWidth: W } = spec;
  const halfW = W * 0.5;

  // 1) Proving Ground Grass Terrain
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(340, 340),
    new THREE.MeshStandardMaterial({ color: 0x1a2e22, roughness: 0.95, metalness: 0.0 })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.04;
  ground.receiveShadow = true;
  root.add(ground);

  // 2) Gravel / Run-Off Shoulder Band around the track
  const runoff = new THREE.Mesh(
    buildTrackRibbonGeometry(-(halfW + 3.2), halfW + 3.2, -0.015, 160, spec),
    new THREE.MeshStandardMaterial({ color: 0x3b3d42, roughness: 0.92, metalness: 0.02 })
  );
  runoff.receiveShadow = true;
  root.add(runoff);

  // 3) Main Asphalt Track Surface
  const asphaltTex = createAsphaltTexture();
  const asphalt = new THREE.Mesh(
    buildTrackRibbonGeometry(-halfW, halfW, 0.0, 180, spec),
    new THREE.MeshStandardMaterial({
      map: asphaltTex,
      roughness: 0.78,
      metalness: 0.06,
    })
  );
  asphalt.receiveShadow = true;
  root.add(asphalt);

  // 4) Crisp White Track Edge Lines (inner & outer)
  const lineMat = new THREE.MeshBasicMaterial({ color: 0xe2e8f0 });
  root.add(new THREE.Mesh(buildTrackRibbonGeometry(-halfW + 0.12, -halfW + 0.34, 0.012, 160, spec), lineMat));
  root.add(new THREE.Mesh(buildTrackRibbonGeometry(halfW - 0.34, halfW - 0.12, 0.012, 160, spec), lineMat));

  // 5) Dashed Centerline + FIA Red/White Kerbs on Curves
  const dashGeo = new THREE.BoxGeometry(0.2, 0.015, 2.2);
  const dashMat = new THREE.MeshBasicMaterial({ color: 0xcbd5e1 });
  const kerbRed = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.65 });
  const kerbWhite = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.65 });
  const kerbGeo = new THREE.BoxGeometry(0.95, 0.055, 2.2);

  const totalSamples = 112;
  for (let i = 0; i < totalSamples; i++) {
    const t = i / totalSamples;
    const p = sampleTrackPoint(t, spec);
    const angle = Math.atan2(p.tx, p.tz);

    // Centerline dash (skip near start/finish checker)
    if (i % 2 === 0 && !(Math.abs(p.x - R) < 2 && Math.abs(p.z) < 4.5)) {
      const dash = new THREE.Mesh(dashGeo, dashMat);
      dash.position.set(p.x, 0.012, p.z);
      dash.rotation.y = angle;
      root.add(dash);
    }

    // Red/White FIA Kerbs along both corners
    if (p.isCurve) {
      const mat = i % 2 === 0 ? kerbRed : kerbWhite;
      for (const side of [-1, 1]) {
        const offset = side * (halfW + 0.45);
        const kerb = new THREE.Mesh(kerbGeo, mat);
        kerb.position.set(p.x + p.nx * offset, 0.02, p.z + p.nz * offset);
        kerb.rotation.y = angle;
        kerb.receiveShadow = true;
        root.add(kerb);
      }
    }
  }

  // 6) Start / Finish Checkered Line + Grid Slots on Main Straight (x = +R, z = 0)
  const checker = new THREE.Mesh(
    new THREE.PlaneGeometry(W - 0.8, 2.4),
    new THREE.MeshBasicMaterial({ map: createCheckerTexture() })
  );
  checker.rotation.x = -Math.PI / 2;
  checker.position.set(R, 0.016, 0);
  root.add(checker);

  // Grid boxes behind start line
  const gridMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
  for (let row = 0; row < 3; row++) {
    const gx = R + (row % 2 === 0 ? -2.8 : 2.8);
    const gz = -4.5 - row * 5.2;
    const bar = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.18), gridMat);
    bar.rotation.x = -Math.PI / 2;
    bar.position.set(gx, 0.015, gz);
    root.add(bar);
  }

  // 7) Start / Finish Gantry Arch + Race Start Lights (Deco)
  const gantry = new THREE.Group();
  const pillarMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.7, roughness: 0.3 });
  const pillarGeo = new THREE.BoxGeometry(0.65, 7.2, 0.65);
  const leftPillar = new THREE.Mesh(pillarGeo, pillarMat);
  leftPillar.position.set(R - halfW - 1.4, 3.6, 0);
  leftPillar.castShadow = true;
  const rightPillar = new THREE.Mesh(pillarGeo, pillarMat);
  rightPillar.position.set(R + halfW + 1.4, 3.6, 0);
  rightPillar.castShadow = true;

  const spanWidth = W + 3.6;
  const banner = new THREE.Mesh(
    new THREE.BoxGeometry(spanWidth, 1.55, 0.55),
    new THREE.MeshStandardMaterial({
      map: createBannerTexture("BIOMORPH PROVING GROUND", "#0f172a", "#facc15"),
      roughness: 0.35,
      metalness: 0.2,
    })
  );
  banner.position.set(R, 6.4, 0);
  banner.castShadow = true;

  // 5 Green/Gold LED Start Lights under gantry
  const lightBoxMat = new THREE.MeshStandardMaterial({ color: 0x0b0f17, roughness: 0.5 });
  const lightBox = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.52, 0.35), lightBoxMat);
  lightBox.position.set(R, 5.25, 0.15);
  gantry.add(leftPillar, rightPillar, banner, lightBox);

  const ledGeo = new THREE.SphereGeometry(0.14, 12, 12);
  const ledMat = new THREE.MeshBasicMaterial({ color: 0x22c55e });
  for (let k = -2; k <= 2; k++) {
    const led = new THREE.Mesh(ledGeo, ledMat);
    led.position.set(R + k * 0.8, 5.25, 0.34);
    gantry.add(led);
  }
  root.add(gantry);

  // 8) Outer & Inner Safety Guardrails (clean metallic barrier posts)
  const railMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.65, roughness: 0.35 });
  const postMat = new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.5, roughness: 0.5 });
  const barrierOffset = halfW + 2.85;
  const railSegCount = 96;
  const postGeo = new THREE.BoxGeometry(0.16, 0.9, 0.16);
  const beamGeo = new THREE.BoxGeometry(0.12, 0.38, 3.6);

  for (let i = 0; i < railSegCount; i++) {
    const t = i / railSegCount;
    const p = sampleTrackPoint(t, spec);
    const angle = Math.atan2(p.tx, p.tz);
    for (const side of [-1, 1]) {
      const bx = p.x + p.nx * (side * barrierOffset);
      const bz = p.z + p.nz * (side * barrierOffset);
      const beam = new THREE.Mesh(beamGeo, railMat);
      beam.position.set(bx, 0.62, bz);
      beam.rotation.y = angle;
      root.add(beam);

      if (i % 2 === 0) {
        const post = new THREE.Mesh(postGeo, postMat);
        post.position.set(bx, 0.45, bz);
        root.add(post);
      }
    }
  }

  // 9) Grandstand & Pit Wall on Main Straight Outer Side (+X)
  const standGroup = new THREE.Group();
  const concreteMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.8 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.4, roughness: 0.4 });
  const seatColors = [0xd4af37, 0x38bdf8, 0xe2e8f0];

  for (let tier = 0; tier < 4; tier++) {
    const step = new THREE.Mesh(
      new THREE.BoxGeometry(1.5, 0.85, 28),
      new THREE.MeshStandardMaterial({ color: seatColors[tier % seatColors.length], roughness: 0.6 })
    );
    step.position.set(R + halfW + 7.2 + tier * 1.45, 0.55 + tier * 0.78, -2);
    step.castShadow = true;
    step.receiveShadow = true;
    standGroup.add(step);
  }
  const standBase = new THREE.Mesh(new THREE.BoxGeometry(7.0, 1.2, 29), concreteMat);
  standBase.position.set(R + halfW + 9.4, 0.6, -2);
  const standRoof = new THREE.Mesh(new THREE.BoxGeometry(8.2, 0.35, 30), roofMat);
  standRoof.position.set(R + halfW + 9.2, 6.4, -2);
  standRoof.rotation.z = 0.14;
  standGroup.add(standBase, standRoof);
  root.add(standGroup);

  // 10) Trackside Streetlight Poles (every 8th sample around outer loop)
  const poleGeo = new THREE.CylinderGeometry(0.11, 0.15, 7.6, 8);
  const armGeo = new THREE.BoxGeometry(2.2, 0.14, 0.14);
  const lampGeo = new THREE.BoxGeometry(0.65, 0.12, 0.28);
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });

  for (let i = 0; i < 16; i++) {
    const t = i / 16;
    const p = sampleTrackPoint(t, spec);
    const angle = Math.atan2(p.tx, p.tz);
    const px = p.x + p.nx * (halfW + 3.6);
    const pz = p.z + p.nz * (halfW + 3.6);

    const poleGroup = new THREE.Group();
    poleGroup.position.set(px, 0, pz);
    poleGroup.rotation.y = angle;

    const pole = new THREE.Mesh(poleGeo, postMat);
    pole.position.y = 3.8;
    const arm = new THREE.Mesh(armGeo, postMat);
    arm.position.set(-1.0, 7.5, 0);
    const lamp = new THREE.Mesh(lampGeo, lampMat);
    lamp.position.set(-1.95, 7.42, 0);

    poleGroup.add(pole, arm, lamp);
    root.add(poleGroup);
  }

  // 11) Minimalist Infield & Trackside Trees + Brake Distance Cones (Deco)
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c4033, roughness: 0.9 });
  const leafMat1 = new THREE.MeshStandardMaterial({ color: 0x166534, roughness: 0.85 });
  const leafMat2 = new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.85 });
  const trunkGeo = new THREE.CylinderGeometry(0.24, 0.34, 2.2, 7);
  const coneGeo1 = new THREE.ConeGeometry(1.7, 3.8, 7);
  const coneGeo2 = new THREE.ConeGeometry(1.3, 3.0, 7);

  const treeCoords: Array<[number, number, number]> = [
    // Infield grove (safely inside inner barrier x in [-12, 12], z in [-28, 28])
    [-8, -22, 1.1], [6, -24, 0.95], [0, -14, 1.25], [-9, -6, 1.0],
    [8, 4, 1.15], [-6, 12, 1.05], [4, 20, 1.2], [-9, 24, 0.9],
    // Outer perimeter trees
    [R + 22, -28, 1.3], [R + 24, 26, 1.15], [-R - 18, -22, 1.2],
    [-R - 20, 6, 1.1], [-R - 18, 28, 1.25], [0, L + R + 14, 1.3],
    [16, L + R + 12, 1.05], [-16, -L - R - 13, 1.15], [14, -L - R - 14, 1.2],
  ];

  for (const [tx, tz, sc] of treeCoords) {
    const tree = new THREE.Group();
    const trunk = new THREE.Mesh(trunkGeo, trunkMat);
    trunk.position.y = 1.1;
    const crown1 = new THREE.Mesh(coneGeo1, leafMat1);
    crown1.position.y = 3.4;
    const crown2 = new THREE.Mesh(coneGeo2, leafMat2);
    crown2.position.y = 5.1;
    tree.add(trunk, crown1, crown2);
    tree.position.set(tx, 0, tz);
    tree.scale.setScalar(sc);
    root.add(tree);
  }

  // Braking marker boards (100m / 50m before North & South turns)
  const boardGeo = new THREE.BoxGeometry(0.18, 1.1, 1.4);
  const boardMat100 = new THREE.MeshStandardMaterial({
    map: createBannerTexture("100m", "#ffffff", "#0f172a"),
    roughness: 0.5,
  });
  const boardMat50 = new THREE.MeshStandardMaterial({
    map: createBannerTexture("50m", "#facc15", "#0f172a"),
    roughness: 0.5,
  });
  const markers: Array<[number, number, THREE.Material]> = [
    [R + halfW + 1.8, L - 16, boardMat100],
    [R + halfW + 1.8, L - 8, boardMat50],
    [-R - halfW - 1.8, -L + 16, boardMat100],
    [-R - halfW - 1.8, -L + 8, boardMat50],
  ];
  for (const [mx, mz, mat] of markers) {
    const b = new THREE.Mesh(boardGeo, mat);
    b.position.set(mx, 0.75, mz);
    root.add(b);
  }

  return root;
}
