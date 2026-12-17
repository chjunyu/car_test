"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { GodotMode, VehicleConfig } from "@/lib/godot-bridge";
import {
  resolveChassisGlbUrl,
  type DetachablePartMeta,
  type PartOverride,
  type VehicleSkeleton24,
} from "@/lib/api";

interface Vehicle3DViewerProps {
  config: VehicleConfig;
  mode: GodotMode | "detach";
  bayWidth: number;
  doorAngle: number;
  isColliding: boolean;
  showSkeleton: boolean;
  skeleton: VehicleSkeleton24 | null;
  detachableParts: DetachablePartMeta[];
  explodeAmount: number;
  selectedPartId: string | null;
  isolateSelected: boolean;
  partOverrides: Record<string, PartOverride>;
  onSelectPart?: (partId: string) => void;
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
  mode,
  bayWidth,
  doorAngle,
  isColliding,
  showSkeleton,
  skeleton,
  detachableParts,
  explodeAmount,
  selectedPartId,
  isolateSelected,
  partOverrides,
  onSelectPart,
}: Vehicle3DViewerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [loadingModel, setLoadingModel] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sceneReadyCount, setSceneReadyCount] = useState(0);

  const carGroupRef = useRef<THREE.Group | null>(null);
  const skeletonGroupRef = useRef<THREE.Group | null>(null);
  const windGroupRef = useRef<THREE.Group | null>(null);
  const safetyGroupRef = useRef<THREE.Group | null>(null);
  const leftParkedRef = useRef<THREE.Mesh | null>(null);
  const rightParkedRef = useRef<THREE.Mesh | null>(null);
  const modeRef = useRef<GodotMode | "detach">(mode);
  const onSelectPartRef = useRef(onSelectPart);
  const loadedUrlRef = useRef<string>("");

  modeRef.current = mode;
  onSelectPartRef.current = onSelectPart;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#070a10");
    scene.fog = new THREE.Fog("#070a10", 14, 38);

    const camera = new THREE.PerspectiveCamera(
      42,
      container.clientWidth / Math.max(1, container.clientHeight),
      0.1,
      100
    );
    camera.position.set(5.2, 2.7, 5.8);

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.25;
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.minDistance = 2.8;
    controls.maxDistance = 14.0;
    controls.maxPolarAngle = Math.PI * 0.49;
    controls.target.set(0, 0.8, 0);

    scene.add(new THREE.HemisphereLight(0xdbeafe, 0x0f172a, 1.35));
    const keyLight = new THREE.DirectionalLight(0xffffff, 2.4);
    keyLight.position.set(6, 10, 7);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 1.4);
    rimLight.position.set(-7, 5, -6);
    scene.add(rimLight);

    const warmFill = new THREE.PointLight(0xd4af37, 1.2, 20);
    warmFill.position.set(3, 2.5, -5);
    scene.add(warmFill);

    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(15, 48),
      new THREE.MeshStandardMaterial({ color: 0x0d121c, roughness: 0.38, metalness: 0.4 })
    );
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);

    const grid = new THREE.GridHelper(22, 24, 0x334155, 0x1e293b);
    grid.position.y = 0.01;
    scene.add(grid);

    const carGroup = new THREE.Group();
    scene.add(carGroup);
    carGroupRef.current = carGroup;

    const skeletonGroup = new THREE.Group();
    skeletonGroup.visible = false;
    carGroup.add(skeletonGroup);
    skeletonGroupRef.current = skeletonGroup;

    // Signal that fresh carGroup/skeletonGroup are mounted (handles React 19 Strict Mode cleanly)
    loadedUrlRef.current = "";
    setSceneReadyCount((c) => c + 1);

    // Wind Tunnel Airflow Ribbons
    const windGroup = new THREE.Group();
    windGroup.visible = false;
    const streakGeo = new THREE.BoxGeometry(0.03, 0.03, 1.35);
    for (let i = 0; i < 42; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: i % 3 === 0 ? 0x22d3ee : 0x38bdf8,
        transparent: true,
        opacity: 0.78,
      });
      const streak = new THREE.Mesh(streakGeo, mat);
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
      if (!onSelectPartRef.current) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);

      const hits = raycaster.intersectObjects(carGroup.children, true);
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
        carGroup.rotation.y += dt * 0.25;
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
      loadedUrlRef.current = "";
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", handleResize);
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("pointerup", onPointerUp);
      controls.dispose();
      renderer.dispose();
    };
  }, []);

  // Load .glb whenever chassis_id or mounted scene changes
  useEffect(() => {
    const glbUrl = resolveChassisGlbUrl(config.chassis_id);
    const carGroup = carGroupRef.current;
    const skelGroup = skeletonGroupRef.current;
    if (!carGroup || sceneReadyCount === 0 || loadedUrlRef.current === glbUrl) return;

    let cancelled = false;
    loadedUrlRef.current = glbUrl;
    setLoadingModel(true);
    setLoadError(null);

    const loader = new GLTFLoader();
    loader.load(
      glbUrl,
      (gltf) => {
        if (cancelled) return;
        for (const child of [...carGroup.children]) {
          if (child !== skelGroup) carGroup.remove(child);
        }
        gltf.scene.traverse((obj) => {
          obj.userData.basePos = obj.position.clone();
          if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial) {
            obj.material = obj.material.clone();
            obj.material.side = THREE.DoubleSide;
            obj.userData.baseColor = obj.material.color.clone();
            obj.userData.baseMetalness = obj.material.metalness;
            obj.userData.baseRoughness = obj.material.roughness;
            obj.userData.baseEmissive = obj.material.emissive.clone();
            obj.userData.baseOpacity = obj.material.opacity;
            obj.userData.baseTransparent = obj.material.transparent;
          }
        });
        carGroup.add(gltf.scene);
        applyLiveVisuals(
          carGroup,
          config,
          mode === "door_safety" ? doorAngle : 0,
          isColliding,
          showSkeleton,
          detachableParts,
          explodeAmount,
          selectedPartId,
          isolateSelected,
          partOverrides
        );
        setLoadingModel(false);
      },
      undefined,
      (err) => {
        if (cancelled) return;
        loadedUrlRef.current = "";
        setLoadError(`Failed to load ${glbUrl}: ${String(err)}`);
        setLoadingModel(false);
      }
    );

    return () => {
      cancelled = true;
    };
  }, [config.chassis_id, sceneReadyCount]);

  // Rebuild 24-Point Semantic Skeleton
  useEffect(() => {
    const skelGroup = skeletonGroupRef.current;
    if (!skelGroup) return;
    while (skelGroup.children.length > 0) skelGroup.remove(skelGroup.children[0]);
    if (!skeleton) return;

    const sphereGeo = new THREE.SphereGeometry(0.065, 14, 14);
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
  }, [skeleton, sceneReadyCount]);

  // Apply live paint, explode view, per-part overrides, selection highlight, wind tunnel, and door collision
  useEffect(() => {
    const carGroup = carGroupRef.current;
    if (carGroup) {
      applyLiveVisuals(
        carGroup,
        config,
        mode === "door_safety" ? doorAngle : 0,
        isColliding,
        showSkeleton,
        detachableParts,
        explodeAmount,
        selectedPartId,
        isolateSelected,
        partOverrides
      );
    }
    if (skeletonGroupRef.current) skeletonGroupRef.current.visible = showSkeleton;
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
    mode,
    bayWidth,
    doorAngle,
    isColliding,
    showSkeleton,
    detachableParts,
    explodeAmount,
    selectedPartId,
    isolateSelected,
    partOverrides,
    sceneReadyCount,
  ]);

  return (
    <div className="relative h-[440px] w-full overflow-hidden bg-carbon-950">
      <div ref={containerRef} className="h-full w-full cursor-grab active:cursor-grabbing" />
      {loadingModel && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/50 text-xs text-gold-400">
          Loading 31-Part Detachable 3D .glb...
        </div>
      )}
      {loadError && (
        <div className="absolute inset-x-4 top-12 rounded-lg border border-red-500/40 bg-red-950/90 px-3 py-2 text-xs text-red-200">
          {loadError}
        </div>
      )}
      {showSkeleton && (
        <div className="pointer-events-none absolute right-3 top-3 flex flex-wrap gap-1.5 rounded-lg bg-black/75 px-2.5 py-1.5 text-[10px] backdrop-blur">
          <span className="text-cyan-400">● Wheels</span>
          <span className="text-yellow-400">● A/B/C Pillars</span>
          <span className="text-emerald-400">● Doors</span>
          <span className="text-purple-400">● Mirrors</span>
          <span className="text-rose-400">● AI Mounts</span>
        </div>
      )}
      <div className="pointer-events-none absolute bottom-3 left-3 rounded-lg bg-black/65 px-2.5 py-1 text-[11px] text-slate-300 backdrop-blur">
        Drag to orbit • Click any of 31 parts to select & redesign • Scroll to zoom
      </div>
    </div>
  );
}

