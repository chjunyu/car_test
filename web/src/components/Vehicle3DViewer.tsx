"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { GodotMode, VehicleConfig } from "@/lib/godot-bridge";
import { resolveChassisGlbUrl, type VehicleSkeleton24 } from "@/lib/api";

interface Vehicle3DViewerProps {
  config: VehicleConfig;
  mode: GodotMode;
  bayWidth: number;
  doorAngle: number;
  isColliding: boolean;
  showSkeleton: boolean;
  skeleton: VehicleSkeleton24 | null;
}

const GROUP_COLORS: Record<string, number> = {
  wheels: 0x22d3ee,   // Cyan
  pillars: 0xfacc15,  // Gold
  lights: 0xfb923c,   // Amber
  mirrors: 0xc084fc,  // Violet
  doors: 0x34d399,    // Emerald
  mounts: 0xf43f5e,   // Rose (AI ornament / spoiler / splitter)
};

// Semantic wireframe edges connecting BioMorph-24 keypoints
const SKELETON_EDGES: Array<[string, string]> = [
  ["KP01", "KP02"], ["KP03", "KP04"], ["KP01", "KP03"], ["KP02", "KP04"], // Wheelbase & track
  ["KP05", "KP06"], ["KP07", "KP08"], ["KP09", "KP10"],                   // Roof crossbars
  ["KP05", "KP07"], ["KP07", "KP09"], ["KP06", "KP08"], ["KP08", "KP10"], // A-B-C roofline
  ["KP11", "KP12"], ["KP13", "KP14"],                                     // Front & rear light bars
  ["KP15", "KP16"],                                                       // Mirror extreme width
  ["KP17", "KP18"], ["KP19", "KP20"],                                     // Left & right door vectors
  ["KP24", "KP21"], ["KP21", "KP22"], ["KP22", "KP23"],                   // Centerline AI mount spine
];

