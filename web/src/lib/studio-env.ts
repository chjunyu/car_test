import * as THREE from "three";

/**
 * Generates a high-contrast Automotive Photography Studio HDRI-style environment map
 * using overhead softbox light strips and side rim panels, baked via PMREMGenerator.
 * Produces sleek, continuous showroom highlight ribbons on glossy car paint & glass.
 */
export function buildAutomotiveStudioEnvTexture(renderer: THREE.WebGLRenderer): {
  texture: THREE.Texture;
  pmrem: THREE.PMREMGenerator;
} {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x0b1019);

  // Dark studio dome / walls
  const room = new THREE.Mesh(
    new THREE.BoxGeometry(24, 12, 24),
    new THREE.MeshBasicMaterial({ color: 0x0e1420, side: THREE.BackSide })
  );
  room.position.y = 5;
  envScene.add(room);

  // 3 Overhead Long Automotive Softbox Light Ribbons (Signature Luxury Showroom Reflections)
  const brightWhite = new THREE.MeshBasicMaterial({ color: new THREE.Color(4.5, 4.5, 4.8) });
  const warmAccent = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 2.8, 2.2) });
  const coolRim = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.4, 2.6, 4.2) });

  const centerStrip = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 15.0), brightWhite);
  centerStrip.position.set(0, 9.8, 0);
  centerStrip.rotation.x = Math.PI / 2;
  envScene.add(centerStrip);

  for (const sx of [-4.8, 4.8]) {
    const sideStrip = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 14.0), brightWhite);
    sideStrip.position.set(sx, 8.6, 0);
    sideStrip.rotation.x = Math.PI / 2;
    sideStrip.rotation.y = sx > 0 ? -0.35 : 0.35;
    envScene.add(sideStrip);
  }

  // Left & Right Horizontal Softbox Bounce Panels (creates crisp body-side waist highlights)
  const leftPanel = new THREE.Mesh(new THREE.PlaneGeometry(14.0, 2.2), coolRim);
  leftPanel.position.set(-10.5, 3.2, 0);
  leftPanel.rotation.y = Math.PI / 2;
  envScene.add(leftPanel);

  const rightPanel = new THREE.Mesh(new THREE.PlaneGeometry(14.0, 2.2), warmAccent);
  rightPanel.position.set(10.5, 3.2, 0);
  rightPanel.rotation.y = -Math.PI / 2;
  envScene.add(rightPanel);

  // Front & Rear Overhead Fill Strips
  const frontFill = new THREE.Mesh(new THREE.PlaneGeometry(10.0, 2.0), brightWhite);
  frontFill.position.set(0, 5.5, 10.5);
  frontFill.rotation.y = Math.PI;
  envScene.add(frontFill);

  const rearFill = new THREE.Mesh(new THREE.PlaneGeometry(10.0, 1.8), coolRim);
  rearFill.position.set(0, 4.8, -10.5);
  envScene.add(rearFill);

  const rt = pmrem.fromScene(envScene, 0.025);
  return { texture: rt.texture, pmrem };
}

/**
 * Checks if a loaded GLTF scene is our built-in procedural car or an external/AI-reconstructed model.
 */
export function isProceduralCarScene(root: THREE.Object3D): boolean {
  let found = false;
  root.traverse((obj) => {
    if (obj.name === "part_hood" || obj.name === "part_wheels") {
      found = true;
    }
  });
  return found;
}

/**
 * Auto-normalizes ANY external Sketchfab/Blender or Hunyuan3D-2mv .glb car model:
 * - Rotates so longest horizontal axis runs along Z
 * - Uniformly scales to real-world targetLengthM (default 4.45m)
 * - Centers X/Z at 0 and grounds tires flush on y = 0
 */
export function normalizeExternalGlbRoot(root: THREE.Object3D, targetLengthM = 4.45): void {
  if (isProceduralCarScene(root)) return;

  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  if (box.isEmpty()) return;

  const size = new THREE.Vector3();
  box.getSize(size);

  // Rotate 90° around Y if the car was exported sideways along X
  if (size.x > size.z * 1.15) {
    root.rotation.y += Math.PI / 2;
    root.updateMatrixWorld(true);
    box.setFromObject(root);
    box.getSize(size);
  }

  const longestHoriz = Math.max(size.x, size.z, 0.001);
  const scale = targetLengthM / longestHoriz;
  root.scale.multiplyScalar(scale);
  root.updateMatrixWorld(true);

  const scaledBox = new THREE.Box3().setFromObject(root);
  const center = new THREE.Vector3();
  scaledBox.getCenter(center);

  root.position.x -= center.x;
  root.position.z -= center.z;
  root.position.y -= scaledBox.min.y;
  root.updateMatrixWorld(true);
}

/**
 * Upgrades materials on any loaded .glb car to dual-layer automotive clearcoat PBR
 * and realistic tinted refractive glass, while preserving all external textures/maps.
 */
export function enhanceAutomotiveMaterials(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh) || !(obj.material instanceof THREE.MeshStandardMaterial)) return;
    obj.castShadow = true;
    obj.receiveShadow = true;

    const orig = obj.material;
    const lowerName = `${obj.name} ${orig.name}`.toLowerCase();
    const isGlass =
      lowerName.includes("glass") ||
      lowerName.includes("window") ||
      lowerName.includes("windshield") ||
      lowerName.includes("sunroof") ||
      (orig.transparent && orig.opacity < 0.85);
    const isTire =
      lowerName.includes("tire") ||
      lowerName.includes("tyre") ||
      lowerName.includes("rubber") ||
      obj.name === "part_wheels";

    const phys = new THREE.MeshPhysicalMaterial({
      color: orig.color.clone(),
      map: orig.map,
      normalMap: orig.normalMap,
      roughnessMap: orig.roughnessMap,
      metalnessMap: orig.metalnessMap,
      aoMap: orig.aoMap,
      emissive: orig.emissive.clone(),
      emissiveMap: orig.emissiveMap,
      emissiveIntensity: orig.emissiveIntensity,
      metalness: isGlass ? 0.1 : isTire ? 0.05 : Math.max(orig.metalness, 0.35),
      roughness: isGlass ? 0.05 : isTire ? 0.88 : Math.min(orig.roughness, 0.32),
      clearcoat: isTire ? 0.0 : isGlass ? 1.0 : 1.0,
      clearcoatRoughness: isTire ? 0.9 : 0.04,
      reflectivity: 1.0,
      envMapIntensity: isTire ? 0.45 : isGlass ? 2.4 : 2.1,
      transparent: isGlass ? true : orig.transparent,
      opacity: isGlass ? Math.min(orig.opacity, 0.62) : orig.opacity,
      transmission: isGlass ? 0.48 : 0.0,
      ior: isGlass ? 1.52 : 1.5,
      side: THREE.DoubleSide,
    });

    obj.material = phys;
    obj.userData.baseColor = phys.color.clone();
    obj.userData.baseMetalness = phys.metalness;
    obj.userData.baseRoughness = phys.roughness;
    obj.userData.baseEmissive = phys.emissive.clone();
    obj.userData.baseOpacity = phys.opacity;
    obj.userData.baseTransparent = phys.transparent;
    obj.userData.origColor = phys.color.clone();
    obj.userData.origOpacity = phys.opacity;
    obj.userData.origTransparent = phys.transparent;
  });
}
