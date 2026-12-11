import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { createTwinMaterials, resolveMaterialForPart, type TwinMaterials } from './materials';
import { KIN_CONST, solveD5State, type D5State } from '../kinematics/d5Model';

export interface PartMeta {
  id: string;
  title: string;
  qty: string;
  material: string;
  mass: string;
  description: string;
}

export interface HoverInfo {
  meta: PartMeta;
  bladeIndex?: number;
}

export interface LabelSpec {
  id: string;
  text: string;
  anchor: THREE.Object3D;
  localOffset: THREE.Vector3;
}

export type CameraPreset = 'iso' | 'end' | 'side';

const SCALE = 0.01; // 100 mm = 1.0 unit

interface ExplodeBinding {
  obj: THREE.Object3D;
  basePos: THREE.Vector3;
  explodeDelta: THREE.Vector3;
}

export class CyclopropTwin {
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly controls: OrbitControls;
  private readonly mats: TwinMaterials;

  private partCatalog: Record<string, PartMeta> = {};
  private pickables: THREE.Mesh[] = [];
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2(-99, -99);
  private hoveredMesh: THREE.Mesh | null = null;
  private hoverRestoreMat: THREE.Material | null = null;

  // Assembly hierarchy groups
  private rootGroup = new THREE.Group();
  private rotorGroup = new THREE.Group();
  private endplateLinkGrp = new THREE.Group();
  private endplateDriveGrp = new THREE.Group();
  private mainShaftGrp = new THREE.Group();
  private rotorPulleyGrp = new THREE.Group();
  private motorPulleyGrp = new THREE.Group();

  private bladePivotGroups: THREE.Group[] = [];
  private bladeSkins: THREE.Mesh[] = [];
  private bladeCores: THREE.Mesh[] = [];
  private bladeLayerBindings: Array<{ obj: THREE.Object3D; delta: THREE.Vector3 }> = [];

  private yCarriageGrp = new THREE.Group();
  private xCarriageGrp = new THREE.Group();
  private carrierGrp = new THREE.Group();
  private servoHornXGrp = new THREE.Group();
  private servoHornYGrp = new THREE.Group();
  private servoLinkXGrp = new THREE.Group();
  private servoLinkYGrp = new THREE.Group();
  private pushrods: THREE.Group[] = [];

  private staticExplodeBindings: ExplodeBinding[] = [];

  // Kinematic & visual state
  private azimuthDeg = 0;
  private vectorDeg = 90;
  private eccMm = 4.0;
  private explodeFrac = 0.0;
  private xrayBlades = false;
  private showPath = true;
  private showLabels = false;
  private spinSpeedMode = 1; // 0: off, 1: slow, 2: nominal demo, 3: reserve demo
  private playing = true;
  private lastSolveGuess: [number, number] | undefined;

  // Path & thrust visuals
  private pathOverlayGrp = new THREE.Group();
  private thrustArrowGrp = new THREE.Group();
  private bladePathPoints: THREE.Vector3[] = [];
  private bladePathLine!: THREE.LineLoop;
  private chordVectors: THREE.Line[] = [];

  // Projected label anchors
  private labelSpecs: LabelSpec[] = [];
  private labelsLayerEl: HTMLElement | null = null;
  private labelEls: HTMLDivElement[] = [];

  // Smooth camera transition target
  private camTween: {
    active: boolean;
    fromPos: THREE.Vector3;
    toPos: THREE.Vector3;
    fromTgt: THREE.Vector3;
    toTgt: THREE.Vector3;
    t: number;
  } | null = null;

  private lastState: D5State = solveD5State(0, 90, 4.0);
  private onHoverChange?: (info: HoverInfo | null, clientX: number, clientY: number) => void;
  private onTelemetry?: (state: D5State, azimuthDeg: number, vectorDeg: number, eccMm: number, explodeFrac: number) => void;
  private lastFrameTs = performance.now();

