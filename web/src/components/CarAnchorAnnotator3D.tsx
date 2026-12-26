"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type { CarAnchorPoint } from "@/lib/api";

interface CarAnchorAnnotator3DProps {
  glbUrl: string;
  primaryHex: string;
  anchors: CarAnchorPoint[];
  selectedAnchorId: string | null;
  xray: boolean;
  onSelectAnchor: (id: string) => void;
}

const GROUP_COLORS: Record<string, number> = {
  wheels: 0x22d3ee,
  pillars: 0xfacc15,
  lights: 0xfb923c,
  mirrors: 0xc084fc,
  doors: 0x34d399,
  mounts: 0xf43f5e,
  custom: 0x38bdf8,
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

export function CarAnchorAnnotator3D({
  glbUrl,
  primaryHex,
  anchors,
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
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.2;
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.03).texture;
    scene.environment = envTex;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.minDistance = 2.2;
    controls.maxDistance = 12.0;
    controls.target.set(0, 0.72, 0);

    scene.add(new THREE.HemisphereLight(0xf8fafc, 0x0f172a, 0.9));
    const key = new THREE.DirectionalLight(0xffffff, 2.0);
    key.position.set(5, 10, 6);
    scene.add(key);

    // Subtle metric reference grid (1m squares)
    const grid = new THREE.GridHelper(10, 20, 0x334155, 0x1e293b);
    grid.position.y = 0.002;
    scene.add(grid);

    const carRoot = new THREE.Group();
    const anchorRoot = new THREE.Group();
    scene.add(carRoot, anchorRoot);
    carRootRef.current = carRoot;
    anchorRootRef.current = anchorRoot;

    // Click raycaster for 3D anchor spheres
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

  // 2) Load .glb car model when glbUrl changes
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
        gltf.scene.traverse((obj) => {
          if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial) {
            const mat = obj.material.clone();
            mat.side = THREE.DoubleSide;
            obj.material = mat;
            obj.userData.origColor = mat.color.clone();
            obj.userData.origOpacity = mat.opacity;
            obj.userData.origTransparent = mat.transparent;
          }
        });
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

  // 4) Rebuild interactive 3D feature anchors + skeleton lines + selected XYZ gizmo
  useEffect(() => {
    const anchorRoot = anchorRootRef.current;
    if (!anchorRoot) return;
    while (anchorRoot.children.length > 0) anchorRoot.remove(anchorRoot.children[0]);

    const sphereGeo = new THREE.SphereGeometry(0.068, 16, 16);
    const selectedRingGeo = new THREE.TorusGeometry(0.115, 0.014, 10, 28);
    const verifiedRingGeo = new THREE.TorusGeometry(0.095, 0.01, 8, 24);

    const posMap = new Map<string, THREE.Vector3>();
    for (const a of anchors) {
      const pos = new THREE.Vector3(a.xyz[0], a.xyz[1], a.xyz[2]);
      posMap.set(a.id, pos);

      const isSelected = a.id === selectedAnchorId;
      const color = isSelected ? 0xfacc15 : a.verified ? 0x10b981 : GROUP_COLORS[a.group] ?? 0x38bdf8;
      const mesh = new THREE.Mesh(
        sphereGeo,
        new THREE.MeshBasicMaterial({ color, depthTest: false })
      );
      mesh.position.copy(pos);
      mesh.scale.setScalar(isSelected ? 1.45 : 1.0);
      mesh.renderOrder = 20;
      mesh.userData.anchorId = a.id;
      anchorRoot.add(mesh);

      if (isSelected) {
        const halo = new THREE.Mesh(
          selectedRingGeo,
          new THREE.MeshBasicMaterial({ color: 0xfacc15, depthTest: false })
        );
        halo.position.copy(pos);
        halo.renderOrder = 21;
        anchorRoot.add(halo);

        // 3D RGB XYZ axis helper at selected anchor so user clearly sees X/Y/Z directions
        const axes = new THREE.AxesHelper(0.36);
        axes.position.copy(pos);
        axes.renderOrder = 22;
        anchorRoot.add(axes);
      } else if (a.verified) {
        const ring = new THREE.Mesh(
          verifiedRingGeo,
          new THREE.MeshBasicMaterial({ color: 0x34d399, depthTest: false })
        );
        ring.position.copy(pos);
        ring.renderOrder = 19;
        anchorRoot.add(ring);
      }
    }

    const linePts: THREE.Vector3[] = [];
    for (const [idA, idB] of SKELETON_EDGES) {
      const pa = posMap.get(idA);
      const pb = posMap.get(idB);
      if (pa && pb) linePts.push(pa, pb);
    }
    if (linePts.length > 0) {
      const lines = new THREE.LineSegments(
        new THREE.BufferGeometry().setFromPoints(linePts),
        new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.78, depthTest: false })
      );
      lines.renderOrder = 15;
      anchorRoot.add(lines);
    }
  }, [anchors, selectedAnchorId]);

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
          当前选中锚点：<strong>{sel.id}</strong> ({sel.name}) • XYZ: [{sel.xyz[0].toFixed(2)}, {sel.xyz[1].toFixed(2)},{" "}
          {sel.xyz[2].toFixed(2)}] m
        </div>
      )}
      <div className="pointer-events-none absolute right-3 top-3 flex flex-wrap gap-1.5 rounded-lg bg-black/75 px-2.5 py-1.5 text-[10px] backdrop-blur">
        <span className="text-gold-400">● 选中(含XYZ轴)</span>
        <span className="text-emerald-400">● 已确认</span>
        <span className="text-cyan-400">● 车轮</span>
        <span className="text-yellow-400">● 车柱</span>
        <span className="text-orange-400">● 灯光</span>
        <span className="text-rose-400">● 挂载点</span>
      </div>
      <div className="pointer-events-none absolute bottom-3 left-3 rounded-lg bg-black/70 px-2.5 py-1 text-[11px] text-slate-300 backdrop-blur">
        拖拽旋转 360° • 点击任意 3D 锚点球即可在右侧精调 XYZ 坐标并确认
      </div>
    </div>
  );
}

function applyBodyVisuals(carRoot: THREE.Group, primaryHex: string, xray: boolean) {
  const paint = new THREE.Color(primaryHex);
  const paintParts = new Set([
    "part_hood",
    "part_front_bumper",
    "part_fenders_front",
    "part_fenders_rear",
    "part_door_left",
    "part_door_right",
    "part_trunk_lid",
    "part_rear_bumper",
    "part_roof_panel",
  ]);
  carRoot.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh) || !(obj.material instanceof THREE.MeshStandardMaterial)) return;
    if (paintParts.has(obj.name)) {
      obj.material.color.copy(paint);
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
