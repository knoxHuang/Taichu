extends Node2D

var tick := 0
var tracks := {}
var pads := []
var actors := []
var history := []

func shape_for(node: CollisionObject2D):
	var collider := CollisionShape2D.new()
	collider.shape = CircleShape2D.new()
	collider.shape.radius = 4
	node.add_child(collider)

func _ready():
	pads = [$West/Pad, $East/Pad]
	if "--owner" in OS.get_cmdline_user_args():
		set_physics_process(false)
		for key in ["Transient", "Owned"]:
			var copy = $West/Pad.duplicate()
			copy.name = key
			add_child(copy)
			if key == "Owned":
				copy.owner = self
		var packed := PackedScene.new()
		assert(packed.pack(self) == OK)
		assert(ResourceSaver.save(packed, "res://snapshot.tscn") == OK)
		get_tree().quit()
		return
	for pad in pads:
		var key = str(get_path_to(pad))
		tracks[key] = {"launch":pad.launch, "source":pad.scene_file_path, "peak":0.0, "contacts":[], "events":[]}
		var actor := CharacterBody2D.new()
		shape_for(actor)
		pad.add_child(actor)
		actors.append(actor)
		for event in ["star", "bell"]:
			var area := Area2D.new()
			shape_for(area)
			area.position.y = -104 if event == "star" else -144
			pad.add_child(area)
			area.body_entered.connect(func(body):
				if body == actor:
					tracks[key].contacts.append([event, tick])
					if not area.has_meta("used") or "--raw" in OS.get_cmdline_user_args():
						area.set_meta("used", true)
						tracks[key].events.append([event, tick])
			)

func _physics_process(dt):
	tick += 1
	var frame := {"tick":tick}
	for i in range(pads.size()):
		var pad = pads[i]
		var actor = actors[i]
		var key = str(get_path_to(pad))
		if tick == 1:
			actor.velocity.y = -pad.launch
		actor.velocity.y += 960 * dt
		actor.move_and_slide()
		if actor.position.y >= 0:
			actor.position.y = 0
			actor.velocity.y = 0
		var height = snappedf(-actor.position.y, 0.01)
		tracks[key].peak = max(tracks[key].peak, height)
		frame[key] = {"height":height, "speed":actor.velocity.y, "onPad":height == 0}
	history.append(frame)
	if tick == 80:
		print("RESULT ", JSON.stringify({"summary":tracks,"frames":history}))
		get_tree().quit()