  constructor(
    canvas: HTMLCanvasElement,
    labelsLayerEl: HTMLElement | null,
    callbacks: {
      onHoverChange?: (info: HoverInfo | null, x: number, y: number) => void;
      onTelemetry?: (state: D5State, azDeg: number, vecDeg: number, eccMm: number, explodeFrac: number) => void;
    } = {},
  ) {
    this.labelsLayerEl = labelsLayerEl;
    this.onHoverChange = callbacks.onHoverChange;
    this.onTelemetry = callbacks.onTelemetry;

    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    this.camera = new THREE.PerspectiveCamera(40, w / h, 0.05, 80);
    this.camera.position.set(4.5, 2.35, 4.75);

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
    this.renderer.setSize(w, h, false);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.65;

    this.mats = createTwinMaterials();

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.target.set(0, -0.18, 0);
    this.controls.minDistance = 1.4;
    this.controls.maxDistance = 14.0;

    this.setupLightingAndStage();
    this.setupPathOverlay();

    this.scene.add(this.rootGroup);
    window.addEventListener('resize', () => this.resize());
    canvas.addEventListener('pointermove', (e) => this.handlePointerMove(e));
    canvas.addEventListener('pointerleave', () => this.clearHover());
  }

  private setupLightingAndStage(): void {
    const hemi = new THREE.HemisphereLight(0xf4f4f5, 0x16191e, 0.85);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(5.5, 7.0, 5.2);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.bias = -0.0005;
    this.scene.add(key);

    const rimSubtle = new THREE.DirectionalLight(0xd4d4d8, 0.55);
    rimSubtle.position.set(-5.0, 2.5, -4.5);
    this.scene.add(rimSubtle);

    const fill = new THREE.DirectionalLight(0xf4f4f5, 0.95);
    fill.position.set(-3.5, -2.5, 5.0);
    this.scene.add(fill);

    // Subtle dark obsidian floor reference rings (y = -2.06 units, below lower base tubes)
    const ringMat = new THREE.LineBasicMaterial({ color: 0x3f3f46, transparent: true, opacity: 0.45 });
    for (const r of [1.8, 2.6, 3.4]) {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 72; i++) {
        const a = (i / 72) * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(a) * r, -2.06, Math.sin(a) * r));
      }
      this.scene.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), ringMat));
    }
  }

  private setupPathOverlay(): void {
    // Circular blade pitch locus (R = 160 mm = 1.60 units) at front/rear planes
    const rUnits = KIN_CONST.R * SCALE;
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i < 120; i++) {
      const a = (i / 120) * Math.PI * 2;
      pts.push(new THREE.Vector3(Math.cos(a) * rUnits, Math.sin(a) * rUnits, 1.04));
    }
    this.bladePathPoints = pts;
    const ringGeo = new THREE.BufferGeometry().setFromPoints(this.bladePathPoints);
    const ringMat = new THREE.LineBasicMaterial({ color: 0x10b981, transparent: true, opacity: 0.62 });
    this.bladePathLine = new THREE.LineLoop(ringGeo, ringMat);
    this.pathOverlayGrp.add(this.bladePathLine);

    const rearRing = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(pts.map((p) => new THREE.Vector3(p.x, p.y, -1.04))),
      new THREE.LineBasicMaterial({ color: 0x10b981, transparent: true, opacity: 0.28 }),
    );
    this.pathOverlayGrp.add(rearRing);

    // 4 dynamic chord vectors showing live blade pitch attitude on each blade
    for (let k = 0; k < 4; k++) {
      const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0.45, 0)]);
      const m = new THREE.LineBasicMaterial({ color: 0xf43f5e, transparent: true, opacity: 0.9 });
      const l = new THREE.Line(g, m);
      this.chordVectors.push(l);
      this.pathOverlayGrp.add(l);
    }

    // Main thrust vector arrow originating at rotor center, pointing in vector command direction
    const shaftGeo = new THREE.CylinderGeometry(0.025, 0.025, 1.4, 16);
    shaftGeo.translate(0, 0.7, 0);
    const coneGeo = new THREE.ConeGeometry(0.085, 0.28, 20);
    coneGeo.translate(0, 1.54, 0);
    const arrowMat = new THREE.MeshStandardMaterial({
      color: 0x10b981,
      emissive: 0x059669,
      emissiveIntensity: 0.75,
      roughness: 0.25,
    });
    const shaftMesh = new THREE.Mesh(shaftGeo, arrowMat);
    const coneMesh = new THREE.Mesh(coneGeo, arrowMat);
    this.thrustArrowGrp.add(shaftMesh, coneMesh);
    this.pathOverlayGrp.add(this.thrustArrowGrp);

    this.rootGroup.add(this.pathOverlayGrp);
  }

  public async load(): Promise<void> {
    const [catResp, gltf] = await Promise.all([
      fetch('./models/part_catalog.json'),
      new GLTFLoader().loadAsync('./models/cycloprop_d51.glb'),
    ]);
    this.partCatalog = (await catResp.json()) as Record<string, PartMeta>;

    const rawMeshes = new Map<string, THREE.Mesh>();
    gltf.scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        const cleanName = obj.name.replace(/_\d+$/, '');
        obj.userData.partKey = cleanName;
        obj.material = resolveMaterialForPart(cleanName, this.mats);
        obj.castShadow = true;
        obj.receiveShadow = true;
        rawMeshes.set(cleanName, obj);
      }
    });

    this.assembleHierarchy(rawMeshes);
    this.createLabelElements();
    this.updateKinematics(0);
    this.applyPresetCamera('iso', true);
  }

  private registerStaticPart(mesh: THREE.Mesh | undefined, explodeVec: THREE.Vector3): void {
    if (!mesh) return;
    mesh.userData.partKey = mesh.userData.partKey || mesh.name;
    this.pickables.push(mesh);
    this.rootGroup.add(mesh);
    this.staticExplodeBindings.push({
      obj: mesh,
      basePos: mesh.position.clone(),
      explodeDelta: explodeVec,
    });
  }

  private assembleHierarchy(raw: Map<string, THREE.Mesh>): void {
    // 1. Static frame & drive pieces with crisp axial explode vectors
    this.registerStaticPart(raw.get('upright_link'), new THREE.Vector3(0, 0, 1.05));
    this.registerStaticPart(raw.get('frame_stiffeners_link'), new THREE.Vector3(0, 0, 1.32));
    this.registerStaticPart(raw.get('cross_slide_base'), new THREE.Vector3(0, 0, 1.55));
    this.registerStaticPart(raw.get('servo_mount_plates'), new THREE.Vector3(0, 0, 1.92));
    this.registerStaticPart(raw.get('servo_x'), new THREE.Vector3(0.18, 0, 2.25));
    this.registerStaticPart(raw.get('servo_y'), new THREE.Vector3(0, -0.18, 2.25));

    this.registerStaticPart(raw.get('upright_drive'), new THREE.Vector3(0, 0, -1.05));
    this.registerStaticPart(raw.get('frame_stiffeners_drive'), new THREE.Vector3(0, 0, -1.32));
    this.registerStaticPart(raw.get('motor_mount_plate'), new THREE.Vector3(0, 0, -1.52));
    this.registerStaticPart(raw.get('drive_belt'), new THREE.Vector3(0, 0, -1.78));
    this.registerStaticPart(raw.get('x2820_motor'), new THREE.Vector3(0, -0.15, -2.28));

    this.registerStaticPart(raw.get('base_tubes'), new THREE.Vector3(0, -0.45, 0));
    this.registerStaticPart(raw.get('bearings_main'), new THREE.Vector3(0, 0, 0));

    // Motor pulley (spins 3.6x at (0, -58.6 mm))
    const mPulley = raw.get('motor_pulley');
    if (mPulley) {
      mPulley.userData.partKey = 'motor_pulley';
      this.pickables.push(mPulley);
      this.motorPulleyGrp.add(mPulley);
    }
    this.motorPulleyGrp.position.set(0, -58.6 * SCALE, 0);
    this.rootGroup.add(this.motorPulleyGrp);
    this.staticExplodeBindings.push({
      obj: this.motorPulleyGrp,
      basePos: this.motorPulleyGrp.position.clone(),
      explodeDelta: new THREE.Vector3(0, 0, -1.86),
    });

    // 2. Rotating Rotor Subassembly
    this.rootGroup.add(this.rotorGroup);
    const attachRotorPart = (grp: THREE.Group, key: string, expZ: number): void => {
      const m = raw.get(key);
      if (m) {
        m.userData.partKey = key;
        this.pickables.push(m);
        grp.add(m);
      }
      this.rotorGroup.add(grp);
      this.staticExplodeBindings.push({
        obj: grp,
        basePos: new THREE.Vector3(0, 0, 0),
        explodeDelta: new THREE.Vector3(0, 0, expZ),
      });
    };
    attachRotorPart(this.mainShaftGrp, 'main_shaft', 0);
    attachRotorPart(this.endplateLinkGrp, 'endplate_link', 0.42);
    attachRotorPart(this.endplateDriveGrp, 'endplate_drive', -0.42);
    attachRotorPart(this.rotorPulleyGrp, 'rotor_pulley', -1.86);

    // 3. 4x Balanced SC02 Blades (instantiating all 14 genuine solids per blade!)
    const bladeLayerOffsets: Record<string, THREE.Vector3> = {
      blade_skin: new THREE.Vector3(0.45, 0, 0),
      blade_cap_top: new THREE.Vector3(0.28, 0, 0),
      blade_cap_bot: new THREE.Vector3(-0.22, 0, 0),
      blade_core: new THREE.Vector3(0.0, -0.18, 0),
      blade_spar: new THREE.Vector3(0, 0, 0),
      blade_tungsten: new THREE.Vector3(0.0, 0.22, 0),
      blade_adh_ballast: new THREE.Vector3(0.0, 0.22, 0),
      blade_plug_link: new THREE.Vector3(0, 0, 0.44),
      blade_adh_link: new THREE.Vector3(0, 0, 0.24),
      blade_plug_drive: new THREE.Vector3(0, 0, -0.44),
      blade_adh_drive: new THREE.Vector3(0, 0, -0.24),
      blade_horn: new THREE.Vector3(0, 0, 0.56),
      blade_horn_pin: new THREE.Vector3(0, 0, 0.64),
      blade_horn_clip: new THREE.Vector3(0, 0, 0.72),
    };

    const bladeKeys = Object.keys(bladeLayerOffsets);
    for (let k = 0; k < 4; k++) {
      const pivGrp = new THREE.Group();
      for (const bKey of bladeKeys) {
        const proto = raw.get(bKey);
        if (!proto) continue;
        const clone = proto.clone();
        clone.material = resolveMaterialForPart(bKey, this.mats);
        clone.userData.partKey = bKey;
        clone.userData.bladeIndex = k + 1;
        clone.castShadow = true;
        clone.receiveShadow = true;
        this.pickables.push(clone);
        pivGrp.add(clone);

        if (bKey === 'blade_skin') this.bladeSkins.push(clone);
        if (bKey === 'blade_core') this.bladeCores.push(clone);
        this.bladeLayerBindings.push({ obj: clone, delta: bladeLayerOffsets[bKey] });
      }
      this.bladePivotGroups.push(pivGrp);
      this.rootGroup.add(pivGrp);
    }

    // 4. Kinematic Cross-Slide, Eccentric Carrier, Master Arm & 3x Pushrods
    const addSingleGroup = (grp: THREE.Group, key: string): void => {
      const m = raw.get(key);
      if (m) {
        m.userData.partKey = key;
        this.pickables.push(m);
        grp.add(m);
      }
      this.rootGroup.add(grp);
    };

    addSingleGroup(this.yCarriageGrp, 'y_carriage');
    addSingleGroup(this.xCarriageGrp, 'x_carriage');
    addSingleGroup(this.carrierGrp, 'carrier_master');

    addSingleGroup(this.servoHornXGrp, 'servo_horn_x');
    this.servoHornXGrp.position.set(68.0 * SCALE, -6.0 * SCALE, 0);

    addSingleGroup(this.servoHornYGrp, 'servo_horn_y');
    this.servoHornYGrp.position.set(-10.0 * SCALE, -60.0 * SCALE, 0);

    addSingleGroup(this.servoLinkXGrp, 'servo_link_x');
    addSingleGroup(this.servoLinkYGrp, 'servo_link_y');

    for (let i = 1; i <= 3; i++) {
      const grp = new THREE.Group();
      addSingleGroup(grp, `pushrod_${i}`);
      this.pushrods.push(grp);
    }

    // 5. Subsystem Label Anchors
    this.labelSpecs = [
      { id: 'lbl_blade', text: 'SC02 Balanced Blade (NACA 0015)', anchor: this.bladePivotGroups[1], localOffset: new THREE.Vector3(0, -0.1, 0) },
      { id: 'lbl_tungsten', text: 'Ø3×70 Tungsten LE Ballast (10%c)', anchor: this.bladePivotGroups[0], localOffset: new THREE.Vector3(0, 0.14, 0) },
      { id: 'lbl_root', text: '17-4PH Stepped Root Plug (22 mm)', anchor: this.bladePivotGroups[0], localOffset: new THREE.Vector3(0, -0.04, 1.0) },
      { id: 'lbl_master', text: 'Master Arm + Carrier (DOF 2→1)', anchor: this.carrierGrp, localOffset: new THREE.Vector3(0.85, 0.08, 1.08) },
      { id: 'lbl_pushrod', text: 'Pushrod OD5.5 / ID3.0 CFRP', anchor: this.pushrods[0], localOffset: new THREE.Vector3(0.68, 0.04, 1.08) },
      { id: 'lbl_xslide', text: 'X/Y Eccentric Slide + 6706 Brg', anchor: this.xCarriageGrp, localOffset: new THREE.Vector3(0, 0.28, 1.24) },
      { id: 'lbl_servo', text: 'CHASERVO DS09 (2x)', anchor: raw.get('servo_x') || this.rootGroup, localOffset: new THREE.Vector3(0.75, -0.12, 1.54) },
      { id: 'lbl_drive', text: '20T:72T 3MGT Drive (3.6:1)', anchor: raw.get('drive_belt') || this.rootGroup, localOffset: new THREE.Vector3(-0.32, -0.18, -1.22) },
      { id: 'lbl_motor', text: 'X2820 570KV Motor', anchor: raw.get('x2820_motor') || this.rootGroup, localOffset: new THREE.Vector3(0.28, -0.78, -1.68) },
    ];
  }

  private createLabelElements(): void {
    if (!this.labelsLayerEl) return;
    this.labelsLayerEl.innerHTML = '';
    this.labelEls = this.labelSpecs.map((spec) => {
      const el = document.createElement('div');
      el.className = 'pin-label';
      el.textContent = spec.text;
      this.labelsLayerEl?.appendChild(el);
      return el;
    });
    this.setLabelsVisible(this.showLabels);
  }

  private updateKinematics(dtSec: number): void {
    if (this.playing && this.spinSpeedMode > 0) {
      const degPerSec = this.spinSpeedMode === 1 ? 58 : this.spinSpeedMode === 2 ? 175 : 320;
      this.azimuthDeg = (this.azimuthDeg + degPerSec * dtSec) % 360;
    }

    const phi = (this.azimuthDeg * Math.PI) / 180;
    const st = solveD5State(phi, this.vectorDeg, this.eccMm, this.lastSolveGuess);
    this.lastSolveGuess = [st.a0, st.psi];
    this.lastState = st;

    const e = this.explodeFrac;

    // Update static explode bindings cleanly
    for (const b of this.staticExplodeBindings) {
      b.obj.position.copy(b.basePos).addScaledVector(b.explodeDelta, e);
    }

    // Rotate rotor shaft & pulleys
    this.rotorGroup.rotation.z = phi;
    this.motorPulleyGrp.rotation.z = phi * 3.6;

    // Position & orient all 4 balanced blades + radial/internal explode!
    for (let k = 0; k < 4; k++) {
      const p = phi + (k * Math.PI) / 2;
      const piv = st.pivots[k];
      const radDirX = Math.cos(p);
      const radDirY = Math.sin(p);
      const rExp = e * 0.55;
      const grp = this.bladePivotGroups[k];
      grp.position.set(piv.x * SCALE + radDirX * rExp, piv.y * SCALE + radDirY * rExp, 0);
      grp.rotation.z = p + -st.thetaRad[k];

      // Update chord vector indicators around rotor path
      const line = this.chordVectors[k];
      if (line) {
        const bx = piv.x * SCALE;
        const by = piv.y * SCALE;
        const chordHalf = 0.22;
        const dirAngle = p + Math.PI / 2 - st.thetaRad[k];
        const dx = Math.cos(dirAngle) * chordHalf;
        const dy = Math.sin(dirAngle) * chordHalf;
        const posAttr = line.geometry.getAttribute('position') as THREE.BufferAttribute;
        posAttr.setXYZ(0, bx - dx, by - dy, 1.045);
        posAttr.setXYZ(1, bx + dx * 1.35, by + dy * 1.35, 1.045);
        posAttr.needsUpdate = true;
      }
    }

    // Blade internal layer explosion (relative to each blade pivot)
    for (const bl of this.bladeLayerBindings) {
      bl.obj.position.copy(bl.delta).multiplyScalar(e);
    }

    // Cross-slide carriages & Eccentric Carrier + Master Arm
    const zLink = e * 1.55;
    const zCarr = e * 1.05;
    this.yCarriageGrp.position.set(0, st.ey * SCALE, zLink);
    this.xCarriageGrp.position.set(st.ex * SCALE, st.ey * SCALE, zLink * 0.92);

    this.carrierGrp.position.set(st.ex * SCALE, st.ey * SCALE, zCarr * 0.72);
    this.carrierGrp.rotation.z = st.psi;

    // Pushrods 1..3 (connecting Carrier pins k=1,2,3 -> Horn tips k=1,2,3)
    const rodZ = e * 0.72;
    for (let idx = 0; idx < 3; idx++) {
      const k = idx + 1;
      const cp = st.pins[k];
      const hp = st.tips[k];
      const rod = this.pushrods[idx];
      if (!rod) continue;
      rod.position.set(cp.x * SCALE, cp.y * SCALE, rodZ);
      rod.rotation.z = Math.atan2(hp.y - cp.y, hp.x - cp.x);
    }

    // Servo horns & links
    const hornZ = e * 2.1;
    this.servoHornYGrp.position.set(-10.0 * SCALE, -60.0 * SCALE - e * 0.18, hornZ);
    this.servoHornYGrp.rotation.z = st.ay;
    this.servoHornXGrp.position.set(68.0 * SCALE + e * 0.18, -6.0 * SCALE, hornZ);
    this.servoHornXGrp.rotation.z = -st.ax;

    const linkZ = e * 1.85;
    this.servoLinkYGrp.position.set(st.hornPinY.x * SCALE, st.hornPinY.y * SCALE, linkZ);
    this.servoLinkYGrp.rotation.z = Math.atan2(st.lugPinY.y - st.hornPinY.y, st.lugPinY.x - st.hornPinY.x);

    this.servoLinkXGrp.position.set(st.hornPinX.x * SCALE, st.hornPinX.y * SCALE, linkZ);
    this.servoLinkXGrp.rotation.z = Math.atan2(st.lugPinX.y - st.hornPinX.y, st.lugPinX.x - st.hornPinX.x);

    // Thrust vector arrow (cylinder along +Y by default -> rotate Z by vecRad - pi/2)
    const vRad = (this.vectorDeg * Math.PI) / 180;
    const thrustScale = 0.2 + 0.8 * (this.eccMm / KIN_CONST.E0);
    this.thrustArrowGrp.visible = this.eccMm > 0.08;
    this.thrustArrowGrp.scale.set(1, thrustScale, 1);
    this.thrustArrowGrp.rotation.z = vRad - Math.PI / 2;

    this.onTelemetry?.(st, this.azimuthDeg, this.vectorDeg, this.eccMm, this.explodeFrac);
  }

  private updateLabelsProjection(): void {
    if (!this.showLabels || !this.labelsLayerEl) return;
    const w = this.renderer.domElement.clientWidth;
    const h = this.renderer.domElement.clientHeight;
    const tmp = new THREE.Vector3();

    this.labelSpecs.forEach((spec, idx) => {
      const el = this.labelEls[idx];
      if (!el) return;
      spec.anchor.updateWorldMatrix(true, false);
      tmp.copy(spec.localOffset).applyMatrix4(spec.anchor.matrixWorld);
      tmp.project(this.camera);
      if (tmp.z > 1) {
        el.style.display = 'none';
        return;
      }
      el.style.display = 'block';
      const x = (tmp.x * 0.5 + 0.5) * w;
      const y = (-tmp.y * 0.5 + 0.5) * h;
      el.style.left = `${x.toFixed(1)}px`;
      el.style.top = `${y.toFixed(1)}px`;
    });
  }

  public start(): void {
    const loop = (now: number) => {
      requestAnimationFrame(loop);
      const dt = Math.min(0.05, (now - this.lastFrameTs) / 1000);
      this.lastFrameTs = now;

      if (this.camTween?.active) {
        this.camTween.t = Math.min(1, this.camTween.t + dt * 2.6);
        const s = 1 - Math.pow(1 - this.camTween.t, 3);
        this.camera.position.lerpVectors(this.camTween.fromPos, this.camTween.toPos, s);
        this.controls.target.lerpVectors(this.camTween.fromTgt, this.camTween.toTgt, s);
        if (this.camTween.t >= 1) this.camTween.active = false;
      }

      this.updateKinematics(dt);
      this.controls.update();
      this.updateLabelsProjection();
      this.renderer.render(this.scene, this.camera);
    };
    requestAnimationFrame(loop);
  }

  private handlePointerMove(ev: PointerEvent): void {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects(this.pickables, false);
    if (hits.length === 0) {
      this.clearHover();
      return;
    }
    const mesh = hits[0].object as THREE.Mesh;
    if (mesh !== this.hoveredMesh) {
      this.restoreHoveredMaterial();
      this.hoveredMesh = mesh;
      this.hoverRestoreMat = mesh.material as THREE.Material;
      const cloned = this.hoverRestoreMat.clone() as THREE.MeshStandardMaterial;
      if ('emissive' in cloned) {
        cloned.emissive.setHex(0x10b981);
        cloned.emissiveIntensity = 0.55;
      }
      mesh.material = cloned;
    }
    const key = (mesh.userData.partKey as string) || mesh.name;
    const meta = this.partCatalog[key] || { id: key, title: key, qty: '-', material: '-', mass: '-', description: '' };
    this.onHoverChange?.({ meta, bladeIndex: mesh.userData.bladeIndex as number | undefined }, ev.clientX, ev.clientY);
  }

  private restoreHoveredMaterial(): void {
    if (!this.hoveredMesh || !this.hoverRestoreMat) return;
    const curMat = this.hoveredMesh.material as THREE.Material;
    this.hoveredMesh.material = this.hoverRestoreMat;
    if (curMat !== this.hoverRestoreMat) {
      curMat.dispose();
    }
    this.hoverRestoreMat = null;
  }

  private clearHover(): void {
    this.restoreHoveredMaterial();
    this.hoveredMesh = null;
    this.onHoverChange?.(null, 0, 0);
  }

  // Public state setters
  public setAzimuthDeg(deg: number): void {
    this.azimuthDeg = ((deg % 360) + 360) % 360;
    this.updateKinematics(0);
  }
  public setVectorDeg(deg: number): void {
    this.vectorDeg = deg;
    this.updateKinematics(0);
  }
  public setEccMm(e: number): void {
    this.eccMm = Math.max(0, Math.min(KIN_CONST.E0, e));
    this.updateKinematics(0);
  }
  public setExplode(frac: number): void {
    this.explodeFrac = Math.max(0, Math.min(1, frac));
    this.updateKinematics(0);
  }
  public setSpinSpeedMode(mode: number): void {
    this.spinSpeedMode = mode;
  }
  public setPlaying(play: boolean): void {
    this.playing = play;
  }
  public setXrayBlades(xray: boolean): void {
    this.clearHover();
    this.xrayBlades = xray;
    for (const m of this.bladeSkins) {
      m.material = xray ? this.mats.bladeSkinXray : this.mats.bladeSkinOpaque;
    }
    for (const m of this.bladeCores) {
      m.material = xray ? this.mats.bladeCoreXray : this.mats.bladeCoreOpaque;
    }
  }
  public setPathVisible(show: boolean): void {
    this.showPath = show;
    this.pathOverlayGrp.visible = show;
  }
  public setLabelsVisible(show: boolean): void {
    this.showLabels = show;
    if (this.labelsLayerEl) {
      this.labelsLayerEl.classList.toggle('hidden', !show);
    }
    this.updateLabelsProjection();
  }
  public applyPresetCamera(preset: CameraPreset, instant = false): void {
    const tgt = new THREE.Vector3(0, -0.15, 0);
    const pos =
      preset === 'end'
        ? new THREE.Vector3(0, -0.15, 5.4)
        : preset === 'side'
          ? new THREE.Vector3(5.6, 0.05, 0)
          : new THREE.Vector3(4.35, 2.25, 4.6);

    if (instant) {
      this.camera.position.copy(pos);
      this.controls.target.copy(tgt);
      this.controls.update();
    } else {
      this.camTween = {
        active: true,
        fromPos: this.camera.position.clone(),
        toPos: pos,
        fromTgt: this.controls.target.clone(),
        toTgt: tgt,
        t: 0,
      };
    }
  }
  public setCameraSpherical(azDeg: number, elDeg: number, dist = 5.4, targetY = -0.15): void {
    const az = (azDeg * Math.PI) / 180;
    const el = (elDeg * Math.PI) / 180;
    this.camTween = null;
    this.controls.target.set(0, targetY, 0);
    this.camera.position.set(
      dist * Math.cos(el) * Math.sin(az),
      targetY + dist * Math.sin(el),
      dist * Math.cos(el) * Math.cos(az),
    );
    this.controls.update();
    this.updateLabelsProjection();
    this.renderer.render(this.scene, this.camera);
  }
  public renderOnce(): void {
    this.updateKinematics(0);
    this.controls.update();
    this.updateLabelsProjection();
    this.renderer.render(this.scene, this.camera);
  }
  public getState() {
    return {
      azimuthDeg: this.azimuthDeg,
      vectorDeg: this.vectorDeg,
      eccMm: this.eccMm,
      explodeFrac: this.explodeFrac,
      xrayBlades: this.xrayBlades,
      showPath: this.showPath,
      showLabels: this.showLabels,
      playing: this.playing,
      d5: this.lastState,
      pickableCount: this.pickables.length,
    };
  }
  public resize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }
}
