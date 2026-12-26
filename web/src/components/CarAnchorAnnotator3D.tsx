"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { CarAnchorPoint } from "@/lib/api";
import {
  buildAutomotiveStudioEnvTexture,
  enhanceAutomotiveMaterials,
  normalizeExternalGlbRoot,
} from "@/lib/studio-env";

interface CarAnchorAnnotator3DProps {
  glbUrl: string;
  primaryHex: string;
  anchors: CarAnchorPoint[];
  activeZoneFilter: "all" | "front" | "side" | "rear" | "roof";
  selectedAnchorId: string | null;
  xray: boolean;
  onSelectAnchor: (id: string) => void;
}

const ZONE_COLORS: Record<string, number> = {
  front: 0x22d3ee,
  side: 0xc084fc,
  rear: 0xf43f5e,
  roof: 0xf59e0b,
};

export function CarAnchorAnnotator3D({
  glbUrl,
  primaryHex,
  anchors,
  activeZoneFilter,
  selectedAnchorId,
  xray,
  onSelectAnchor,
}: CarAnchorAnnotator3DProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [loading, setLoading] = useState(true);

  const carRootRef = useRef<THREE.Group | null>(null);
  const anchorRootRef = useRef<THREE.Group | null>(null);
  const onSelectRef = useRef(onSelectAnchor);
  onSelectRef.current = onSelectAnchor;

  // 1) Mount Three.js scene once (StrictMode-safe)
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#080c14");

    const camera = new THREE.PerspectiveCamera(
      40,
      container.clientWidth / Math.max(1, container.clientHeight),
      0.1,
      100
    );
    camera.position.set(4.8, 2.35, 5.2);

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.24;
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    // High-contrast Automotive Photography Studio Softbox HDRI Reflections
    const { texture: envTex, pmrem } = buildAutomotiveStudioEnvTexture(renderer);
    scene.environment = envTex;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.minDistance = 2.2;
    controls.maxDistance = 12.0;
    controls.target.set(0, 0.72, 0);

    scene.add(new THREE.HemisphereLight(0xf8fafc, 0x0f172a, 0.75));
    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(5.5, 11, 6.5);
    key.castShadow = true;
    key.shadow.mapSize.width = 2048;
    key.shadow.mapSize.height = 2048;
    scene.add(key);

    const rim = new THREE.DirectionalLight(0x38bdf8, 1.1);
    rim.position.set(-7, 5, -6);
    scene.add(rim);

    // Subtle reflective studio floor + metric reference grid
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(10, 48),
      new THREE.MeshStandardMaterial({ color: 0x0c111b, roughness: 0.28, metalness: 0.35 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.002;
    floor.receiveShadow = true;
    scene.add(floor);

    const grid = new THREE.GridHelper(10, 20, 0x334155, 0x1e293b);
    grid.position.y = 0.002;
    scene.add(grid);

    const carRoot = new THREE.Group();
    const anchorRoot = new THREE.Group();
    scene.add(carRoot, anchorRoot);
    carRootRef.current = carRoot;
    anchorRootRef.current = anchorRoot;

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
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(anchorRoot.children, true);
      for (const hit of hits) {
        const aid = hit.object.userData.anchorId as string | undefined;
        if (aid) {
          onSelectRef.current(aid);
          break;
        }
      }
    };
    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    renderer.domElement.addEventListener("pointerup", onPointerUp);

    const onResize = () => {
      if (!container) return;
      camera.aspect = container.clientWidth / Math.max(1, container.clientHeight);
      camera.updateProjectionMatrix();
      renderer.setSize(container.clientWidth, container.clientHeight);
    };
    window.addEventListener("resize", onResize);

    let raf = 0;
    const animate = () => {
      raf = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", onResize);
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("pointerup", onPointerUp);
      envTex.dispose();
      pmrem.dispose();
      controls.dispose();
      renderer.dispose();
    };
  }, []);

  // 2) Load .glb car model when glbUrl changes (auto-normalizes external Sketchfab/Blender/Hunyuan3D GLBs)
  useEffect(() => {
    const carRoot = carRootRef.current;
    if (!carRoot || !glbUrl) return;

    let cancelled = false;
    setLoading(true);
    const loader = new GLTFLoader();
    loader.load(
      glbUrl,
      (gltf) => {
        if (cancelled || carRootRef.current !== carRoot) return;
        while (carRoot.children.length > 0) carRoot.remove(carRoot.children[0]);
        normalizeExternalGlbRoot(gltf.scene, 4.45);
        enhanceAutomotiveMaterials(gltf.scene);
        carRoot.add(gltf.scene);
        applyBodyVisuals(carRoot, primaryHex, xray);
        setLoading(false);
      },
      undefined,
      () => {
        if (!cancelled) setLoading(false);
      }
    );

    return () => {
      cancelled = true;
    };
  }, [glbUrl]);

  // 3) Update body paint & X-Ray translucency
  useEffect(() => {
    const carRoot = carRootRef.current;
    if (carRoot) applyBodyVisuals(carRoot, primaryHex, xray);
  }, [primaryHex, xray]);

  // 4) Rebuild all 49 exterior anchor spheres (filtered by zone, dimmed if unequipped)
  useEffect(() => {
    const anchorRoot = anchorRootRef.current;
    if (!anchorRoot) return;
    while (anchorRoot.children.length > 0) anchorRoot.remove(anchorRoot.children[0]);

    const sphereGeo = new THREE.SphereGeometry(0.052, 14, 14);
    const selectedRingGeo = new THREE.TorusGeometry(0.095, 0.013, 10, 28);
    const verifiedRingGeo = new THREE.TorusGeometry(0.075, 0.008, 8, 20);

    for (const a of anchors) {
      if (activeZoneFilter !== "all" && a.zone !== activeZoneFilter && a.id !== selectedAnchorId) {
        continue;
      }
      const pos = new THREE.Vector3(a.xyz[0], a.xyz[1], a.xyz[2]);
      const isSelected = a.id === selectedAnchorId;
      const color = isSelected
        ? 0xfacc15
        : !a.equipped
          ? 0x475569
          : a.verified
            ? 0x10b981
            : ZONE_COLORS[a.zone] ?? 0x38bdf8;

      const mesh = new THREE.Mesh(
        sphereGeo,
        new THREE.MeshBasicMaterial({
          color,
          transparent: !a.equipped && !isSelected,
          opacity: !a.equipped && !isSelected ? 0.35 : 1.0,
          depthTest: false,
        })
      );
      mesh.position.copy(pos);
      mesh.scale.setScalar(isSelected ? 1.55 : a.equipped ? 1.0 : 0.72);
      mesh.renderOrder = isSelected ? 25 : 20;
      mesh.userData.anchorId = a.id;
      anchorRoot.add(mesh);

      if (isSelected) {
        const halo = new THREE.Mesh(
          selectedRingGeo,
          new THREE.MeshBasicMaterial({ color: 0xfacc15, depthTest: false })
        );
        halo.position.copy(pos);
        halo.renderOrder = 26;
        anchorRoot.add(halo);

        const axes = new THREE.AxesHelper(0.36);
        axes.position.copy(pos);
        axes.renderOrder = 27;
        anchorRoot.add(axes);
      } else if (a.verified && a.equipped) {
        const ring = new THREE.Mesh(
          verifiedRingGeo,
          new THREE.MeshBasicMaterial({ color: 0x34d399, depthTest: false })
        );
        ring.position.copy(pos);
        ring.renderOrder = 19;
        anchorRoot.add(ring);
      }
    }
  }, [anchors, activeZoneFilter, selectedAnchorId]);

  const sel = anchors.find((a) => a.id === selectedAnchorId);

  return (
    <div className="relative h-[430px] w-full overflow-hidden rounded-xl border border-slate-800 bg-carbon-950">
      <div ref={containerRef} className="h-full w-full cursor-grab active:cursor-grabbing" />
      {loading && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/50 text-xs text-gold-400">
          Loading 3D Car Model...
        </div>
      )}
      {sel && (
        <div className="pointer-events-none absolute left-3 top-3 rounded-lg border border-gold-500/40 bg-black/80 px-3 py-1.5 text-[11px] text-gold-300 backdrop-blur">
          当前锚点：<strong>{sel.id}</strong> {sel.label_zh || sel.name} • XYZ: [{sel.xyz[0].toFixed(2)},{" "}
          {sel.xyz[1].toFixed(2)}, {sel.xyz[2].toFixed(2)}] m{" "}
          {sel.evidence_status.startsWith("observed") ? "• ✓实拍覆盖" : "• ⚠缺该视角照片"}
        </div>
      )}
      <div className="pointer-events-none absolute right-3 top-3 flex flex-wrap gap-1.5 rounded-lg bg-black/75 px-2.5 py-1.5 text-[10px] backdrop-blur">
        <span className="text-gold-400">● 选中</span>
        <span className="text-emerald-400">● 已确认</span>
        <span className="text-cyan-400">● 车头</span>
        <span className="text-purple-400">● 侧面</span>
        <span className="text-rose-400">● 车尾</span>
        <span className="text-amber-400">● 车顶</span>
      </div>
      <div className="pointer-events-none absolute bottom-3 left-3 rounded-lg bg-black/70 px-2.5 py-1 text-[11px] text-slate-300 backdrop-blur">
        拖拽旋转 360° • 点击 3D 锚点球或右侧 4 大区域列表精调坐标 • 灰点为未装配配件
      </div>
    </div>
  );
}

