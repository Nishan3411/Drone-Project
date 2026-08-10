# SIH prototype boundaries and limitations

## SIH prototype boundaries

- The drone is an **application-level simulator**, not a physical drone, PX4, or AirSim.
- Geofence checking uses a deterministic simulated region and restricted polygon. It is not real airspace or regulatory clearance.
- Payload release and delivery acknowledgement are simulated. No physical payload controller is connected.
- The map is a prototype visualization, not a production GIS/aviation-navigation system.
- AI performs person/animal object detection only. It does not identify people, recognize faces, diagnose condition, or determine alive/dead state.
- First AI model-weight download requires internet access. A cached browser may work later, but fully offline first launch is not guaranteed.
- No representative disaster-environment benchmark is committed, so real-world precision/recall is unknown.
- Laptop/device GPS describes the camera device location. Accurate aerial target geolocation needs drone GNSS, camera pose, altitude, calibration, and projection logic.
- Email verification depends on a correctly configured provider and permitted/verified sender. Automated tests intentionally do not send external email.

## Real-world production gaps

- Integrate and certify a physical drone flight controller and command protocol.
- Integrate a physical payload mechanism with independent safety interlocks.
- Replace the simulated geofence with authoritative GIS/airspace data and operational approval processes.
- Add TLS termination, managed secrets, key rotation, hardened cookies/session strategy, infrastructure monitoring, backups, disaster recovery, and retention jobs.
- Perform threat modeling, penetration testing, privacy review, and operational safety review.
- Validate AI on representative aerial disaster imagery, including weather, occlusion, altitude, camera angle, and regional bias.
- Add redundant positioning, calibrated target geolocation, link-loss procedures, and regulatory compliance.
- Add full browser automation for simulator disconnect/reconnect, backend/database outage recovery, and the complete multi-role simulator flight workflow.

## Dependency decision

`@huggingface/transformers@3.8.1` currently pulls a `sharp` version affected by two high-severity 2026 libvips advisories reported by `npm audit`. No compatible patched release was available during this audit. Browser inference uses ONNX Runtime Web rather than the Node `sharp` preprocessing path, which reduces exposure for the deployed browser workflow but does not remove the supply-chain finding. Do not blindly force an incompatible upgrade; track the upstream release, update promptly when available, and keep server-side processing of untrusted images disabled.

## Known non-blocking warning

TanStack Router reports that the `Dashboard` export from a route file cannot be code-split. It affects bundle optimization, not correctness. The previous authentication hydration mismatch was fixed in Phase 7.
