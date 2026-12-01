class_name GlbRuntimeLoader
extends Node

## Runtime .glb (glTF 2.0) and wrap texture loader for Godot 4 Web & Desktop.
## Downloads assets from Supabase Storage URLs, caches buffers in memory,
## instantiates via GLTFDocument, and normalizes ornament bounds.

signal asset_loaded(slot: String, instance: Node3D)
signal texture_loaded(texture: ImageTexture)
signal load_failed(slot: String, reason: String)

const ORNAMENT_MAX_EXTENT_M: float = 0.25

var _buffer_cache: Dictionary = {}


func load_glb_into_slot(slot: String, url: String, target_parent: Node3D, normalize_ornament: bool = false) -> void:
	if url.is_empty() or target_parent == null:
		return

	if _buffer_cache.has(url):
		_instantiate_from_bytes(slot, _buffer_cache[url], target_parent, normalize_ornament)
		return

	var http := HTTPRequest.new()
	add_child(http)
	http.request_completed.connect(
		func(result: int, response_code: int, _headers: PackedStringArray, body: PackedByteArray) -> void:
			http.queue_free()
			if result != HTTPRequest.RESULT_SUCCESS or response_code < 200 or response_code >= 300:
				load_failed.emit(slot, "HTTP error %d (code %d) for %s" % [result, response_code, url])
				return
			_buffer_cache[url] = body
			_instantiate_from_bytes(slot, body, target_parent, normalize_ornament)
	)
	var err := http.request(url)
	if err != OK:
		http.queue_free()
		load_failed.emit(slot, "Failed to start HTTPRequest (%d) for %s" % [err, url])


func _instantiate_from_bytes(
	slot: String,
	bytes: PackedByteArray,
	target_parent: Node3D,
	normalize_ornament: bool
) -> void:
	var doc := GLTFDocument.new()
	var state := GLTFState.new()
	var parse_err := doc.append_from_buffer(bytes, "", state)
	if parse_err != OK:
		load_failed.emit(slot, "GLTFDocument parse failed (%d)" % parse_err)
		return

	var generated: Node = doc.generate_scene(state)
	if not (generated is Node3D):
		if generated != null:
			generated.queue_free()
		load_failed.emit(slot, "Generated GLTF root is not a Node3D")
		return

	var root_3d := generated as Node3D

	# Clear previous runtime-mounted children under this slot Marker3D
	for child in target_parent.get_children():
		if child.get_meta("runtime_mounted", false):
			child.queue_free()

	root_3d.set_meta("runtime_mounted", true)
	target_parent.add_child(root_3d)

	if normalize_ornament:
		_normalize_scale(root_3d, ORNAMENT_MAX_EXTENT_M)

	asset_loaded.emit(slot, root_3d)


func _normalize_scale(node: Node3D, max_extent: float) -> void:
	var aabb := _compute_combined_aabb(node)
	var longest := maxf(aabb.size.x, maxf(aabb.size.y, aabb.size.z))
	if longest > 0.001:
		var factor := max_extent / longest
		node.scale = Vector3.ONE * factor


func _compute_combined_aabb(root: Node3D) -> AABB:
	var combined := AABB()
	var first := true
	var stack: Array[Node] = [root]
	while not stack.is_empty():
		var cur: Node = stack.pop_back()
		if cur is MeshInstance3D and cur.mesh != null:
			var local_aabb: AABB = cur.mesh.get_aabb()
			if first:
				combined = local_aabb
				first = false
			else:
				combined = combined.merge(local_aabb)
		for child in cur.get_children():
			stack.append(child)
	return combined


func load_wrap_texture(url: String) -> void:
	if url.is_empty():
		return

	var http := HTTPRequest.new()
	add_child(http)
	http.request_completed.connect(
		func(result: int, response_code: int, _headers: PackedStringArray, body: PackedByteArray) -> void:
			http.queue_free()
			if result != HTTPRequest.RESULT_SUCCESS or response_code < 200 or response_code >= 300:
				load_failed.emit("wrap_texture", "Texture HTTP error %d" % response_code)
				return
			var img := Image.new()
			var err := img.load_webp_from_buffer(body)
			if err != OK:
				err = img.load_png_from_buffer(body)
			if err != OK:
				err = img.load_jpg_from_buffer(body)
			if err != OK:
				load_failed.emit("wrap_texture", "Unsupported image format")
				return
			var tex := ImageTexture.create_from_image(img)
			texture_loaded.emit(tex)
	)
	if http.request(url) != OK:
		http.queue_free()
