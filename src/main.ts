import './styles.css';
import { CyclopropTwin, type CameraPreset, type HoverInfo } from './twin/CyclopropTwin';
import type { D5State } from './kinematics/d5Model';

const canvas = document.getElementById('twin-canvas') as HTMLCanvasElement;
const labelsLayer = document.getElementById('labels-layer');
const loadingScrim = document.getElementById('loading-scrim');
const tooltipEl = document.getElementById('part-tooltip')!;
const ttTitle = document.getElementById('tt-title')!;
const ttQty = document.getElementById('tt-qty')!;
const ttSub = document.getElementById('tt-sub')!;
const ttDesc = document.getElementById('tt-desc')!;

const rngAzimuth = document.getElementById('rng-azimuth') as HTMLInputElement;
const rngVector = document.getElementById('rng-vector') as HTMLInputElement;
const rngEcc = document.getElementById('rng-ecc') as HTMLInputElement;
const rngExplode = document.getElementById('rng-explode') as HTMLInputElement;
const rngSpeed = document.getElementById('rng-speed') as HTMLInputElement;

const valAzimuth = document.getElementById('val-azimuth')!;
const valVector = document.getElementById('val-vector')!;
const valEcc = document.getElementById('val-ecc')!;
const valExplode = document.getElementById('val-explode')!;
const valSpeed = document.getElementById('val-speed')!;
const liveMeta = document.getElementById('hud-live-meta')!;

const btnPlay = document.getElementById('btn-play')!;
const btnLabels = document.getElementById('btn-labels')!;
const btnXray = document.getElementById('btn-xray')!;
const btnPath = document.getElementById('btn-path')!;
const btnSpecs = document.getElementById('btn-specs')!;
const telemetryCard = document.getElementById('telemetry-card')!;
const btnReset = document.getElementById('btn-reset')!;
const camBtns = {
  iso: document.getElementById('btn-cam-iso')!,
  end: document.getElementById('btn-cam-end')!,
  side: document.getElementById('btn-cam-side')!,
};

const tPsi = document.getElementById('t-psi')!;
const tServo = document.getElementById('t-servo')!;
const tMu = document.getElementById('t-mu')!;
const tThetas = document.getElementById('t-thetas')!;

const SPEED_LABELS = ['Off (Pause)', 'Slow (1.0x)', 'Nominal demo', 'Reserve demo'];

function handleHover(info: HoverInfo | null, clientX: number, clientY: number): void {
  if (!info) {
    tooltipEl.classList.add('hidden');
    return;
  }
  const bPrefix = info.bladeIndex ? `Blade ${info.bladeIndex} · ` : '';
  ttTitle.textContent = `${bPrefix}${info.meta.title}`;
  ttQty.textContent = info.meta.qty;
  ttSub.textContent = `${info.meta.material} · ${info.meta.mass}`;
  ttDesc.textContent = info.meta.description;
  tooltipEl.classList.remove('hidden');

  const pad = 16;
  const maxX = window.innerWidth - 328;
  const maxY = window.innerHeight - 130;
  tooltipEl.style.left = `${Math.min(maxX, clientX + pad)}px`;
  tooltipEl.style.top = `${Math.min(maxY, Math.max(14, clientY - 24))}px`;
}

function handleTelemetry(st: D5State, azDeg: number, vecDeg: number, eccMm: number, explodeFrac: number): void {
  const expPct = Math.round(explodeFrac * 100);
  valAzimuth.textContent = `${azDeg.toFixed(1)}°`;
  valVector.textContent = `${vecDeg >= 0 ? '+' : ''}${vecDeg}°`;
  valEcc.textContent = `${eccMm.toFixed(2)} mm`;
  valExplode.textContent = `${expPct}%`;
  if (document.activeElement !== rngAzimuth) {
    rngAzimuth.value = azDeg.toFixed(1);
  }
  if (document.activeElement !== rngVector) {
    rngVector.value = String(vecDeg);
  }
  if (document.activeElement !== rngEcc) {
    rngEcc.value = eccMm.toFixed(2);
  }
  if (document.activeElement !== rngExplode) {
    rngExplode.value = String(expPct);
  }
  const amp = Math.max(...st.thetaDeg.map(Math.abs));
  liveMeta.textContent = `φ ${azDeg.toFixed(1)}° · e ${eccMm.toFixed(2)} mm · θ ±${amp.toFixed(1)}° · δ ${vecDeg >= 0 ? '+' : ''}${vecDeg}°`;

  const axDeg = (st.ax * 180) / Math.PI;
  const ayDeg = (st.ay * 180) / Math.PI;
  const psiDeg = (((st.psi * 180) / Math.PI % 360) + 360) % 360;
  tPsi.textContent = `${psiDeg.toFixed(2)}°`;
  tServo.textContent = `${axDeg.toFixed(1)}° / ${ayDeg.toFixed(1)}°`;
  tMu.textContent = `${Math.min(...st.muDeg).toFixed(1)}°`;
  tThetas.textContent = st.thetaDeg.map((t) => `${t >= 0 ? '+' : ''}${t.toFixed(1)}`).join(' / ');
}

const twin = new CyclopropTwin(canvas, labelsLayer, {
  onHoverChange: handleHover,
  onTelemetry: handleTelemetry,
});

