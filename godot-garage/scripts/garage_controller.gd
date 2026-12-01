extends Node3D

## Main 3D Garage controller: modular attach points, paint/material updates,
## wind tunnel GPUParticles3D, door collision safety check, and drive mode toggle.

@onready var vehicle_body: VehicleBody3D = $VehicleAssembly
@onready var chassis_root: Node3D = $VehicleAssembly/ChassisMesh
@onready var pivot_door_left: Node3D = $VehicleAssembly/ChassisMesh/PivotDoorLeft
@onready var pivot_door_right: Node3D = $VehicleAssembly/ChassisMesh/PivotDoorRight
@onready var wind_tunnel_rig: Node3D = $WindTunnelRig
@onready var door_safety_stage: Node3D = $DoorSafetyStage
@onready var test_track: Node3D = $TestTrack
@onready var camera_rig: Node3D = $CameraRig

var current_mode: String = "garage"
var current_config: Dictionary = {}
var door_angle_deg: float = 0.0
var bay_width_m: float = 2.4

const VEHICLE_WIDTH_M: float = 1.92
const DOOR_LENGTH_M: float = 1.05


func _ready() -> void:
	WebBridge.build_loaded.connect(_on_build_loaded)
	WebBridge.part_updated.connect(_on_part_updated)
	WebBridge.mode_changed.connect(_on_mode_changed)
	WebBridge.preview_requested.connect(_on_preview_requested)
	_apply_mode("garage", {})


func _physics_process(delta: float) -> void:
	if current_mode == "garage" or current_mode == "wind_tunnel":
		camera_rig.rotate_y(delta * 0.25)
	elif current_mode == "drive":
		_handle_drive_input()


func _handle_drive_input() -> void:
	var steer := Input.get_axis("ui_right", "ui_left") * 0.45
	var throttle := Input.get_axis("ui_down", "ui_up") * 320.0
	vehicle_body.steering = steer
	vehicle_body.engine_force = throttle


func _on_build_loaded(vehicle_config: Dictionary) -> void:
	current_config = vehicle_config
	var paint: Dictionary = vehicle_config.get("paint", {})
	_apply_paint(
		str(paint.get("primary_hex", "#D4AF37")),
		float(paint.get("metallic", 0.8)),
		float(paint.get("roughness", 0.25))
	)
	var suspension: float = float(vehicle_config.get("suspension_offset", 0.0))
	chassis_root.position.y = clampf(suspension, -0.06, 0.06)


func _on_part_updated(slot: String, part_id: String, _glb_url: String) -> void:
	if slot == "paint_primary":
		_apply_paint(part_id, 0.8, 0.25)
		return
	var marker := chassis_root.get_node_or_null("slot_" + slot)
	if marker != null:
		# Runtime GLTFDocument loader attaches downloaded .glb under this Marker3D.
		marker.set_meta("active_part_id", part_id)


func _apply_paint(hex_color: String, metallic: float, roughness: float) -> void:
	var mat := StandardMaterial3D.new()
	mat.albedo_color = Color.html(hex_color)
	mat.metallic = metallic
	mat.roughness = roughness
	for child in chassis_root.get_children():
		if child is MeshInstance3D:
			child.set_surface_override_material(0, mat)


func _on_mode_changed(mode: String, params: Dictionary) -> void:
	_apply_mode(mode, params)


func _apply_mode(mode: String, params: Dictionary) -> void:
	current_mode = mode
	wind_tunnel_rig.visible = (mode == "wind_tunnel")
	door_safety_stage.visible = (mode == "door_safety")
	test_track.visible = (mode == "drive")
	vehicle_body.freeze = (mode != "drive")

	if mode == "door_safety":
		bay_width_m = float(params.get("bay_width", 2.4))
		door_angle_deg = clampf(float(params.get("door_angle", 35.0)), 0.0, 70.0)
		_evaluate_door_safety()
	else:
		pivot_door_left.rotation_degrees.y = 0.0
		pivot_door_right.rotation_degrees.y = 0.0


func _evaluate_door_safety() -> void:
	pivot_door_left.rotation_degrees.y = -door_angle_deg
	pivot_door_right.rotation_degrees.y = door_angle_deg

	# Compute lateral clearance between door tip and adjacent parked vehicle.
	var side_clearance_m: float = maxf(0.0, (bay_width_m - VEHICLE_WIDTH_M) * 0.5)
	var door_protrusion_m: float = DOOR_LENGTH_M * sin(deg_to_rad(door_angle_deg))
	var gap_cm: float = (side_clearance_m - door_protrusion_m) * 100.0
	var is_colliding: bool = gap_cm <= 0.0

	var max_sin: float = clampf(side_clearance_m / DOOR_LENGTH_M, 0.0, 1.0)
	var max_safe_angle: int = int(floor(rad_to_deg(asin(max_sin))))

	WebBridge.send_to_web("SAFETY_TELEMETRY", {
		"left_gap_cm": snappedf(maxf(0.0, gap_cm), 0.1),
		"is_colliding": is_colliding,
		"max_safe_angle": max_safe_angle,
		"bay_width_m": bay_width_m,
	})


func _on_preview_requested(_width: int, _height: int) -> void:
	await RenderingServer.frame_post_draw
	var img: Image = get_viewport().get_texture().get_image()
	var png_bytes: PackedByteArray = img.save_png_to_buffer()
	var b64: String = Marshalls.raw_to_base64(png_bytes)
	WebBridge.send_to_web("PREVIEW_CAPTURED", {
		"image_base64": "data:image/png;base64," + b64,
	})
