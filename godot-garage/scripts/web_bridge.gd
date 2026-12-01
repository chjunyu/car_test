extends Node

## Bidirectional JSON bridge between Godot 4 (Web/WASM) and Next.js parent window.
## Uses JavaScriptBridge when running inside a browser iframe.

signal build_loaded(vehicle_config: Dictionary)
signal part_updated(slot: String, part_id: String, glb_url: String)
signal mode_changed(mode: String, params: Dictionary)
signal preview_requested(width: int, height: int)

var _js_callback: JavaScriptObject = null


func _ready() -> void:
	if OS.has_feature("web"):
		_setup_web_listener()
		send_to_web("GODOT_READY", {"version": "1.1"})


func _setup_web_listener() -> void:
	var window := JavaScriptBridge.get_interface("window")
	if window == null:
		return
	_js_callback = JavaScriptBridge.create_callback(_on_window_message)
	window.addEventListener("message", _js_callback)


func _on_window_message(args: Array) -> void:
	if args.is_empty():
		return
	var event: JavaScriptObject = args[0]
	var raw_data = event.data
	if typeof(raw_data) != TYPE_STRING:
		return

	var parsed: Variant = JSON.parse_string(raw_data)
	if typeof(parsed) != TYPE_DICTIONARY:
		return

	var msg_type: String = str(parsed.get("type", ""))
	var payload: Dictionary = parsed.get("payload", {})

	match msg_type:
		"LOAD_BUILD":
			build_loaded.emit(payload.get("vehicle_config", {}))
		"UPDATE_PART":
			part_updated.emit(
				str(payload.get("slot", "")),
				str(payload.get("part_id", "")),
				str(payload.get("glb_url", ""))
			)
		"SET_MODE":
			mode_changed.emit(str(payload.get("mode", "garage")), payload.get("params", {}))
		"CAPTURE_PREVIEW":
			preview_requested.emit(int(payload.get("width", 1280)), int(payload.get("height", 720)))


func send_to_web(msg_type: String, payload: Dictionary) -> void:
	var envelope := JSON.stringify({"type": msg_type, "payload": payload})
	if OS.has_feature("web"):
		var parent_win := JavaScriptBridge.get_interface("window").parent
		if parent_win != null:
			parent_win.postMessage(envelope, "*")
	else:
		print("[WebBridge -> Next.js] ", envelope)
