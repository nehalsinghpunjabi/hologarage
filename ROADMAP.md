# Roadmap

Future work, and where each piece plugs in. Nothing here is started. Ordered by what it would add to
the demo as it stands.

## Next

| Item                           | Seam                                                | Notes                                                                                                                                                                   |
| ------------------------------ | --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Tune on real hands**         | `config/gesture.config.ts`                          | Thresholds are checked against six photographs. A recorded session per user would give an actual reliability figure, and pinch has never been tested on a real hand.    |
| **Engine sound** (FR-AUD-*)    | New `AudioEngine`; `audio` already has a frame slot | Follow `uEngineIntensity`, so sound and lights rise together. Browsers block audio until the user interacts, and a gesture does not count — it needs a click somewhere. |
| **Spawn particles** (FR-SPN-1) | `animations/spawnTimeline.ts`                       | The timeline already produces `gather`, `spiral` and `pulse`; nothing reads them.                                                                                       |
| **Compressed model**           | `VehicleLoader`                                     | 10.8 MB today. Meshopt and KTX2 would cut most of it; both need decoders vendored locally (no CDN at runtime).                                                          |

## Later

| Item                             | Seam                                                                        | Notes                                                                                                                                         |
| -------------------------------- | --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| **Doors**                        | `DoorController`, written and dormant                                       | Needs a model with separated doors ([ASSET_VALIDATION.md §5](ASSET_VALIDATION.md)), then `peace`, `threeFingers`, `fist` in `ACTIVE_GESTURES` |
| **Spin a wheel by hand**         | `WheelController.spin`, `SPIN_WHEEL` intent                                 | Needs `point` active for selection, and a grab that targets a part rather than the car                                                        |
| **Two-hand scaling** (FR-GST-13) | `GestureSystem` evaluates both hands                                        | One recognizer and one intent                                                                                                                 |
| **More cars**                    | `VEHICLE_ASSET`, `PART_PATTERNS`                                            | Controllers bind to a `VehicleRig`, not to this car                                                                                           |
| **Voice**                        | `IntentQueue`                                                               | Emit the same intents                                                                                                                         |
| **WebXR**                        | `HandTrackingSource`                                                        | A headset supplies metric hand joints directly                                                                                                |
| **Garage mode**                  | `StudioEnvironment`, `GarageFloor`, `AmbientParticles`, `CameraDriftSystem` | The original environment is still in the repository, unmounted                                                                                |