function applyBodyVisuals(carRoot: THREE.Group, primaryHex: string, xray: boolean) {
  const paint = new THREE.Color(primaryHex);
  const paintParts = new Set([
    "part_hood",
    "part_front_bumper",
    "part_front_fender",
    "part_rear_fender",
    "part_door_left",
    "part_door_right",
    "part_rear_door_left",
    "part_rear_door_right",
    "part_side_mirrors",
    "part_fuel_door",
    "part_trunk_lid",
    "part_rear_bumper",
    "part_roof_panel",
  ]);
  carRoot.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh) || !(obj.material instanceof THREE.MeshStandardMaterial)) return;
    const isProceduralPart = obj.name.startsWith("part_");
    if (paintParts.has(obj.name) || (!isProceduralPart && !obj.material.map)) {
      obj.material.color.copy(paint);
      if (!isProceduralPart) {
        obj.material.metalness = 0.72;
        obj.material.roughness = 0.24;
      }
    }
    if (xray) {
      obj.material.transparent = true;
      obj.material.opacity = 0.28;
      obj.material.depthWrite = false;
    } else {
      obj.material.transparent = Boolean(obj.userData.origTransparent);
      obj.material.opacity = typeof obj.userData.origOpacity === "number" ? obj.userData.origOpacity : 1.0;
      obj.material.depthWrite = !obj.material.transparent;
    }
    obj.material.needsUpdate = true;
  });
}
