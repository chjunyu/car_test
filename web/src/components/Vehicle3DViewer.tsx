"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type { GodotMode, VehicleConfig } from "@/lib/godot-bridge";
import {
  resolveChassisGlbUrl,
  type DetachablePartMeta,
  type PartOverride,
  type VehicleSkeleton24,
} from "@/lib/api";
import {
  buildBiwChassisGroup,
  buildExteriorBespokeExtras,
  buildIndexedAnchorShaderMesh,
  buildInteriorGroup,
  getProceduralPatternTexture,
  syncPartAddons,
  type VehicleViewLayer,
} from "@/lib/vehicle-layers";
import { RIM_FINISH_HEX, type BespokeConfig } from "@/lib/bespoke-config";

interface Vehicle3DViewerProps {
  config: VehicleConfig;
  bespoke: BespokeConfig;
  mode: GodotMode | "detach" | "bespoke";
  viewLayer: VehicleViewLayer;
  bayWidth: number;
  doorAngle: number;
  isColliding: boolean;
  showSkeleton: boolean;
  skeleton: VehicleSkeleton24 | null;
  detachableParts: DetachablePartMeta[];
  explodeAmount: number;
  selectedPartId: string | null;
  popSelectedPart: boolean;
  isolateSelected: boolean;
  partOverrides: Record<string, PartOverride>;
  onSelectPart?: (partId: string) => void;
  onAvailablePartsLoaded?: (partIds: string[]) => void;
}

const GROUP_COLORS: Record<string, number> = {
  wheels: 0x22d3ee,
  pillars: 0xfacc15,
  lights: 0xfb923c,
  mirrors: 0xc084fc,
  doors: 0x34d399,
  mounts: 0xf43f5e,
};

const SKELETON_EDGES: Array<[string, string]> = [
  ["KP01", "KP02"], ["KP03", "KP04"], ["KP01", "KP03"], ["KP02", "KP04"],
  ["KP05", "KP06"], ["KP07", "KP08"], ["KP09", "KP10"],
  ["KP05", "KP07"], ["KP07", "KP09"], ["KP06", "KP08"], ["KP08", "KP10"],
  ["KP11", "KP12"], ["KP13", "KP14"],
  ["KP15", "KP16"],
  ["KP17", "KP18"], ["KP19", "KP20"],
  ["KP24", "KP21"], ["KP21", "KP22"], ["KP22", "KP23"],
];

