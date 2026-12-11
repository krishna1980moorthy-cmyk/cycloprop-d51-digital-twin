import * as THREE from 'three';

export interface TwinMaterials {
  cfrpMatte: THREE.MeshStandardMaterial;
  cfrpGloss: THREE.MeshStandardMaterial;
  bladeSkinOpaque: THREE.MeshStandardMaterial;
  bladeSkinXray: THREE.MeshPhysicalMaterial;
  bladeCoreOpaque: THREE.MeshStandardMaterial;
  bladeCoreXray: THREE.MeshStandardMaterial;
  alum7075: THREE.MeshStandardMaterial;
  steel174PH: THREE.MeshStandardMaterial;
  tungsten: THREE.MeshStandardMaterial;
  dp420Adhesive: THREE.MeshStandardMaterial;
  igusPolymer: THREE.MeshStandardMaterial;
  beltRubber: THREE.MeshStandardMaterial;
  motorAnodized: THREE.MeshStandardMaterial;
  servoBody: THREE.MeshStandardMaterial;
}

export function createTwinMaterials(): TwinMaterials {
  return {
    cfrpMatte: new THREE.MeshStandardMaterial({
      color: 0x202429,
      roughness: 0.56,
      metalness: 0.18,
    }),
    cfrpGloss: new THREE.MeshStandardMaterial({
      color: 0x282d34,
      roughness: 0.38,
      metalness: 0.24,
    }),
    bladeSkinOpaque: new THREE.MeshStandardMaterial({
      color: 0x23282f,
      roughness: 0.34,
      metalness: 0.22,
    }),
    bladeSkinXray: new THREE.MeshPhysicalMaterial({
      color: 0x34d399, // subtle emerald crystal tint — NO blue
      roughness: 0.15,
      metalness: 0.05,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    bladeCoreOpaque: new THREE.MeshStandardMaterial({
      color: 0xd9d2c5, // Rohacell ivory stone
      roughness: 0.85,
      metalness: 0.0,
    }),
    bladeCoreXray: new THREE.MeshStandardMaterial({
      color: 0xd9d2c5,
      roughness: 0.85,
      metalness: 0.0,
      transparent: true,
      opacity: 0.14,
      depthWrite: false,
    }),
    alum7075: new THREE.MeshStandardMaterial({
      color: 0xc8cdd4,
      roughness: 0.28,
      metalness: 0.88,
    }),
    steel174PH: new THREE.MeshStandardMaterial({
      color: 0x8e959e,
      roughness: 0.24,
      metalness: 0.92,
    }),
    tungsten: new THREE.MeshStandardMaterial({
      color: 0xc2b29f, // Warm tungsten-platinum sheen (distinct vs aluminum & steel, non-yellow)
      roughness: 0.26,
      metalness: 0.92,
    }),
    dp420Adhesive: new THREE.MeshStandardMaterial({
      color: 0x10b981, // Vivid emerald adhesive bondline accent
      roughness: 0.35,
      metalness: 0.05,
      emissive: 0x052e20,
      emissiveIntensity: 0.6,
    }),
    igusPolymer: new THREE.MeshStandardMaterial({
      color: 0xb8b2a6,
      roughness: 0.7,
      metalness: 0.05,
    }),
    beltRubber: new THREE.MeshStandardMaterial({
      color: 0x17191c,
      roughness: 0.88,
      metalness: 0.04,
    }),
    motorAnodized: new THREE.MeshStandardMaterial({
      color: 0x353b42,
      roughness: 0.28,
      metalness: 0.86,
    }),
    servoBody: new THREE.MeshStandardMaterial({
      color: 0x262b31,
      roughness: 0.36,
      metalness: 0.58,
    }),
  };
}

export function resolveMaterialForPart(id: string, mats: TwinMaterials): THREE.Material {
  if (id === 'blade_skin') return mats.bladeSkinOpaque;
  if (id === 'blade_core') return mats.bladeCoreOpaque;
  if (id === 'blade_tungsten') return mats.tungsten;
  if (id === 'blade_adh_link' || id === 'blade_adh_drive' || id === 'blade_adh_ballast') return mats.dp420Adhesive;
  if (id === 'blade_plug_link' || id === 'blade_plug_drive' || id === 'blade_horn_pin' || id === 'blade_horn_clip' || id === 'bearings_main') {
    return mats.steel174PH;
  }
  if (id === 'carrier_master' || id === 'motor_pulley' || id === 'rotor_pulley' || id === 'servo_horn_x' || id === 'servo_horn_y') {
    return mats.alum7075;
  }
  if (id === 'drive_belt') return mats.beltRubber;
  if (id === 'x2820_motor') return mats.motorAnodized;
  if (id === 'servo_x' || id === 'servo_y') return mats.servoBody;
  if (id === 'blade_spar' || id === 'blade_cap_top' || id === 'blade_cap_bot' || id === 'blade_horn') {
    return mats.cfrpGloss;
  }
  if (id === 'x_carriage' || id === 'y_carriage') return mats.alum7075;
  return mats.cfrpMatte;
}