function applyLiveVisuals(
  carGroup: THREE.Group,
  config: VehicleConfig,
  doorAngleDeg: number,
  isColliding: boolean,
  xrayMode: boolean,
  detachableParts: DetachablePartMeta[],
  explodeAmount: number,
  selectedPartId: string | null,
  isolateSelected: boolean,
  partOverrides: Record<string, PartOverride>
) {
  carGroup.position.y = config.suspension_offset;
  const bodyPaintColor = new THREE.Color(config.paint.primary_hex);
  const doorRad = (doorAngleDeg * Math.PI) / 180;
  const metaMap = new Map(detachableParts.map((p) => [p.id, p]));

  carGroup.traverse((obj) => {
    if (!obj.name.startsWith("part_")) return;
    const meta = metaMap.get(obj.name);
    const override = partOverrides[obj.name];

    // 1. Visibility (Detached vs Attached)
    obj.visible = !override?.detached;

    // 2. Exploded Assembly Position
    const basePos = obj.userData.basePos as THREE.Vector3 | undefined;
    if (basePos && meta) {
      const [ex, ey, ez] = meta.explode_vec;
      obj.position.set(
        basePos.x + ex * explodeAmount,
        basePos.y + ey * explodeAmount,
        basePos.z + ez * explodeAmount
      );
    }

    // 3. Door Swing Rotation
    if (obj.name === "part_door_left") {
      obj.rotation.y = -doorRad;
    } else if (obj.name === "part_door_right") {
      obj.rotation.y = doorRad;
    }

    // 4. Material, Color, Selection Highlight & Isolation Ghosting
    if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial) {
      const mat = obj.material;
      const isSelected = selectedPartId === obj.name;

      // Reset to base or global body paint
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

      // Apply per-part custom override
      if (override?.color) {
        mat.color.set(override.color);
      }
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

      // Door collision alert tint
      if ((obj.name === "part_door_left" || obj.name === "part_door_right") && isColliding && doorAngleDeg > 0) {
        mat.color.set("#ef4444");
      }

      // Selection highlight & Isolate dimming
      if (isSelected) {
        mat.emissive.set("#d4af37");
        mat.emissiveIntensity = 0.45;
        mat.transparent = false;
        mat.opacity = 1.0;
      } else if (isolateSelected && selectedPartId) {
        mat.transparent = true;
        mat.opacity = 0.14;
      } else if (xrayMode && meta?.paintable) {
        mat.transparent = true;
        mat.opacity = 0.5;
      } else {
        mat.transparent = Boolean(obj.userData.baseTransparent);
        mat.opacity = obj.userData.baseOpacity ?? 1.0;
      }
    }
  });
}