export function Vehicle3DViewer({
  config,
  bespoke,
  mode,
  viewLayer,
  bayWidth,
  doorAngle,
  isColliding,
  showSkeleton,
  skeleton,
  detachableParts,
  explodeAmount,
  selectedPartId,
  popSelectedPart,
  isolateSelected,
  partOverrides,
  onSelectPart,
  onAvailablePartsLoaded,
}: Vehicle3DViewerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [loadingModel, setLoadingModel] = useState(true);

  const carGroupRef = useRef<THREE.Group | null>(null);
  const exteriorRootRef = useRef<THREE.Group | null>(null);
  const extrasRootRef = useRef<THREE.Group | null>(null);
  const interiorRootRef = useRef<THREE.Group | null>(null);
  const biwRootRef = useRef<THREE.Group | null>(null);
  const shaderRootRef = useRef<THREE.Group | null>(null);
  const skeletonGroupRef = useRef<THREE.Group | null>(null);
  const windGroupRef = useRef<THREE.Group | null>(null);
  const safetyGroupRef = useRef<THREE.Group | null>(null);
  const leftParkedRef = useRef<THREE.Mesh | null>(null);
  const rightParkedRef = useRef<THREE.Mesh | null>(null);
  const modeRef = useRef<GodotMode | "detach" | "bespoke">(mode);
  const onSelectPartRef = useRef(onSelectPart);
  const loadedUrlRef = useRef<string>("");

  modeRef.current = mode;
  onSelectPartRef.current = onSelectPart;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#070a10");
    scene.fog = new THREE.Fog("#070a10", 16, 42);

    const camera = new THREE.PerspectiveCamera(
      40,
      container.clientWidth / Math.max(1, container.clientHeight),
      0.1,
      100
    );
    camera.position.set(5.1, 2.4, 5.6);

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.22;
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    // Studio IBL Reflection Map (gives real glossy clearcoat showroom reflections!)
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.03).texture;
    scene.environment = envTex;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.minDistance = 2.5;
    controls.maxDistance = 14.0;
    controls.maxPolarAngle = Math.PI * 0.49;
    controls.target.set(0, 0.76, 0);

    // Luxury Showroom Lighting with Real-Time Soft Shadows
    scene.add(new THREE.HemisphereLight(0xf8fafc, 0x0f172a, 0.85));
    const keyLight = new THREE.DirectionalLight(0xffffff, 2.3);
    keyLight.position.set(5.5, 11, 6.5);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.width = 2048;
    keyLight.shadow.mapSize.height = 2048;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 26;
    keyLight.shadow.camera.left = -5;
    keyLight.shadow.camera.right = 5;
    keyLight.shadow.camera.top = 5;
    keyLight.shadow.camera.bottom = -5;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 1.25);
    rimLight.position.set(-7, 5.5, -6);
    scene.add(rimLight);

    // Luxury Circular Showroom Turntable Plinth
    const plinth = new THREE.Mesh(
      new THREE.CylinderGeometry(3.8, 4.0, 0.12, 64),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.16, metalness: 0.12 })
    );
    plinth.position.y = -0.06;
    plinth.receiveShadow = true;
    scene.add(plinth);

    // Soft under-car contact shadow (grounds the car realistically on the white turntable)
    const contactShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(2.35, 5.0),
      new THREE.MeshBasicMaterial({ color: 0x05070b, transparent: true, opacity: 0.42, depthWrite: false })
    );
    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.y = 0.008;
    scene.add(contactShadow);

    const plinthRing = new THREE.Mesh(
      new THREE.RingGeometry(3.82, 3.92, 64),
      new THREE.MeshBasicMaterial({ color: 0xd4af37, side: THREE.DoubleSide })
    );
    plinthRing.rotation.x = -Math.PI / 2;
    plinthRing.position.y = 0.005;
    scene.add(plinthRing);

    // Outer dark showroom floor + subtle grid
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(18, 48),
      new THREE.MeshStandardMaterial({ color: 0x0b0f17, roughness: 0.42, metalness: 0.35 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.11;
    scene.add(floor);

    // Overhead Showroom Spotlight Halo
    const halo = new THREE.Mesh(
      new THREE.TorusGeometry(4.2, 0.04, 12, 64),
      new THREE.MeshBasicMaterial({ color: 0xf8fafc })
    );
    halo.rotation.x = Math.PI / 2;
    halo.position.y = 4.6;
    scene.add(halo);

    // Main Car Assembly Root (rotates together)
    const carGroup = new THREE.Group();
    scene.add(carGroup);
    carGroupRef.current = carGroup;

    const exteriorRoot = new THREE.Group();
    const extrasRoot = new THREE.Group();
    const interiorRoot = new THREE.Group();
    const biwRoot = new THREE.Group();
    const shaderRoot = new THREE.Group();
    const skeletonGroup = new THREE.Group();
    carGroup.add(exteriorRoot, extrasRoot, interiorRoot, biwRoot, shaderRoot, skeletonGroup);

    exteriorRootRef.current = exteriorRoot;
    extrasRootRef.current = extrasRoot;
    interiorRootRef.current = interiorRoot;
    biwRootRef.current = biwRoot;
    shaderRootRef.current = shaderRoot;
    skeletonGroupRef.current = skeletonGroup;

    // Wind Tunnel Airflow Ribbons
    const windGroup = new THREE.Group();
    windGroup.visible = false;
    const streakGeo = new THREE.BoxGeometry(0.03, 0.03, 1.35);
    for (let i = 0; i < 42; i++) {
      const streak = new THREE.Mesh(
        streakGeo,
        new THREE.MeshBasicMaterial({ color: i % 3 === 0 ? 0x22d3ee : 0x38bdf8, transparent: true, opacity: 0.78 })
      );
      streak.position.set(((i % 7) - 3) * 0.42, 0.35 + Math.floor(i / 7) * 0.28, ((i * 1.13) % 8) - 4);
      windGroup.add(streak);
    }
    scene.add(windGroup);
    windGroupRef.current = windGroup;

    // Door Safety Adjacent Parked Cars
    const safetyGroup = new THREE.Group();
    safetyGroup.visible = false;
    const refGeo = new THREE.BoxGeometry(1.84, 1.25, 4.35);
    const refMat = new THREE.MeshStandardMaterial({ color: 0x334155, transparent: true, opacity: 0.72, roughness: 0.4 });
    const leftCar = new THREE.Mesh(refGeo, refMat.clone());
    leftCar.position.set(-2.12, 0.65, 0);
    const rightCar = new THREE.Mesh(refGeo, refMat.clone());
    rightCar.position.set(2.12, 0.65, 0);
    safetyGroup.add(leftCar, rightCar);
    scene.add(safetyGroup);
    safetyGroupRef.current = safetyGroup;
    leftParkedRef.current = leftCar;
    rightParkedRef.current = rightCar;

    // Click-to-select Raycaster
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downX = 0;
    let downY = 0;

    const onPointerDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
    };
    const onPointerUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return;
      if (!onSelectPartRef.current || !exteriorRoot.visible) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(exteriorRoot.children, true);
      for (const hit of hits) {
        if (hit.object.name.startsWith("part_") && hit.object.visible) {
          onSelectPartRef.current(hit.object.name);
          break;
        }
      }
    };
    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    renderer.domElement.addEventListener("pointerup", onPointerUp);

    const handleResize = () => {
      if (!container) return;
      camera.aspect = container.clientWidth / Math.max(1, container.clientHeight);
      camera.updateProjectionMatrix();
      renderer.setSize(container.clientWidth, container.clientHeight);
    };
    window.addEventListener("resize", handleResize);

    let rafId = 0;
    const clock = new THREE.Clock();
    const animate = () => {
      rafId = requestAnimationFrame(animate);
      const dt = Math.min(clock.getDelta(), 0.05);
      if (modeRef.current === "garage") {
        carGroup.rotation.y += dt * 0.24;
      } else if (modeRef.current === "door_safety" || modeRef.current === "wind_tunnel") {
        carGroup.rotation.y = THREE.MathUtils.lerp(carGroup.rotation.y, 0, dt * 6);
      }
      if (windGroup.visible) {
        for (const child of windGroup.children) {
          child.position.z -= dt * 11.5;
          if (child.position.z < -4.2) child.position.z = 4.2;
        }
      }
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", handleResize);
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("pointerup", onPointerUp);
      loadedUrlRef.current = "";
      envTex.dispose();
      pmrem.dispose();
      controls.dispose();
      renderer.dispose();
    };
  }, []);

  // Load 31-part Exterior .glb (StrictMode-safe)
  useEffect(() => {
    const glbUrl = resolveChassisGlbUrl(config.chassis_id);
    const exteriorRoot = exteriorRootRef.current;
    if (!exteriorRoot) return;

    let cancelled = false;
    loadedUrlRef.current = glbUrl;
    setLoadingModel(true);

    const loader = new GLTFLoader();
    loader.load(
      glbUrl,
      (gltf) => {
        if (cancelled || exteriorRootRef.current !== exteriorRoot) return;
        while (exteriorRoot.children.length > 0) exteriorRoot.remove(exteriorRoot.children[0]);

        const foundParts: string[] = [];
        gltf.scene.traverse((obj) => {
          obj.userData.basePos = obj.position.clone();
          if (obj.name.startsWith("part_")) foundParts.push(obj.name);
          if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial) {
            obj.castShadow = true;
            obj.receiveShadow = true;
            const orig = obj.material;
            const isTire = obj.name === "part_wheels";
            const phys = new THREE.MeshPhysicalMaterial({
              color: orig.color.clone(),
              metalness: orig.metalness,
              roughness: orig.roughness,
              emissive: orig.emissive.clone(),
              transparent: orig.transparent,
              opacity: orig.opacity,
              clearcoat: isTire ? 0.0 : 1.0,
              clearcoatRoughness: isTire ? 0.9 : 0.04,
              reflectivity: 1.0,
              envMapIntensity: isTire ? 0.5 : 1.8,
              side: THREE.DoubleSide,
            });
            obj.material = phys;
            obj.userData.baseColor = phys.color.clone();
            obj.userData.baseMetalness = phys.metalness;
            obj.userData.baseRoughness = phys.roughness;
            obj.userData.baseEmissive = phys.emissive.clone();
            obj.userData.baseOpacity = phys.opacity;
            obj.userData.baseTransparent = phys.transparent;
          }
        });
        onAvailablePartsLoaded?.(foundParts);
        exteriorRoot.add(gltf.scene);
        applyLiveVisuals(
          exteriorRoot,
          config,
          bespoke,
          viewLayer,
          mode === "door_safety" ? doorAngle : 0,
          isColliding,
          showSkeleton,
          detachableParts,
          explodeAmount,
          selectedPartId,
          popSelectedPart,
          isolateSelected,
          partOverrides
        );
        setLoadingModel(false);
      },
      undefined,
      (err) => {
        if (!cancelled) {
          console.error("GLTFLoader error:", glbUrl, err);
          setLoadingModel(false);
        }
      }
    );

    return () => {
      cancelled = true;
    };
  }, [config.chassis_id]);

  // Rebuild Procedural Interior, Bespoke Extras, BIW Chassis, Indexed+RBF Shader, and 24-Point Skeleton
  useEffect(() => {
    const extrasRoot = extrasRootRef.current;
    const interiorRoot = interiorRootRef.current;
    const biwRoot = biwRootRef.current;
    const shaderRoot = shaderRootRef.current;
    const skelGroup = skeletonGroupRef.current;
    if (!extrasRoot || !interiorRoot || !biwRoot || !shaderRoot || !skelGroup) return;

    while (extrasRoot.children.length > 0) extrasRoot.remove(extrasRoot.children[0]);
    while (interiorRoot.children.length > 0) interiorRoot.remove(interiorRoot.children[0]);
    while (biwRoot.children.length > 0) biwRoot.remove(biwRoot.children[0]);
    while (shaderRoot.children.length > 0) shaderRoot.remove(shaderRoot.children[0]);
    while (skelGroup.children.length > 0) skelGroup.remove(skelGroup.children[0]);

    extrasRoot.add(buildExteriorBespokeExtras(skeleton, bespoke));
    interiorRoot.add(buildInteriorGroup(skeleton, bespoke));
    biwRoot.add(buildBiwChassisGroup(skeleton));
    shaderRoot.add(buildIndexedAnchorShaderMesh(skeleton, config.paint.primary_hex, config.paint.secondary_hex));

    if (skeleton) {
      const sphereGeo = new THREE.SphereGeometry(0.06, 14, 14);
      const kpPosMap = new Map<string, THREE.Vector3>();
      for (const kp of skeleton.keypoints) {
        const pos = new THREE.Vector3(kp.xyz[0], kp.xyz[1], kp.xyz[2]);
        kpPosMap.set(kp.id, pos);
        const nodeMesh = new THREE.Mesh(
          sphereGeo,
          new THREE.MeshBasicMaterial({ color: GROUP_COLORS[kp.group] ?? 0xffffff, depthTest: false })
        );
        nodeMesh.position.copy(pos);
        nodeMesh.renderOrder = 10;
        skelGroup.add(nodeMesh);
      }
      const linePoints: THREE.Vector3[] = [];
      for (const [a, b] of SKELETON_EDGES) {
        const pa = kpPosMap.get(a);
        const pb = kpPosMap.get(b);
        if (pa && pb) linePoints.push(pa, pb);
      }
      if (linePoints.length > 0) {
        const lines = new THREE.LineSegments(
          new THREE.BufferGeometry().setFromPoints(linePoints),
          new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.85, depthTest: false })
        );
        lines.renderOrder = 9;
        skelGroup.add(lines);
      }
    }
  }, [skeleton, config.paint.primary_hex, config.paint.secondary_hex, bespoke]);

  // Apply Layer Visibility + Live Visuals
  useEffect(() => {
    const carGroup = carGroupRef.current;
    const exteriorRoot = exteriorRootRef.current;
    const extrasRoot = extrasRootRef.current;
    const interiorRoot = interiorRootRef.current;
    const biwRoot = biwRootRef.current;
    const shaderRoot = shaderRootRef.current;

    if (carGroup) carGroup.position.y = config.suspension_offset;

    if (exteriorRoot) {
      exteriorRoot.visible = viewLayer === "exterior" || viewLayer === "interior";
      applyLiveVisuals(
        exteriorRoot,
        config,
        bespoke,
        viewLayer,
        mode === "door_safety" ? doorAngle : 0,
        isColliding,
        showSkeleton,
        detachableParts,
        explodeAmount,
        selectedPartId,
        popSelectedPart,
        isolateSelected,
        partOverrides
      );
    }
    if (extrasRoot) {
      extrasRoot.visible = viewLayer === "exterior" && explodeAmount < 0.05;
    }
    if (interiorRoot) {
      interiorRoot.visible = viewLayer === "interior" || (viewLayer === "exterior" && explodeAmount > 0.15);
    }
    if (biwRoot) {
      biwRoot.visible = viewLayer === "biw_chassis" || viewLayer === "interior";
    }
    if (shaderRoot) {
      shaderRoot.visible = viewLayer === "indexed_shader";
    }
    if (skeletonGroupRef.current) {
      skeletonGroupRef.current.visible = showSkeleton || viewLayer === "indexed_shader";
    }
    if (windGroupRef.current) windGroupRef.current.visible = mode === "wind_tunnel";
    if (safetyGroupRef.current && leftParkedRef.current && rightParkedRef.current) {
      safetyGroupRef.current.visible = mode === "door_safety";
      const offsetX = bayWidth * 0.5 + 0.92;
      leftParkedRef.current.position.x = -offsetX;
      rightParkedRef.current.position.x = offsetX;
      const warnColor = isColliding ? 0xef4444 : 0x334155;
      (leftParkedRef.current.material as THREE.MeshStandardMaterial).color.setHex(warnColor);
      (rightParkedRef.current.material as THREE.MeshStandardMaterial).color.setHex(warnColor);
    }
  }, [
    config,
    bespoke,
    mode,
    viewLayer,
    bayWidth,
    doorAngle,
    isColliding,
    showSkeleton,
    detachableParts,
    explodeAmount,
    selectedPartId,
    popSelectedPart,
    isolateSelected,
    partOverrides,
  ]);

  const activePartMeta = detachableParts.find((p) => p.id === selectedPartId);

  return (
    <div className="relative h-[460px] w-full overflow-hidden bg-carbon-950">
      <div ref={containerRef} className="h-full w-full cursor-grab active:cursor-grabbing" />
      {loadingModel && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/50 text-xs text-gold-400">
          Loading High-Precision 3D Showroom Model...
        </div>
      )}
      {popSelectedPart && activePartMeta && viewLayer === "exterior" && (
        <div className="pointer-events-none absolute left-3 top-3 rounded-lg border border-gold-500/50 bg-black/80 px-3 py-1.5 text-[11px] text-gold-300 backdrop-blur">
          当前弹出部件：<strong>{activePartMeta.label_zh}</strong> ({activePartMeta.label_en}) • {activePartMeta.anchor_kp}
        </div>
      )}
      {viewLayer === "indexed_shader" && (
        <div className="pointer-events-none absolute left-3 top-3 rounded-lg border border-cyan-500/40 bg-black/80 px-3 py-1.5 text-[11px] text-cyan-300 backdrop-blur">
          Indexed BufferGeometry (24 Vertices = 288 Bytes) + GLSL RBF Distance-Field Shader • 0 Textures
        </div>
      )}
      {(showSkeleton || viewLayer === "indexed_shader") && (
        <div className="pointer-events-none absolute right-3 top-3 flex flex-wrap gap-1.5 rounded-lg bg-black/75 px-2.5 py-1.5 text-[10px] backdrop-blur">
          <span className="text-cyan-400">● Wheels</span>
          <span className="text-yellow-400">● A/B/C Pillars</span>
          <span className="text-emerald-400">● Doors</span>
          <span className="text-purple-400">● Mirrors</span>
          <span className="text-rose-400">● AI Mounts</span>
        </div>
      )}
      <div className="pointer-events-none absolute bottom-3 left-3 rounded-lg bg-black/65 px-2.5 py-1 text-[11px] text-slate-300 backdrop-blur">
        Drag to orbit 360° • Click any part in 3D or sidebar to pop it out &amp; inspect • Scroll to zoom
      </div>
    </div>
  );
}