// Presentation mode support (?present=1 hides interactive dock & reveals chapter captions)
const params = new URLSearchParams(window.location.search);
const isPresent = params.get('present') === '1';
if (isPresent) {
  document.getElementById('control-dock')?.classList.add('hidden');
  document.getElementById('hud-top-right')?.classList.add('hidden');
  twin.setPlaying(false);
}

// Wire controls
let playing = !isPresent;
let showLabels = false;
let xrayBlades = false;
let showPath = true;

rngAzimuth.addEventListener('input', () => {
  playing = false;
  twin.setPlaying(false);
  btnPlay.textContent = 'Play';
  btnPlay.classList.remove('active');
  twin.setAzimuthDeg(parseFloat(rngAzimuth.value));
});

rngVector.addEventListener('input', () => {
  const v = parseFloat(rngVector.value);
  valVector.textContent = `${v >= 0 ? '+' : ''}${v}°`;
  twin.setVectorDeg(v);
});

rngEcc.addEventListener('input', () => {
  const e = parseFloat(rngEcc.value);
  valEcc.textContent = `${e.toFixed(2)} mm`;
  twin.setEccMm(e);
});

rngExplode.addEventListener('input', () => {
  const pct = parseFloat(rngExplode.value);
  valExplode.textContent = `${pct}%`;
  twin.setExplode(pct / 100);
});

rngSpeed.addEventListener('input', () => {
  const sp = parseInt(rngSpeed.value, 10);
  valSpeed.textContent = SPEED_LABELS[sp] || 'Slow';
  twin.setSpinSpeedMode(sp);
  if (sp === 0) {
    playing = false;
    twin.setPlaying(false);
    btnPlay.textContent = 'Play';
    btnPlay.classList.remove('active');
  } else if (!playing) {
    playing = true;
    twin.setPlaying(true);
    btnPlay.textContent = 'Pause';
    btnPlay.classList.add('active');
  }
});

btnPlay.addEventListener('click', () => {
  playing = !playing;
  twin.setPlaying(playing);
  btnPlay.textContent = playing ? 'Pause' : 'Play';
  btnPlay.classList.toggle('active', playing);
});

btnLabels.addEventListener('click', () => {
  showLabels = !showLabels;
  twin.setLabelsVisible(showLabels);
  btnLabels.classList.toggle('active', showLabels);
});

btnXray.addEventListener('click', () => {
  xrayBlades = !xrayBlades;
  twin.setXrayBlades(xrayBlades);
  btnXray.classList.toggle('active', xrayBlades);
});

btnPath.addEventListener('click', () => {
  showPath = !showPath;
  twin.setPathVisible(showPath);
  btnPath.classList.toggle('active', showPath);
});

btnSpecs.addEventListener('click', () => {
  const open = telemetryCard.classList.toggle('hidden');
  btnSpecs.classList.toggle('active', !open);
});

function setActiveCam(preset: CameraPreset): void {
  twin.applyPresetCamera(preset);
  for (const [k, b] of Object.entries(camBtns)) {
    b.classList.toggle('active', k === preset);
  }
}

camBtns.iso.addEventListener('click', () => setActiveCam('iso'));
camBtns.end.addEventListener('click', () => setActiveCam('end'));
camBtns.side.addEventListener('click', () => setActiveCam('side'));

btnReset.addEventListener('click', () => {
  rngVector.value = '90';
  valVector.textContent = '+90°';
  rngEcc.value = '4.0';
  valEcc.textContent = '4.00 mm';
  rngExplode.value = '0';
  valExplode.textContent = '0%';
  rngSpeed.value = '1';
  valSpeed.textContent = SPEED_LABELS[1];
  playing = true;
  twin.setPlaying(true);
  btnPlay.textContent = 'Pause';
  btnPlay.classList.add('active');
  showLabels = false;
  btnLabels.classList.remove('active');
  xrayBlades = false;
  btnXray.classList.remove('active');
  showPath = true;
  btnPath.classList.add('active');

  twin.setSpinSpeedMode(1);
  twin.setVectorDeg(90);
  twin.setEccMm(4.0);
  twin.setExplode(0);
  twin.setXrayBlades(false);
  twin.setPathVisible(true);
  twin.setLabelsVisible(false);
  setActiveCam('iso');
});

// Keyboard shortcuts
window.addEventListener('keydown', (e) => {
  if (e.code === 'Space') {
    e.preventDefault();
    btnPlay.click();
  } else if (e.key === 'x' || e.key === 'X') {
    btnXray.click();
  } else if (e.key === 'l' || e.key === 'L') {
    btnLabels.click();
  } else if (e.key === '1') {
    setActiveCam('iso');
  } else if (e.key === '2') {
    setActiveCam('end');
  } else if (e.key === '3') {
    setActiveCam('side');
  }
});

// Expose deterministic director hook for Playwright verification & MP4 video rendering
(window as unknown as Record<string, unknown>).__CYCLOPROP_TWIN__ = {
  twin,
  setChapterOverlay(tag: string, title: string, sub: string, visible: boolean) {
    const el = document.getElementById('chapter-overlay')!;
    document.getElementById('chapter-tag')!.textContent = tag;
    document.getElementById('chapter-title')!.textContent = title;
    document.getElementById('chapter-sub')!.textContent = sub;
    el.classList.toggle('hidden', !visible);
  },
};

twin.load().then(() => {
  loadingScrim?.classList.add('hidden');
  twin.start();
  (window as unknown as Record<string, unknown>).__CYCLOPROP_READY__ = true;
});
