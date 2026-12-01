extends Node3D

## Main 3D Garage controller:
## - Modular Marker3D attach points + runtime GLTFDocument .glb loading
## - 4-wheel VehicleBody3D physics & oval test track driving mode
## - Wind tunnel GPUParticles3D visualization
## - Door collision safety telemetry between two adjacent parked vehicles
## - Orbit & third-person chase camera

@onready var glb_loader: GlbRuntimeLoader = $GlbRuntimeLoader
@onready var vehicle_body: VehicleBody3D = $VehicleAssembly
@onready var chassis_root: Node3D = $VehicleAssembly/ChassisMesh
@onready var body_placeholder: MeshInstance3D = $VehicleAssembly/ChassisMesh/BodyPlaceholder
@onready var pivot_door_left: Node3D = $VehicleAssembly/ChassisMesh/PivotDoorLeft
@onready var pivot_door_right: Node3D = $VehicleAssembly/ChassisMesh/PivotDoorRight
@onready var door_left_mesh: MeshInstance3D = $VehicleAssembly/ChassisMesh/PivotDoorLeft/DoorLeftMesh
@onready var door_right_mesh: MeshInstance3D = $VehicleAssembly/ChassisMesh/PivotDoorRight/DoorRightMesh
@onready var wheels: Array[VehicleWheel3D] = [
	$VehicleAssembly/WheelFL,
	$VehicleAssembly/WheelFR,
	$VehicleAssembly/WheelRL,
	$VehicleAssembly/WheelRR,
]
@onready var wind_tunnel_rig: Node3D = $WindTunnelRig
@onready var wind_particles: GPUParticles3D = $WindTunnelRig/AirflowParticles
@onready var door_safety_stage: Node3D = $DoorSafetyStage
@onready var test_track: Node3D = $TestTrack
@onready var camera_rig: Node3D = $CameraRig
@onready var camera: Camera3D = $CameraRig/Camera3D

var current_mode: String = "garage"
var current_config: Dictionary = {}
var door_angle_deg: float = 0.0
var bay_width_m: float = 2.4
var _orbit_dragging: bool = false
var _telemetry_timer: float = 0.0

const VEHICLE_WIDTH_M: float = 1.92
const DOOR_LENGTH_M: float = 1.05
const BASE_SUSPENSION_REST: float = 0.16
const MAX_ENGINE_FORCE: float = 420.0
const MAX_STEER_RAD: float = 0.48
const DRIVE_SPAWN_POS: Vector3 = Vector3(0.0, 0.55, 0.0)


func _ready() -> void:
	WebBridge.build_loaded.connect(_on_build_loaded)
	WebBridge.part_updated.connect(_on_part_updated)
	WebBridge.mode_changed.connect(_on_mode_changed)
	WebBridge.preview_requested.connect(_on_preview_requested)
	glb_loader.texture_loaded.connect(_on_wrap_texture_loaded)
	_apply_mode("garage", {})


func _unhandled_input(event: InputEvent) -> void:
	if current_mode == "drive":
		if event is InputEventKey and event.pressed and event.keycode == KEY_R:
			_reset_vehicle_pose()
		return

	if event is InputEventMouseButton:
		if event.button_index == MOUSE_BUTTON_LEFT:
			_orbit_dragging = event.pressed
		elif event.button_index == MOUSE_BUTTON_WHEEL_UP and event.pressed:
			camera.position.z = clampf(camera.position.z - 0.45, 3.2, 11.0)
		elif event.button_index == MOUSE_BUTTON_WHEEL_DOWN and event.pressed:
			camera.position.z = clampf(camera.position.z + 0.45, 3.2, 11.0)
	elif event is InputEventMouseMotion and _orbit_dragging:
		camera_rig.rotate_y(-event.relative.x * 0.008)


func _physics_process(delta: float) -> void:
	if current_mode == "garage" or current_mode == "wind_tunnel":
		if not _orbit_dragging:
			camera_rig.rotate_y(delta * 0.22)
	elif current_mode == "drive":
		_handle_drive_physics(delta)
		_update_chase_camera(delta)


func _handle_drive_physics(delta: float) -> void:
	var steer_input := Input.get_axis("ui_right", "ui_left")
	var throttle_input := Input.get_axis("ui_down", "ui_up")
	var braking := Input.is_key_pressed(KEY_SPACE)

	vehicle_body.steering = move_toward(vehicle_body.steering, steer_input * MAX_STEER_RAD, delta * 3.0)
	vehicle_body.engine_force = 0.0 if braking else throttle_input * MAX_ENGINE_FORCE
	vehicle_body.brake = 18.0 if braking else 0.0

	_telemetry_timer += delta
	if _telemetry_timer >= 0.2:
		_telemetry_timer = 0.0
		var speed_kmh: float = vehicle_body.linear_velocity.length() * 3.6
		WebBridge.send_to_web("DRIVE_TELEMETRY", {
			"speed_kmh": snappedf(speed_kmh, 0.1),
			"steering_deg": snappedf(rad_to_deg(vehicle_body.steering), 0.5),
			"braking": braking,
		})


func _update_chase_camera(delta: float) -> void:
	var target_pos: Vector3 = vehicle_body.global_position
	camera_rig.global_position = camera_rig.global_position.lerp(target_pos, clampf(delta * 6.0, 0.0, 1.0))
	var target_yaw: float = vehicle_body.rotation.y
	camera_rig.rotation.y = lerp_angle(camera_rig.rotation.y, target_yaw, clampf(delta * 4.5, 0.0, 1.0))