function applyLiveVisuals(
  exteriorRoot: THREE.Group,
  config: VehicleConfig,
  bespoke: BespokeConfig,
  viewLayer: VehicleViewLayer,
  doorAngleDeg: number,
  isColliding: boolean,
  xrayMode: boolean,
  detachableParts: DetachablePartMeta[],
  explodeAmount: number,
  selectedPartId: string | null,
  popSelectedPart: boolean,
  isolateSelected: boolean,
  partOverrides: Record<string, PartOverride>
) {
  const bodyPaintColor = new THREE.Color(config.paint.primary_hex);
  const doorRad = (doorAngleDeg * Math.PI) / 180;
  const metaMap = new Map(detachableParts.map((p) => [p.id, p]));
  const isInteriorCutaway = viewLayer === "interior";
  const isOriginal = bespoke.baseMode === "original";
  const rimSpec = RIM_FINISH_HEX[bespoke.rimFinish];

  exteriorRoot.traverse((obj) => {
    if (!obj.name.startsWith("part_")) return;
    const meta = metaMap.get(obj.name);
    const override = isOriginal ? undefined : partOverrides[obj.name];
    const isSelected = selectedPartId === obj.name;

    obj.visible = !override?.detached;

    const basePos = obj.userData.basePos as THREE.Vector3 | undefined;
    if (basePos && meta) {
      // Single-part Pop-Out: when user clicks a part in sidebar/3D, pop ONLY that part outward!
      const singlePop = popSelectedPart && isSelected ? 0.58 : 0.0;
      const effExplode = Math.max(explodeAmount, singlePop);
      const [ex, ey, ez] = meta.explode_vec;
      obj.position.set(
        basePos.x + ex * effExplode,
        basePos.y + ey * effExplode,
        basePos.z + ez * effExplode
      );
    }

    if (obj.name === "part_door_left") obj.rotation.y = -doorRad;
    else if (obj.name === "part_door_right") obj.rotation.y = doorRad;

    // Apply per-part 3D geometry scale or wheel size scale
    if (override?.scale && override.scale.length === 3) {
      obj.scale.set(override.scale[0], override.scale[1], override.scale[2]);
    } else if (obj.name === "part_rims") {
      const wheelScale = 0.92 + (bespoke.wheelSize - 18) * 0.04;
      obj.scale.set(1, wheelScale, wheelScale);
    } else {
      obj.scale.set(1, 1, 1);
    }

    if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial) {
      const mat = obj.material;
      const isSelected = selectedPartId === obj.name;

      if (meta?.paintable) {
        mat.color.copy(bodyPaintColor);
        mat.metalness = config.paint.metallic;
        mat.roughness = config.paint.roughness;
      } else if (obj.userData.baseColor) {
        mat.color.copy(obj.userData.baseColor);
        mat.metalness = obj.userData.baseMetalness ?? 0.5;
        mat.roughness = obj.userData.baseRoughness ?? 0.35;
      }

      if (obj.userData.baseEmissive) {
        mat.emissive.copy(obj.userData.baseEmissive);
        mat.emissiveIntensity = 1.0;
      }

      // Apply Bespoke Exterior Options (Rims, Calipers, Lighting, Chrome/Black Package, Privacy Glass, Mirrors)
      if (obj.name === "part_rims") {
        mat.color.set(rimSpec.hex);
        mat.metalness = rimSpec.metalness;
        mat.roughness = rimSpec.roughness;
      } else if (obj.name === "part_brake_calipers") {
        mat.color.set(bespoke.caliperColor);
        mat.metalness = 0.65;
        mat.roughness = 0.25;
      } else if (obj.name === "part_headlights") {
        if (bespoke.headlightStyle === "laser_blue") {
          mat.color.set("#38bdf8");
          mat.emissive.set("#0ea5e9");
          mat.emissiveIntensity = 1.9;
        } else if (bespoke.headlightStyle === "smoked_black") {
          mat.color.set("#1e293b");
          mat.emissive.set("#64748b");
          mat.emissiveIntensity = 0.5;
        } else {
          mat.color.set("#f8fafc");
          mat.emissive.set("#e0f2fe");
          mat.emissiveIntensity = bespoke.headlightStyle === "matrix_led" ? 1.5 : 1.0;
        }
      } else if (obj.name === "part_taillights") {
        if (bespoke.taillightStyle === "smoked_clear") {
          mat.color.set("#475569");
          mat.emissive.set("#ef4444");
          mat.emissiveIntensity = 0.7;
        } else {
          mat.color.set("#ef4444");
          mat.emissive.set("#dc2626");
          mat.emissiveIntensity = bespoke.taillightStyle === "dynamic_sequential" ? 1.8 : 1.2;
        }
      } else if (
        obj.name === "part_grille" ||
        obj.name === "part_door_handles" ||
        obj.name === "part_roof_rails" ||
        obj.name === "part_exhaust_tips" ||
        obj.name === "part_front_splitter" ||
        obj.name === "part_side_skirts"
      ) {
        if (bespoke.trimPackage === "chrome") {
          mat.color.set("#e2e8f0");
          mat.metalness = 0.96;
          mat.roughness = 0.12;
        } else {
          mat.color.set("#111318");
          mat.metalness = 0.45;
          mat.roughness = 0.28;
        }
      } else if (obj.name === "part_side_mirrors") {
        if (bespoke.mirrorShell === "carbon") {
          mat.color.set("#1e293b");
          mat.metalness = 0.55;
          mat.roughness = 0.3;
        } else if (bespoke.mirrorShell === "gloss_black") {
          mat.color.set("#090b0f");
          mat.metalness = 0.8;
          mat.roughness = 0.12;
        }
      }

      if (override?.color) mat.color.set(override.color);
      if (override?.material === "carbon") {
        mat.color.set(override.color || "#1e293b");
        mat.metalness = 0.55;
        mat.roughness = 0.32;
      } else if (override?.material === "matte") {
        mat.metalness = 0.15;
        mat.roughness = 0.82;
      } else if (override?.material === "chrome") {
        mat.metalness = 0.96;
        mat.roughness = 0.12;
      } else if (override?.material === "emissive") {
        mat.emissive.set(override.color || "#22d3ee");
        mat.emissiveIntensity = 1.4;
      }

      const patternTex = getProceduralPatternTexture(
        override?.pattern,
        override?.color || config.paint.primary_hex
      );
      if (mat.map !== patternTex) {
        mat.map = patternTex;
        mat.needsUpdate = true;
      }

      syncPartAddons(obj, override?.addons, override?.color || config.paint.primary_hex);

      if ((obj.name === "part_door_left" || obj.name === "part_door_right") && isColliding && doorAngleDeg > 0) {
        mat.color.set("#ef4444");
      }

      const keepSolidInCutaway =
        obj.name === "part_wheels" || obj.name === "part_rims" || obj.name === "part_brake_calipers";

      if (isInteriorCutaway && !keepSolidInCutaway) {
        mat.color.set("#e2e8f0");
        mat.transparent = true;
        mat.opacity = 0.18;
        mat.depthWrite = false;
      } else if (obj.name === "part_side_windows" || obj.name === "part_rear_windshield") {
        mat.color.set("#070b12");
        mat.transparent = true;
        mat.opacity = 0.35 + (bespoke.privacyGlass / 100) * 0.6;
        mat.depthWrite = false;
      } else if (isSelected && !isInteriorCutaway && !isOriginal) {
        mat.emissive.set("#d4af37");
        mat.emissiveIntensity = 0.42;
        mat.transparent = false;
        mat.opacity = 1.0;
        mat.depthWrite = true;
      } else if (isolateSelected && selectedPartId) {
        mat.transparent = true;
        mat.opacity = 0.14;
        mat.depthWrite = false;
      } else if (xrayMode && meta?.paintable) {
        mat.transparent = true;
        mat.opacity = 0.48;
        mat.depthWrite = false;
      } else {
        mat.transparent = Boolean(obj.userData.baseTransparent);
        mat.opacity = obj.userData.baseOpacity ?? 1.0;
        mat.depthWrite = !mat.transparent;
      }
    }
  });
}