export function Vehicle3DViewer({
  config,
  mode,
  bayWidth,
  doorAngle,
  isColliding,
  showSkeleton,
  skeleton,
}: Vehicle3DViewerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [loadingModel, setLoadingModel] = useState(true);

  const carGroupRef = useRef<THREE.Group | null>(null);
  const skeletonGroupRef = useRef<THREE.Group | null>(null);
  const windGroupRef = useRef<THREE.Group | null>(null);
  const safetyGroupRef = useRef<THREE.Group | null>(null);
  const leftParkedRef = useRef<THREE.Mesh | null>(null);
  const rightParkedRef = useRef<THREE.Mesh | null>(null);
  const modeRef = useRef<GodotMode>(mode);
  const loadedUrlRef = useRef<string>("");

  modeRef.current = mode;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#070a10");
    scene.fog = new THREE.Fog("#070a10", 14, 34);

    const camera = new THREE.PerspectiveCamera(
      42,
      container.clientWidth / Math.max(1, container.clientHeight),
      0.1,
      100
    );
    camera.position.set(4.8, 2.5, 5.4);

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
    controls.minDistance = 3.0;
    controls.maxDistance = 12.0;
    controls.maxPolarAngle = Math.PI * 0.48;
    controls.target.set(0, 0.75, 0);

    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x0f172a, 1.1);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xffffff, 2.2);
    keyLight.position.set(6, 10, 7);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 1.4);
    rimLight.position.set(-7, 5, -6);
    scene.add(rimLight);

    const warmFill = new THREE.PointLight(0xd4af37, 1.2, 18);
    warmFill.position.set(3, 2.5, -5);
    scene.add(warmFill);

    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(14, 48),
      new THREE.MeshStandardMaterial({ color: 0x0d121c, roughness: 0.38, metalness: 0.4 })
    );
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);

    const grid = new THREE.GridHelper(20, 24, 0x334155, 0x1e293b);
    grid.position.y = 0.01;
    scene.add(grid);

    const carGroup = new THREE.Group();
    scene.add(carGroup);
    carGroupRef.current = carGroup;

    // 24-Point Semantic Skeleton overlay attached to carGroup so it rotates/elevates with the car
    const skeletonGroup = new THREE.Group();
    skeletonGroup.visible = false;
    carGroup.add(skeletonGroup);
    skeletonGroupRef.current = skeletonGroup;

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
      streak.position.set(
        ((i % 7) - 3) * 0.42,
        0.35 + Math.floor(i / 7) * 0.28,
        ((i * 1.13) % 8) - 4
      );
      windGroup.add(streak);
    }
    scene.add(windGroup);
    windGroupRef.current = windGroup;

    // Door Safety Adjacent Parked Cars
    const safetyGroup = new THREE.Group();
    safetyGroup.visible = false;
    const refGeo = new THREE.BoxGeometry(1.84, 1.25, 4.35);
    const refMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      transparent: true,
      opacity: 0.72,
      roughness: 0.4,
    });
    const leftCar = new THREE.Mesh(refGeo, refMat.clone());
    leftCar.position.set(-2.12, 0.65, 0);
    const rightCar = new THREE.Mesh(refGeo, refMat.clone());
    rightCar.position.set(2.12, 0.65, 0);
    safetyGroup.add(leftCar, rightCar);
    scene.add(safetyGroup);
    safetyGroupRef.current = safetyGroup;
    leftParkedRef.current = leftCar;
    rightParkedRef.current = rightCar;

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
        carGroup.rotation.y += dt * 0.28;
      } else {
        carGroup.rotation.y = THREE.MathUtils.lerp(carGroup.rotation.y, 0, dt * 6);
      }

      if (windGroup.visible) {
        for (const child of windGroup.children) {
          child.position.z -= dt * 11.5;
          if (child.position.z < -4.2) {
            child.position.z = 4.2;
          }
        }
      }

      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", handleResize);
      controls.dispose();
      renderer.dispose();
    };
  }, []);

  // Load .glb model whenever chassis_id changes
  useEffect(() => {
    const glbUrl = resolveChassisGlbUrl(config.chassis_id);
    const carGroup = carGroupRef.current;
    const skelGroup = skeletonGroupRef.current;
    if (!carGroup || loadedUrlRef.current === glbUrl) return;

    loadedUrlRef.current = glbUrl;
    setLoadingModel(true);

    const loader = new GLTFLoader();
    loader.load(
      glbUrl,
      (gltf) => {
        // Keep skeletonGroup attached while clearing previous car mesh
        for (const child of [...carGroup.children]) {
          if (child !== skelGroup) {
            carGroup.remove(child);
          }
        }
        carGroup.add(gltf.scene);
        applyLiveVisuals(carGroup, config, doorAngle, isColliding, showSkeleton);
        setLoadingModel(false);
      },
      undefined,
      () => {
        setLoadingModel(false);
      }
    );
  }, [config.chassis_id]);

  // Rebuild 24-Point Semantic Skeleton spheres & edges whenever active skeleton changes
  useEffect(() => {
    const skelGroup = skeletonGroupRef.current;
    if (!skelGroup) return;

    while (skelGroup.children.length > 0) {
      skelGroup.remove(skelGroup.children[0]);
    }
    if (!skeleton) return;

    const sphereGeo = new THREE.SphereGeometry(0.065, 14, 14);
    const kpPosMap = new Map<string, THREE.Vector3>();

    for (const kp of skeleton.keypoints) {
      const pos = new THREE.Vector3(kp.xyz[0], kp.xyz[1], kp.xyz[2]);
      kpPosMap.set(kp.id, pos);
      const colorHex = GROUP_COLORS[kp.group] ?? 0xffffff;
      const mat = new THREE.MeshBasicMaterial({ color: colorHex, depthTest: false });
      const nodeMesh = new THREE.Mesh(sphereGeo, mat);
      nodeMesh.position.copy(pos);
      nodeMesh.renderOrder = 10;
      skelGroup.add(nodeMesh);
    }

    const linePoints: THREE.Vector3[] = [];
    for (const [a, b] of SKELETON_EDGES) {
      const pa = kpPosMap.get(a);
      const pb = kpPosMap.get(b);
      if (pa && pb) {
        linePoints.push(pa, pb);
      }
    }
    if (linePoints.length > 0) {
      const lineGeo = new THREE.BufferGeometry().setFromPoints(linePoints);
      const lineMat = new THREE.LineBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.85,
        depthTest: false,
      });
      const lines = new THREE.LineSegments(lineGeo, lineMat);
      lines.renderOrder = 9;
      skelGroup.add(lines);
    }
  }, [skeleton]);

  // Apply live paint, suspension, skeleton visibility, wind tunnel, and door collision updates
  useEffect(() => {
    const carGroup = carGroupRef.current;
    if (carGroup) {
      applyLiveVisuals(carGroup, config, mode === "door_safety" ? doorAngle : 0, isColliding, showSkeleton);
    }
    if (skeletonGroupRef.current) {
      skeletonGroupRef.current.visible = showSkeleton;
    }
    if (windGroupRef.current) {
      windGroupRef.current.visible = mode === "wind_tunnel";
    }
    if (safetyGroupRef.current && leftParkedRef.current && rightParkedRef.current) {
      safetyGroupRef.current.visible = mode === "door_safety";
      const offsetX = bayWidth * 0.5 + 0.92;
      leftParkedRef.current.position.x = -offsetX;
      rightParkedRef.current.position.x = offsetX;

      const warnColor = isColliding ? 0xef4444 : 0x334155;
      (leftParkedRef.current.material as THREE.MeshStandardMaterial).color.setHex(warnColor);
      (rightParkedRef.current.material as THREE.MeshStandardMaterial).color.setHex(warnColor);
    }
  }, [config, mode, bayWidth, doorAngle, isColliding, showSkeleton]);

  return (
    <div className="relative h-[440px] w-full overflow-hidden bg-carbon-950">
      <div ref={containerRef} className="h-full w-full cursor-grab active:cursor-grabbing" />
      {loadingModel && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/50 text-xs text-gold-400">
          Loading 3D .glb Model...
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
        Drag to orbit 360° • Scroll to zoom • {showSkeleton ? "BioMorph-24 Metric Skeleton Active" : "Real .glb Mesh"}
      </div>
    </div>
  );
}

function applyLiveVisuals(
  carGroup: THREE.Group,
  config: VehicleConfig,
  doorAngleDeg: number,
  isColliding: boolean,
  xrayMode: boolean
) {
  carGroup.position.y = config.suspension_offset;
  const paintColor = new THREE.Color(config.paint.primary_hex);
  const doorRad = (doorAngleDeg * Math.PI) / 180;

  carGroup.traverse((obj) => {
    if (obj.name === "DoorLeft") {
      obj.rotation.y = -doorRad;
    } else if (obj.name === "DoorRight") {
      obj.rotation.y = doorRad;
    }

    if (obj instanceof THREE.Mesh) {
      const mat = obj.material as THREE.MeshStandardMaterial;
      if (!mat || !mat.color) return;
      if (obj.name === "BodyPaint") {
        mat.color.copy(paintColor);
        mat.metalness = config.paint.metallic;
        mat.roughness = config.paint.roughness;
        mat.transparent = xrayMode;
        mat.opacity = xrayMode ? 0.52 : 1.0;
      } else if (obj.name === "DoorLeft" || obj.name === "DoorRight") {
        mat.color.copy(isColliding && doorAngleDeg > 0 ? new THREE.Color("#ef4444") : paintColor);
      }
    }
  });
}
