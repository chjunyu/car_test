extends Node3D

## Controls the left and right adjacent parked reference vehicles
## in Door Safety Mode and highlights collision warning states.

@onready var parked_left: MeshInstance3D = $ParkedCarLeft
@onready var parked_right: MeshInstance3D = $ParkedCarRight

const REF_CAR_HALF_WIDTH_M: float = 0.92


func update_bay_layout(bay_width_m: float, is_colliding: bool, gap_cm: float) -> void:
	# Center-to-center spacing so inner edges sit exactly at +/- (bay_width / 2)
	var offset_x: float = (bay_width_m * 0.5) + REF_CAR_HALF_WIDTH_M
	parked_left.position.x = -offset_x
	parked_right.position.x = offset_x

	var mat := StandardMaterial3D.new()
	if is_colliding:
		mat.albedo_color = Color(0.92, 0.22, 0.22, 0.85)
		mat.emission_enabled = true
		mat.emission = Color(0.85, 0.12, 0.12)
		mat.emission_energy_multiplier = 0.9
	elif gap_cm < 15.0:
		mat.albedo_color = Color(0.95, 0.72, 0.18, 0.85)
		mat.emission_enabled = true
		mat.emission = Color(0.8, 0.55, 0.1)
		mat.emission_energy_multiplier = 0.4
	else:
		mat.albedo_color = Color(0.28, 0.34, 0.42, 0.85)

	parked_left.set_surface_override_material(0, mat)
	parked_right.set_surface_override_material(0, mat)
