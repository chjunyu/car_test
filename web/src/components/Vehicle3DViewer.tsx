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
import {
  buildDriveTrackGroup,
  evaluateTrackBounds,
  sampleTrackPoint,
  STANDARD_TRACK_SPEC,
} from "@/lib/drive-track";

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
  const [driveHud, setDriveHud] = useState({ speedKmh: 0, gear: "N", lap: 1, lapTimeSec: 0, offTrack: false });
  const [driveCam, setDriveCam] = useState<"chase" | "hood" | "aerial">("chase");
  const [autoPilot, setAutoPilot] = useState(false);

  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const showroomGroupRef = useRef<THREE.Group | null>(null);
  const trackGroupRef = useRef<THREE.Group | null>(null);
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
  const suspensionRef = useRef<number>(config.suspension_offset);
  const driveCamRef = useRef<"chase" | "hood" | "aerial">("chase");
  const autoPilotRef = useRef<boolean>(false);
  const onSelectPartRef = useRef(onSelectPart);
  const loadedUrlRef = useRef<string>("");

  // Mutable Drive Sim vehicle physics state (60fps ref, no React re-render overhead)
  const driveKeysRef = useRef({
    up: false,
    down: false,
    left: false,
    right: false,
    brake: false,
  });
  const driveStateRef = useRef({
    x: STANDARD_TRACK_SPEC.startX,
    z: STANDARD_TRACK_SPEC.startZ,
    yaw: 0, // facing +Z
    speed: 0, // m/s
    steer: 0,
    lap: 1,
    lapTime: 0,
    autoT: 0.25, // start at main straight middle (z = 0)
    wasDriveMode: false,
    hudTimer: 0,
  });

  modeRef.current = mode;
  suspensionRef.current = config.suspension_offset;
  driveCamRef.current = driveCam;
  autoPilotRef.current = autoPilot;
  onSelectPartRef.current = onSelectPart;

  const resetDriveToStart = () => {
    const ds = driveStateRef.current;
    ds.x = STANDARD_TRACK_SPEC.startX;
    ds.z = STANDARD_TRACK_SPEC.startZ;
    ds.yaw = 0;
    ds.speed = 0;
    ds.steer = 0;
    ds.lap = 1;
    ds.lapTime = 0;
    ds.autoT = 0.145;
    setDriveHud({ speedKmh: 0, gear: "N", lap: 1, lapTimeSec: 0, offTrack: false });
  };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#070a10");
    scene.fog = new THREE.Fog("#070a10", 16, 42);
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(
      40,
      container.clientWidth / Math.max(1, container.clientHeight),
      0.1,
      260
    );
    camera.position.set(5.1, 2.4, 5.6);
    cameraRef.current = camera;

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
    controlsRef.current = controls;

    // Luxury Showroom Lighting with Real-Time Soft Shadows
    scene.add(new THREE.HemisphereLight(0xf8fafc, 0x0f172a, 0.9));
    const keyLight = new THREE.DirectionalLight(0xffffff, 2.3);
    keyLight.position.set(5.5, 11, 6.5);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.width = 2048;
    keyLight.shadow.mapSize.height = 2048;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 36;
    keyLight.shadow.camera.left = -8;
    keyLight.shadow.camera.right = 8;
    keyLight.shadow.camera.top = 8;
    keyLight.shadow.camera.bottom = -8;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 1.25);
    rimLight.position.set(-7, 5.5, -6);
    scene.add(rimLight);

    // Showroom Environment Group (hidden in Drive Sim mode)
    const showroomGroup = new THREE.Group();
    const plinth = new THREE.Mesh(
      new THREE.CylinderGeometry(3.8, 4.0, 0.12, 64),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.16, metalness: 0.12 })
    );
    plinth.position.y = -0.06;
    plinth.receiveShadow = true;
    showroomGroup.add(plinth);

    const contactShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(2.35, 5.0),
      new THREE.MeshBasicMaterial({ color: 0x05070b, transparent: true, opacity: 0.42, depthWrite: false })
    );
    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.y = 0.008;
    showroomGroup.add(contactShadow);

    const plinthRing = new THREE.Mesh(
      new THREE.RingGeometry(3.82, 3.92, 64),
      new THREE.MeshBasicMaterial({ color: 0xd4af37, side: THREE.DoubleSide })
    );
    plinthRing.rotation.x = -Math.PI / 2;
    plinthRing.position.y = 0.005;
    showroomGroup.add(plinthRing);

    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(18, 48),
      new THREE.MeshStandardMaterial({ color: 0x0b0f17, roughness: 0.42, metalness: 0.35 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.11;
    showroomGroup.add(floor);

    const halo = new THREE.Mesh(
      new THREE.TorusGeometry(4.2, 0.04, 12, 64),
      new THREE.MeshBasicMaterial({ color: 0xf8fafc })
    );
    halo.rotation.x = Math.PI / 2;
    halo.position.y = 4.6;
    showroomGroup.add(halo);
    scene.add(showroomGroup);
    showroomGroupRef.current = showroomGroup;

    // Standard Automotive Test Track Group (shown in Drive Sim mode)
    const trackGroup = buildDriveTrackGroup(STANDARD_TRACK_SPEC);
    trackGroup.visible = false;
    scene.add(trackGroup);
    trackGroupRef.current = trackGroup;

    // Main Car Assembly Root (rotates/drives together)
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
      if (modeRef.current === "drive") return;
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

    // Keyboard listeners for Drive Sim (WASD / Arrows / Space / C / R)
    const isTypingTarget = (el: EventTarget | null) =>
      el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement;

    const onKeyDown = (e: KeyboardEvent) => {
      if (modeRef.current !== "drive" || isTypingTarget(e.target)) return;
      const code = e.code;
      if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(code)) {
        e.preventDefault();
      }
      if (code === "KeyW" || code === "ArrowUp") {
        driveKeysRef.current.up = true;
        setAutoPilot(false);
      } else if (code === "KeyS" || code === "ArrowDown") {
        driveKeysRef.current.down = true;
        setAutoPilot(false);
      } else if (code === "KeyA" || code === "ArrowLeft") {
        driveKeysRef.current.left = true;
        setAutoPilot(false);
      } else if (code === "KeyD" || code === "ArrowRight") {
        driveKeysRef.current.right = true;
        setAutoPilot(false);
      } else if (code === "Space") {
        driveKeysRef.current.brake = true;
      } else if (code === "KeyR") {
        resetDriveToStart();
      } else if (code === "KeyC") {
        setDriveCam((prev) => (prev === "chase" ? "hood" : prev === "hood" ? "aerial" : "chase"));
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      const code = e.code;
      if (code === "KeyW" || code === "ArrowUp") driveKeysRef.current.up = false;
      else if (code === "KeyS" || code === "ArrowDown") driveKeysRef.current.down = false;
      else if (code === "KeyA" || code === "ArrowLeft") driveKeysRef.current.left = false;
      else if (code === "KeyD" || code === "ArrowRight") driveKeysRef.current.right = false;
      else if (code === "Space") driveKeysRef.current.brake = false;
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);

    const handleResize = () => {
      if (!container) return;
      camera.aspect = container.clientWidth / Math.max(1, container.clientHeight);
      camera.updateProjectionMatrix();
      renderer.setSize(container.clientWidth, container.clientHeight);
    };
    window.addEventListener("resize", handleResize);

    let rafId = 0;
    const clock = new THREE.Clock();
    const desiredCamPos = new THREE.Vector3();
    const desiredLookAt = new THREE.Vector3();

    const animate = () => {
      rafId = requestAnimationFrame(animate);
      const dt = Math.min(clock.getDelta(), 0.05);
      const ds = driveStateRef.current;

      if (modeRef.current === "drive") {
        if (!ds.wasDriveMode) {
          ds.wasDriveMode = true;
          ds.x = STANDARD_TRACK_SPEC.startX;
          ds.z = STANDARD_TRACK_SPEC.startZ;
          ds.yaw = 0;
          ds.speed = 0;
          ds.steer = 0;
          ds.lap = 1;
          ds.lapTime = 0;
          ds.autoT = 0.145;
          controls.enabled = false;
          scene.background = new THREE.Color("#132035");
          scene.fog = new THREE.Fog("#132035", 52, 195);
          showroomGroup.visible = false;
          trackGroup.visible = true;
          camera.position.set(ds.x, 3.2, ds.z - 8.2);
          camera.lookAt(ds.x, 1.0, ds.z + 5.0);
        }

        const prevZ = ds.z;
        let offTrack = false;

        if (autoPilotRef.current) {
          // Smooth autopilot lap around the standard oval circuit
          const totalLen = 4 * STANDARD_TRACK_SPEC.straightHalfLen + 2 * Math.PI * STANDARD_TRACK_SPEC.curveRadius;
          const targetSpeed = 24.0; // m/s (~115 km/h display)
          ds.speed = THREE.MathUtils.lerp(ds.speed, targetSpeed, dt * 2.2);
          ds.autoT = (ds.autoT + (ds.speed * dt) / totalLen) % 1;
          const pt = sampleTrackPoint(ds.autoT, STANDARD_TRACK_SPEC);
          ds.x = pt.x;
          ds.z = pt.z;
          ds.yaw = Math.atan2(pt.tx, pt.tz);
          ds.steer = pt.isCurve ? 0.35 : 0;
        } else {
          const keys = driveKeysRef.current;
          const accelInput = (keys.up ? 1 : 0) - (keys.down ? 1 : 0);
          const steerInput = (keys.left ? 1 : 0) - (keys.right ? 1 : 0);

          const maxFwd = 34.0;
          const maxRev = -11.0;
          if (keys.brake) {
            ds.speed = THREE.MathUtils.lerp(ds.speed, 0, dt * 5.5);
          } else if (accelInput > 0) {
            ds.speed += 18.5 * dt;
          } else if (accelInput < 0) {
            ds.speed += (ds.speed > 0.5 ? -28.0 : -11.5) * dt;
          } else {
            // Natural rolling & aerodynamic drag
            ds.speed *= Math.max(0, 1 - dt * 1.15);
            if (Math.abs(ds.speed) < 0.08) ds.speed = 0;
          }
          ds.speed = THREE.MathUtils.clamp(ds.speed, maxRev, maxFwd);

          // Speed-sensitive steering
          ds.steer = THREE.MathUtils.lerp(ds.steer, steerInput, dt * 8.5);
          const speedFactor = Math.min(1, Math.abs(ds.speed) / 6.0);
          const highSpeedDamp = 1 / (1 + Math.abs(ds.speed) * 0.025);
          const dirSign = ds.speed >= 0 ? 1 : -1;
          ds.yaw += ds.steer * 1.95 * speedFactor * highSpeedDamp * dirSign * dt;

          ds.x += Math.sin(ds.yaw) * ds.speed * dt;
          ds.z += Math.cos(ds.yaw) * ds.speed * dt;

          // Keep car safely inside track guardrails
          const bounds = evaluateTrackBounds(ds.x, ds.z, STANDARD_TRACK_SPEC);
          offTrack = bounds.isOffTrack;
          if (offTrack) {
            ds.speed *= Math.max(0.4, 1 - dt * 1.8);
          }
          if (bounds.hitWall) {
            ds.x = bounds.clampedX;
            ds.z = bounds.clampedZ;
            ds.speed *= 0.62;
          }
        }

        // Lap timer & start/finish line crossing detection
        if (Math.abs(ds.speed) > 0.5) ds.lapTime += dt;
        if (ds.x > 0 && prevZ < 0 && ds.z >= 0 && ds.lapTime > 4.0) {
          ds.lap += 1;
          ds.lapTime = 0;
        }

        // Apply transform + subtle body roll & pitch
        carGroup.position.set(ds.x, suspensionRef.current, ds.z);
        carGroup.rotation.y = ds.yaw;
        const targetRoll = -ds.steer * Math.min(1, Math.abs(ds.speed) / 18) * 0.045;
        carGroup.rotation.z = THREE.MathUtils.lerp(carGroup.rotation.z, targetRoll, dt * 8);
        carGroup.rotation.x = THREE.MathUtils.lerp(carGroup.rotation.x, 0, dt * 8);

        // Move directional shadow light with car so shadows stay crisp across the whole track
        keyLight.position.set(ds.x + 8, 16, ds.z + 9);
        keyLight.target.position.set(ds.x, 0, ds.z);
        keyLight.target.updateMatrixWorld();

        // Update Drive Camera (Chase / Hood / Aerial)
        const fwdX = Math.sin(ds.yaw);
        const fwdZ = Math.cos(ds.yaw);
        const camMode = driveCamRef.current;
        if (camMode === "chase") {
          desiredCamPos.set(ds.x - fwdX * 7.6, 2.85, ds.z - fwdZ * 7.6);
          desiredLookAt.set(ds.x + fwdX * 4.5, 1.05, ds.z + fwdZ * 4.5);
          camera.position.lerp(desiredCamPos, 1 - Math.exp(-dt * 7.5));
          camera.lookAt(desiredLookAt);
        } else if (camMode === "hood") {
          desiredCamPos.set(ds.x + fwdX * 0.35, 1.48, ds.z + fwdZ * 0.35);
          desiredLookAt.set(ds.x + fwdX * 16, 1.15, ds.z + fwdZ * 16);
          camera.position.copy(desiredCamPos);
          camera.lookAt(desiredLookAt);
        } else {
          desiredCamPos.set(ds.x - fwdX * 14, 24, ds.z - fwdZ * 14);
          desiredLookAt.set(ds.x, 0.5, ds.z);
          camera.position.lerp(desiredCamPos, 1 - Math.exp(-dt * 5.0));
          camera.lookAt(desiredLookAt);
        }

        // Throttled HUD update (~12 Hz)
        ds.hudTimer += dt;
        if (ds.hudTimer >= 0.08) {
          ds.hudTimer = 0;
          const speedKmh = Math.round(Math.abs(ds.speed) * 4.8);
          const gear =
            ds.speed < -0.5
              ? "R"
              : speedKmh < 2
              ? "N"
              : speedKmh < 35
              ? "1"
              : speedKmh < 65
              ? "2"
              : speedKmh < 98
              ? "3"
              : speedKmh < 130
              ? "4"
              : "5";
          setDriveHud({
            speedKmh,
            gear,
            lap: ds.lap,
            lapTimeSec: Number(ds.lapTime.toFixed(1)),
            offTrack,
          });
        }
      } else {
        // Restore showroom camera & environment cleanly when exiting Drive Sim
        if (ds.wasDriveMode) {
          ds.wasDriveMode = false;
          controls.enabled = true;
          scene.background = new THREE.Color("#070a10");
          scene.fog = new THREE.Fog("#070a10", 16, 42);
          showroomGroup.visible = true;
          trackGroup.visible = false;
          carGroup.position.set(0, suspensionRef.current, 0);
          carGroup.rotation.set(0, 0, 0);
          keyLight.position.set(5.5, 11, 6.5);
          keyLight.target.position.set(0, 0, 0);
          keyLight.target.updateMatrixWorld();
          camera.position.set(5.1, 2.4, 5.6);
          controls.target.set(0, 0.76, 0);
          controls.update();
        }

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
      }
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", handleResize);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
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
      {mode === "drive" ? (
        <>
          {/* Top-Left: Track Telemetry & Speedometer */}
          <div className="pointer-events-none absolute left-3 top-3 flex items-center gap-3 rounded-xl border border-gold-500/40 bg-black/75 px-3.5 py-2 backdrop-blur">
            <div className="text-center">
              <div className="font-mono text-2xl font-extrabold leading-none text-white">{driveHud.speedKmh}</div>
              <div className="text-[9px] uppercase tracking-wider text-slate-400">km/h</div>
            </div>
            <div className="h-7 w-px bg-slate-700" />
            <div className="text-center">
              <div className="font-mono text-lg font-bold leading-none text-gold-400">{driveHud.gear}</div>
              <div className="text-[9px] uppercase text-slate-400">Gear</div>
            </div>
            <div className="h-7 w-px bg-slate-700" />
            <div className="text-[11px] leading-tight text-slate-200">
              <div>
                Lap <span className="font-mono font-bold text-cyan-300">{driveHud.lap}</span>
              </div>
              <div className="font-mono text-[10px] text-slate-400">{driveHud.lapTimeSec.toFixed(1)}s</div>
            </div>
            {driveHud.offTrack && (
              <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                草地减速
              </span>
            )}
          </div>

          {/* Top-Right: Drive Quick Controls */}
          <div className="absolute right-3 top-3 flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setAutoPilot((v) => !v)}
              className={`rounded-lg px-2.5 py-1.5 text-[11px] font-semibold backdrop-blur transition ${
                autoPilot
                  ? "bg-emerald-500 text-carbon-950"
                  : "border border-slate-700 bg-black/75 text-slate-200 hover:border-gold-500"
              }`}
            >
              {autoPilot ? "自动巡航: 开" : "自动巡航 Demo"}
            </button>
            <button
              type="button"
              onClick={() =>
                setDriveCam((prev) => (prev === "chase" ? "hood" : prev === "hood" ? "aerial" : "chase"))
              }
              className="rounded-lg border border-slate-700 bg-black/75 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 backdrop-blur hover:border-gold-500"
            >
              视角: {driveCam === "chase" ? "追尾" : driveCam === "hood" ? "车头" : "俯瞰"} (C)
            </button>
            <button
              type="button"
              onClick={resetDriveToStart}
              className="rounded-lg border border-slate-700 bg-black/75 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 backdrop-blur hover:border-gold-500"
            >
              回起跑线 (R)
            </button>
          </div>

          {/* Bottom-Left: Keyboard Hint */}
          <div className="pointer-events-none absolute bottom-3 left-3 rounded-lg bg-black/70 px-2.5 py-1 text-[11px] text-slate-200 backdrop-blur">
            <span className="font-semibold text-gold-400">W/A/S/D</span> 或 <span className="font-semibold text-gold-400">方向键</span> 驾驶 • <span className="font-semibold text-cyan-300">Space</span> 手刹 • <span className="font-semibold text-cyan-300">C</span> 切视角
          </div>

          {/* Bottom-Right: On-Screen Mouse/Touch Drive Pad */}
          <div className="absolute bottom-3 right-3 flex items-end gap-2 select-none">
            <div className="flex gap-1">
              <button
                type="button"
                onPointerDown={() => {
                  setAutoPilot(false);
                  driveKeysRef.current.left = true;
                }}
                onPointerUp={() => (driveKeysRef.current.left = false)}
                onPointerLeave={() => (driveKeysRef.current.left = false)}
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-700 bg-black/75 text-xs font-bold text-white active:bg-gold-500 active:text-carbon-950"
              >
                ◀
              </button>
              <button
                type="button"
                onPointerDown={() => {
                  setAutoPilot(false);
                  driveKeysRef.current.right = true;
                }}
                onPointerUp={() => (driveKeysRef.current.right = false)}
                onPointerLeave={() => (driveKeysRef.current.right = false)}
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-700 bg-black/75 text-xs font-bold text-white active:bg-gold-500 active:text-carbon-950"
              >
                ▶
              </button>
            </div>
            <div className="flex flex-col gap-1">
              <button
                type="button"
                onPointerDown={() => {
                  setAutoPilot(false);
                  driveKeysRef.current.up = true;
                }}
                onPointerUp={() => (driveKeysRef.current.up = false)}
                onPointerLeave={() => (driveKeysRef.current.up = false)}
                className="flex h-9 w-16 items-center justify-center rounded-lg border border-emerald-500/60 bg-emerald-500/20 text-[11px] font-bold text-emerald-300 active:bg-emerald-500 active:text-carbon-950"
              >
                油门 ▲
              </button>
              <button
                type="button"
                onPointerDown={() => {
                  setAutoPilot(false);
                  driveKeysRef.current.down = true;
                }}
                onPointerUp={() => (driveKeysRef.current.down = false)}
                onPointerLeave={() => (driveKeysRef.current.down = false)}
                className="flex h-8 w-16 items-center justify-center rounded-lg border border-rose-500/60 bg-rose-500/20 text-[11px] font-bold text-rose-300 active:bg-rose-500 active:text-white"
              >
                刹车 ▼
              </button>
            </div>
          </div>
        </>
      ) : (
        <>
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
        </>
      )}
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
