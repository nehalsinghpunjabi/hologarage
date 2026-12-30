# Roadmap

Future work, and where each piece plugs in. Nothing here is started. Ordered by what it would add to
the demo as it stands.

## Next

| Item                   | Seam                       | Notes                                                                                                                                                                    |
| ---------------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Tune on real hands** | `config/gesture.config.ts` | Thresholds are checked against six photographs. A recorded session per user would give an actual reliability figure, and the reworked pinch needs trying on a real hand. |
| **Compressed model**   | `VehicleLoader`            | 10.8 MB today. Meshopt and KTX2 would cut most of it; both need decoders vendored locally (no CDN at runtime).                                                           |

## Later

| Item                             | Seam                                                                        | Notes                                                                                                                                                                    |
| -------------------------------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Single doors**                 | `PanelController.setTarget`, `SET_DOOR_TARGET` intent                       | Add `peace` and `threeFingers` to `ACTIVE_GESTURES`                                                                                                                      |
| **Spin a wheel by hand**         | `WheelController.spin`, `SPIN_WHEEL` intent                                 | Needs `point` active for selection, and a grab that targets a part rather than the car                                                                                   |
| **Two-hand scaling** (FR-GST-13) | `GestureSystem` evaluates both hands                                        | One recognizer and one intent                                                                                                                                            |
| **More cars**                    | `VEHICLE_ASSET`, `PART_PATTERNS`                                            | Controllers bind to a `VehicleRig`, not to this car                                                                                                                      |
| **Voice**                        | `IntentQueue`                                                               | Emit the same intents                                                                                                                                                    |
| **WebXR**                        | `HandTrackingSource`                                                        | A headset supplies metric hand joints directly                                                                                                                           |
| **Garage mode**                  | `StudioEnvironment`, `GarageFloor`, `AmbientParticles`, `CameraDriftSystem` | The original environment is still in the repository, unmounted. `AmbientParticles` must build its material directly first, as `SpawnParticles` does, or it will not move |