func _reset_vehicle_pose() -> void:
	vehicle_body.linear_velocity = Vector3.ZERO
	vehicle_body.angular_velocity = Vector3.ZERO
	vehicle_body.global_position = DRIVE_SPAWN_POS
	vehicle_body.rotation = Vector3.ZERO
	camera_rig.global_position = Vector3.ZERO
	camera_rig.rotation = Vector3.ZERO


func _on_build_loaded(vehicle_config: Dictionary) -> void:
	current_config = vehicle_config
	var paint: Dictionary = vehicle_config.get("paint", {})
	_apply_paint(
		str(paint.get("primary_hex", "#D4AF37")),
		float(paint.get("metallic", 0.82)),
		float(paint.get("roughness", 0.25))
	)
	var wrap_url: Variant = paint.get("wrap_texture_url", null)
	if wrap_url is String and not wrap_url.is_empty():
		glb_loader.load_wrap_texture(wrap_url)

	var suspension: float = clampf(float(vehicle_config.get("suspension_offset", 0.0)), -0.06, 0.06)
	chassis_root.position.y = 0.52 + suspension
	for wheel in wheels:
		wheel.wheel_rest_length = clampf(BASE_SUSPENSION_REST + suspension, 0.08, 0.28)

	var parts: Dictionary = vehicle_config.get("parts", {})
	var ornament_url: Variant = parts.get("ornament_glb_url", null)
	if ornament_url is String and not ornament_url.is_empty():
		var marker := chassis_root.get_node_or_null("slot_hood_ornament") as Node3D
		glb_loader.load_glb_into_slot("hood_ornament", ornament_url, marker, true)


func _on_part_updated(slot: String, part_id: String, glb_url: String) -> void:
	if slot == "paint_primary":
		_apply_paint(part_id, 0.82, 0.25)
		return
	if slot == "wrap_texture" and not glb_url.is_empty():
		glb_loader.load_wrap_texture(glb_url)
		return

	if slot == "wheel" and not glb_url.is_empty():
		for i in range(wheels.size()):
			glb_loader.load_glb_into_slot("wheel_%d" % i, glb_url, wheels[i], false)
		return

	var marker := chassis_root.get_node_or_null("slot_" + slot) as Node3D
	if marker != null:
		marker.set_meta("active_part_id", part_id)
		if not glb_url.is_empty():
			glb_loader.load_glb_into_slot(slot, glb_url, marker, slot == "hood_ornament")


func _apply_paint(hex_color: String, metallic: float, roughness: float) -> void:
	var mat := StandardMaterial3D.new()
	mat.albedo_color = Color.html(hex_color)
	mat.metallic = metallic
	mat.roughness = roughness
	body_placeholder.set_surface_override_material(0, mat)
	door_left_mesh.set_surface_override_material(0, mat)
	door_right_mesh.set_surface_override_material(0, mat)


func _on_wrap_texture_loaded(tex: ImageTexture) -> void:
	var mat := StandardMaterial3D.new()
	mat.albedo_texture = tex
	mat.metallic = 0.65
	mat.roughness = 0.28
	body_placeholder.set_surface_override_material(0, mat)


func _on_mode_changed(mode: String, params: Dictionary) -> void:
	_apply_mode(mode, params)


func _apply_mode(mode: String, params: Dictionary) -> void:
	current_mode = mode
	wind_tunnel_rig.visible = (mode == "wind_tunnel")
	wind_particles.emitting = (mode == "wind_tunnel")
	door_safety_stage.visible = (mode == "door_safety")
	test_track.visible = (mode == "drive")

	if mode == "drive":
		_reset_vehicle_pose()
		vehicle_body.freeze = false
		camera.position = Vector3(0.0, 2.8, 7.2)
		camera.rotation_degrees = Vector3(-16.0, 0.0, 0.0)
	else:
		vehicle_body.freeze = true
		_reset_vehicle_pose()
		camera.position = Vector3(0.0, 2.2, 6.2)
		camera.rotation_degrees = Vector3(-20.0, 0.0, 0.0)

	if mode == "door_safety":
		bay_width_m = float(params.get("bay_width", 2.4))
		door_angle_deg = clampf(float(params.get("door_angle", 35.0)), 0.0, 70.0)
		camera.position = Vector3(0.0, 5.2, 4.6)
		camera.rotation_degrees = Vector3(-48.0, 0.0, 0.0)
		_evaluate_door_safety()
	else:
		pivot_door_left.rotation_degrees.y = 0.0
		pivot_door_right.rotation_degrees.y = 0.0


func _evaluate_door_safety() -> void:
	pivot_door_left.rotation_degrees.y = -door_angle_deg
	pivot_door_right.rotation_degrees.y = door_angle_deg

	var side_clearance_m: float = maxf(0.0, (bay_width_m - VEHICLE_WIDTH_M) * 0.5)
	var door_protrusion_m: float = DOOR_LENGTH_M * sin(deg_to_rad(door_angle_deg))
	var gap_cm: float = (side_clearance_m - door_protrusion_m) * 100.0
	var is_colliding: bool = gap_cm <= 0.0

	var max_sin: float = clampf(side_clearance_m / DOOR_LENGTH_M, 0.0, 1.0)
	var max_safe_angle: int = int(floor(rad_to_deg(asin(max_sin))))

	if door_safety_stage.has_method("update_bay_layout"):
		door_safety_stage.call("update_bay_layout", bay_width_m, is_colliding, maxf(0.0, gap_cm))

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
