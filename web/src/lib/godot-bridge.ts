export type GodotMode = "garage" | "wind_tunnel" | "door_safety" | "drive";

export interface VehicleConfig {
  chassis_id: string;
  parts: {
    wheel: string;
    spoiler: string;
    headlight: string;
    bodykit: string;
    ornament_glb_url: string | null;
  };
  paint: {
    primary_hex: string;
    secondary_hex: string;
    metallic: number;
    roughness: number;
    wrap_texture_url: string | null;
  };
  suspension_offset: number;
  custom_glb_url?: string | null;
}

export interface SafetyTelemetry {
  left_gap_cm: number;
  is_colliding: boolean;
  max_safe_angle: number;
  bay_width_m: number;
}

export interface DriveTelemetry {
  speed_kmh: number;
  steering_deg: number;
  braking: boolean;
}

export type GodotInboundMessage =
  | { type: "GODOT_READY"; payload: { version: string } }
  | { type: "SAFETY_TELEMETRY"; payload: SafetyTelemetry }
  | { type: "DRIVE_TELEMETRY"; payload: DriveTelemetry }
  | { type: "PREVIEW_CAPTURED"; payload: { image_base64: string } };

export type GodotOutboundMessage =
  | { type: "LOAD_BUILD"; payload: { vehicle_config: VehicleConfig } }
  | { type: "UPDATE_PART"; payload: { slot: string; part_id: string; glb_url?: string } }
  | { type: "SET_MODE"; payload: { mode: GodotMode; params?: Record<string, unknown> } }
  | { type: "CAPTURE_PREVIEW"; payload: { width: number; height: number } };

export function sendToGodot(iframe: HTMLIFrameElement | null, msg: GodotOutboundMessage): void {
  if (!iframe?.contentWindow) return;
  iframe.contentWindow.postMessage(JSON.stringify(msg), "*");
}

export function subscribeGodotMessages(handler: (msg: GodotInboundMessage) => void): () => void {
  const listener = (event: MessageEvent) => {
    if (typeof event.data !== "string") return;
    try {
      const parsed = JSON.parse(event.data) as GodotInboundMessage;
      if (parsed && typeof parsed.type === "string") {
        handler(parsed);
      }
    } catch {
      // Ignore non-JSON postMessage traffic
    }
  };
  window.addEventListener("message", listener);
  return () => window.removeEventListener("message", listener);
}
