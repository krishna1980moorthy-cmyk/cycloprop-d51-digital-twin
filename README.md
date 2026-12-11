# CycloProp CP-REV-D51 — 3D CAD Digital Twin

Interactive Three.js + OpenCASCADE STEP Digital Twin for **Team CIPHER** (`TM-68EB51DB48F`, IIT Bombay Techfest PUSHPAK Stage 3).

## Features
- **Genuine CAD Geometry (`public/models/cycloprop_d51.glb`):** Tessellated `CP-REV-D49` frame/linkage + 14-body `SC02` balanced `NACA 0015` blades (`Ø320 × 200 mm`, `c = 45 mm`).
- **Closed-Form `d5Model.ts` Kinematics:** Exact TypeScript port of `d5_model.py` solving coupled Master Arm + 3× `OD5.5/ID3.0` follower pushrods + X/Y eccentric cross-slide & servo linkage (`< 1e-12°` parity).
- **Interactive Controls:**
  - `Rotor azimuth (0–360°)` & `Spin speed` (`Off / Slow / Nominal / Reserve`)
  - `Vector command (-180°..+180°)` & `Eccentricity |e| (0.0–4.0 mm)`
  - `Exploded view (0%–100%)` separating frame, rotor cage, cross-slide & internal blade layers
  - `See-through blades` X-ray revealing CFRP spar, caps, Rohacell core, `Ø3×70 mm` tungsten ballast, `17-4PH` root plugs & `DP420NS` bonds
  - `Show blade path` + 360° thrust vector arrow, `Labels`, `Isometric / End view / Side view` camera presets, and per-part hover inspection tooltips

## Local Development
```bash
npm install
npm run dev
```
