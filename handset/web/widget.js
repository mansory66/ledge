// The phone widget: an iPhone 13 Pro in Silver, rendered with three.js, with the live iPhone screen
// as the texture of its display. The Python host owns the window (where it is, out or tucked) and
// the stream; this page draws the phone, turns it under the mouse, sends touches to the iPhone, and
// reports where the phone is (so clicks around it fall through, or the window can be cut to it).
//
// Model: "iphone 13 pro" by sumitsharma180804 (sketchfab.com/sumitsharma180804), CC BY 4.0,
// recoloured to Silver. Lit by the desktop wallpaper; without one, by "Studio Small 09" from
// Poly Haven, CC0.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { RGBELoader } from "three/addons/loaders/RGBELoader.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { GTAOPass } from "three/addons/postprocessing/GTAOPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { MirrorAudio, MirrorStream, iphone, sendTouch } from "/stream.js";

// "Apple iPhone 13 Pro Max" by DatSketch (CC BY 4.0), the user's pick, in its own colours.
// The earlier sumitsharma model is kept in vendor/models; RECOLOR below is for it only.
const MODEL_URL = "/vendor/models/promax/apple_iphone_13_pro_max.glb";
const RECOLOR_MODEL = MODEL_URL.includes("sumitsharma");
// The Pro Max file gives its frosted back glass some metalness, which reads as plastic sheen.
const MODEL_FIX = RECOLOR_MODEL ? {} : { Body: { metalness: 0, roughness: 0.45 } };
const HDRI_URL = "/vendor/env/studio_small_09_2k.hdr";

// The devices: model file and real body in mm (also the fallback model's measurements).
// "Apple iPad Pro" by DatSketch is CC BY-NC: it stays on this PC (git-ignored), not redistributed.
const DEVICES = {
  // its notch is drawn over the picture too (as on the phone): from the model's own black notch,
  // 24.2 x 6.0 mm under the top of the 69 x 142.8 mm panel, bottom corners 2.9 mm. Only the model's
  // notch, coplanar with the picture, lost to it when the phone was seen at a slant.
  iphone: { url: MODEL_URL, island: { w: 24.2 / 69, h: 8.9 / 142.8, top: -2.9 / 142.8, r: 2.9, lens: false }, mm: { W: 71.5, H: 146.7, D: 7.65, R: 11.3, BAND: 1.0, BEZEL: 2.43, BEVEL: 0.65 } },
  // The file is the 12.9" iPad Pro (2020). Each axis is scaled to the real 11" body (178.5 x 247.6 x
  // 5.9 mm) and the picture fills exactly the 11" panel's lit area (160.6 x 229.9 mm, the same shape
  // as the 2388 x 1668 stream), with iPadOS's own 18 pt display corners (3.5 mm).
  ipad: {
    url: "/vendor/models/ipadpro/apple_ipad_pro.glb",
    real: { W: 178.5, H: 247.6, D: 5.9 },
    display: { w: 160.6, h: 229.9, r: 3.5 },
    frontGlass: true,
    autoHull: true, // the window cut follows the model itself (its corners, camera, buttons)
    body: { color: 0x8a8c91, metalness: 0.5, roughness: 0.55 }, // bead-blasted, anodised Space Gray aluminium
    mm: { W: 178.5, H: 247.6, D: 5.9, R: 18.0, BAND: 1.0, BEZEL: 8.9, BEVEL: 0.6 },
  },
};
// Other looks for an iPhone stream (any iPhone's picture has the same 19.5:9 shape).
// "Apple iPhone 17 6.3''" by zhe_kan is CC BY-NC-SA: like the iPad, git-ignored and credited.
DEVICES.iphone17 = {
  url: "/vendor/models/iphone17/apple_iphone_17.glb",
  label: "iPhone 17",
  screenMaterial: "Screen",
  bodyMaterial: "Frame_Green",
  real: { W: 71.5, H: 149.6, D: 7.95 },
  autoHull: true,
  hide: ["Glass_screen"], // a thick slab of grey glass over the screen: it turned the picture milky at a slant
  // The lit panel inside the glass (the rest is the black border), with iPhone 17's corners and its
  // Dynamic Island (126 x 37 pt, 11 pt from the top of a 402 x 874 pt screen), drawn over the picture.
  displayFrac: { w: 0.972, aspect: 2622 / 1206, r: 0.137 }, // ~1.1 mm of black border, like the real one
  hideOnGlass: true, // its own front camera sits off the island: the drawn island carries the lens
  island: { w: 126 / 402, h: 37 / 874, top: 11 / 874 },
  onTop: ["Setka", "Screen.001"], // the earpiece slit and its grille lie in the screen's plane
  // White: a pale silver aluminium band, frosted white glass, a silver logo. The back faces away
  // from the key light, so the white glass gets an even glow of its own (and skips the AgX curve,
  // which would grey it) to read as white from any side.
  recolor: {
    Frame_Green: { color: 0xdfe1e4, metalness: 0.6, roughness: 0.36, emissive: 0x3a3b3e },
    "Frame_Green.001": { color: 0xdfe1e4, metalness: 0.6, roughness: 0.36, emissive: 0x3a3b3e },
    "Frame_Green.002": { color: 0xdfe0e2, metalness: 0.75, roughness: 0.28 },
    Glass_back: { color: 0xffffff, metalness: 0, roughness: 0.45, emissive: 0xb0b0ac, env: 1.4, plain: true },
    Logo: { color: 0xe0e0de, metalness: 0.5, roughness: 0.2, emissive: 0x707070, env: 1.4, plain: true },
  },
  mm: { W: 71.5, H: 149.6, D: 7.95, R: 11.7, BAND: 1.0, BEZEL: 2.1, BEVEL: 0.7 },
};
DEVICES.iphone.label = "iPhone 13 Pro";

let device = "iphone"; // the kind: "iphone" | "ipad" (touch, layout); set from the host's geometry
let look = "iphone"; // which model draws it (DEVICES key)
let PROFILE = DEVICES.iphone;
let MM = DEVICES.iphone.mm;
const IDLE_MS = 90_000; // untouched this long -> tuck into the screen edge
const TURN_DEG_PER_PX = 0.45;
const SHELL = window.paneShell || null; // the Electron shell: a truly transparent window

const canvas = document.getElementById("gl");
const menu = document.getElementById("menu");
const shield = document.getElementById("shield");
const body = document.body;
document.documentElement.classList.toggle("shell", !!SHELL);

let st = null; // state from the host
let geo = null; // geometry from the host
let dirty = true; // something changed: render a frame

function post(path, payload = {}) {
  return fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  }).catch(() => null);
}

// --- renderer, light ---------------------------------------------------------------------------
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: !!SHELL, powerPreference: "high-performance" });
renderer.outputColorSpace = THREE.SRGBColorSpace;
// Tone mapping (AgX, photographic) is done inside the phone's own materials, not over the whole
// frame, so the live screen keeps its exact colours; the frame only gets AO and sRGB output.
renderer.toneMapping = THREE.NoToneMapping;
const exposure = { value: 1 };
const AGX_GLSL = `
uniform float paneExposure;
vec3 paneAgX( vec3 color ) {
  const mat3 toRec2020 = mat3( vec3( 0.6274, 0.0691, 0.0164 ), vec3( 0.3293, 0.9195, 0.0880 ), vec3( 0.0433, 0.0113, 0.8956 ) );
  const mat3 fromRec2020 = mat3( vec3( 1.6605, - 0.1246, - 0.0182 ), vec3( - 0.5876, 1.1329, - 0.1006 ), vec3( - 0.0728, - 0.0083, 1.1187 ) );
  const mat3 inset = mat3( vec3( 0.856627153315983, 0.137318972929847, 0.11189821299995 ), vec3( 0.0951212405381588, 0.761241990602591, 0.0767994186031903 ), vec3( 0.0482516061458583, 0.101439036467562, 0.811302368396859 ) );
  const mat3 outset = mat3( vec3( 1.1271005818144368, - 0.1413297634984383, - 0.14132976349843826 ), vec3( - 0.11060664309660323, 1.157823702216272, - 0.11060664309660294 ), vec3( - 0.016493938717834573, - 0.016493938717834257, 1.2519364065950405 ) );
  color = toRec2020 * color * paneExposure;
  color = inset * color;
  color = max( color, 1e-10 );
  color = clamp( ( log2( color ) + 12.47393 ) / 16.499999, 0.0, 1.0 );
  vec3 x2 = color * color; vec3 x4 = x2 * x2;
  color = 15.5 * x4 * x2 - 40.14 * x4 * color + 31.96 * x4 - 6.868 * x2 * color + 0.4298 * x2 + 0.1191 * color - 0.00232;
  color = outset * color;
  color = pow( max( vec3( 0.0 ), color ), vec3( 2.2 ) );
  return fromRec2020 * color;
}
`;
function photoTone(material) {
  if (material.userData.photoTone) return;
  material.userData.photoTone = true;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.paneExposure = exposure;
    shader.fragmentShader = AGX_GLSL + shader.fragmentShader.replace("#include <tonemapping_fragment>", "gl_FragColor.rgb = paneAgX( gl_FragColor.rgb );");
  };
  material.customProgramCacheKey = () => "pane-agx";
  material.needsUpdate = true;
}

// Ambient occlusion: the soft darkening in the gaps (around the keys, the camera block, the seams)
// that a plain render lacks.
const frameTarget = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
const composer = new EffectComposer(renderer, frameTarget);
let gtao = null;
let renderPass = null;
// thickness 1: a thicker guess of what lies behind an edge drew a halo line inside the back,
// a few mm in from the silhouette; the gaps around the camera and keys still darken
const AO = { on: true, intensity: 1.2, radius: 25, thickness: 1, distanceExponent: 1.5, scale: 1 };
function tuneAO() {
  if (!gtao) return;
  gtao.blendIntensity = AO.intensity;
  gtao.updateGtaoMaterial({ radius: AO.radius, thickness: AO.thickness, distanceExponent: AO.distanceExponent, scale: AO.scale, samples: 16 });
  gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 16 });
  dirty = true;
}
renderer.toneMappingExposure = 1.0;
if (SHELL) renderer.setClearColor(0x000000, 0);
else renderer.setClearColor(0x9fa1a5); // Chrome window: only ever seen as a hair at the cut edge

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(20, 1, 10, 40000);
const pmrem = new THREE.PMREMGenerator(renderer);
let envTarget = pmrem.fromScene(simpleStudio(), 0.035); // until the real light is in
scene.environment = envTarget.texture;

function setEnvironment(target) {
  const old = envTarget;
  envTarget = target;
  scene.environment = target.texture;
  if (old) old.dispose();
  dirty = true;
}

function lamp(s, w, h, pos, power, color = 0xffffff) {
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power), side: THREE.DoubleSide }),
  );
  m.position.set(...pos);
  m.lookAt(0, 0, 0);
  s.add(m);
}

function simpleStudio() {
  const s = new THREE.Scene();
  s.add(new THREE.Mesh(new THREE.BoxGeometry(24, 24, 24), new THREE.MeshBasicMaterial({ color: 0xa4a7ad, side: THREE.BackSide })));
  lamp(s, 9, 6, [-7, 8, 6], 5);
  lamp(s, 1.6, 12, [10, 1, 2], 2);
  return s;
}

// Light: a neutral photo studio (the HDRI), like a product shot, so steel reads as silver and the
// back glass as white. The wallpaper only adds a hint: a faint sky-coloured light from above and
// a ground-coloured one from below, so the phone picks up the desktop's mood without being
// painted by it. LIGHT holds the knobs (tuned against the Mojave wallpaper).
// rim: the wallpaper's glow, lighting the phone's edges from behind (rimDir: [x, y, z] of the lamp)
const LIGHT = { hdrBoost: 1.35, rotate: Math.PI, tint: 0.45, hemi: 0.3, rim: 4, rimDir: [-6, 1.5, -9], exposure: 1, mode: "product", studio: 1 };
let hdrTexture = null;
let tintColors = null; // { sky, ground } from the wallpaper
const hemi = new THREE.HemisphereLight(0xffffff, 0xffffff, 0);
scene.add(hemi);

// Product-shot studio, the way phones are lit for their adverts: a dark room with big soft boxes
// and thin strip lights, so polished steel shows clean bright bands on dark and frosted glass soft
// gradients.
function productStudio() {
  const s = new THREE.Scene();
  s.add(new THREE.Mesh(new THREE.SphereGeometry(20, 32, 16), new THREE.MeshBasicMaterial({ color: 0x0c0d10, side: THREE.BackSide })));
  const k = LIGHT.studio;
  lamp(s, 12, 12, [0, 10, 1], 1.4 * k); // overhead box
  lamp(s, 7, 9, [-8, 3, 7], 2.2 * k); // key, front left
  lamp(s, 1.3, 14, [8.5, 0, 3], 4 * k); // right strip: the long highlight down the band
  lamp(s, 1.3, 14, [-8.5, 0, -3], 3 * k); // left strip
  for (const y of [-2.5, 0, 2.5]) lamp(s, 9, 0.45, [0, y, -9], 2.2 * k); // behind: bands on the back glass
  lamp(s, 12, 3, [0, -7, 6], 0.45 * k); // low fill
  return s;
}

async function rebuildLight() {
  exposure.value = LIGHT.exposure;
  if (LIGHT.mode === "product") {
    hemi.intensity = 0;
    setEnvironment(pmrem.fromScene(productStudio(), 0.015));
    return;
  }
  if (!hdrTexture) hdrTexture = await new RGBELoader().loadAsync(HDRI_URL);
  const env = new THREE.Scene();
  const room = new THREE.Mesh(new THREE.SphereGeometry(20, 64, 32), new THREE.MeshBasicMaterial({ map: hdrTexture, side: THREE.BackSide }));
  room.material.color.setScalar(LIGHT.hdrBoost);
  room.rotation.y = LIGHT.rotate;
  env.add(room);
  if (tintColors && LIGHT.tint > 0) {
    // added on top of the studio, not instead of it
    const card = (color, y) => {
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(40, 40),
        new THREE.MeshBasicMaterial({ color: color.clone().multiplyScalar(LIGHT.tint), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide }),
      );
      m.position.set(0, y, 0);
      m.lookAt(0, 0, 0);
      env.add(m);
    };
    card(tintColors.sky, 12);
    card(tintColors.ground, -12);
    if (LIGHT.rim > 0) lamp(env, 10, 4, LIGHT.rimDir, LIGHT.rim, tintColors.glow);
    hemi.color.copy(tintColors.sky);
    hemi.groundColor.copy(tintColors.ground);
    hemi.intensity = LIGHT.hemi;
  } else {
    hemi.intensity = 0;
  }
  exposure.value = LIGHT.exposure;
  setEnvironment(pmrem.fromScene(env, 0.02));
}

// The wallpaper's sky (top third) and ground (bottom third) colours, normalised to full brightness.
async function wallpaperTint(version) {
  const img = new Image();
  img.src = `/api/widget/wallpaper?v=${encodeURIComponent(version)}`;
  await img.decode();
  const W = 96;
  const H = 54;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, W, H);
  const px = ctx.getImageData(0, 0, W, H).data;
  const lin = (v) => Math.pow(v / 255, 2.2);
  const avg = (y0, y1) => {
    const s = [0, 0, 0];
    for (let y = Math.floor(y0 * H); y < Math.floor(y1 * H); y++) {
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4;
        s[0] += lin(px[i]);
        s[1] += lin(px[i + 1]);
        s[2] += lin(px[i + 2]);
      }
    }
    const peak = Math.max(...s) || 1;
    return new THREE.Color(s[0] / peak, s[1] / peak, s[2] / peak);
  };
  let lum = 0;
  for (let i = 0; i < px.length; i += 4) lum += 0.2126 * lin(px[i]) + 0.7152 * lin(px[i + 1]) + 0.0722 * lin(px[i + 2]);
  // the glow: colour of the brightest 3% of the picture
  const lums = [];
  for (let i = 0; i < px.length; i += 4) lums.push([0.2126 * lin(px[i]) + 0.7152 * lin(px[i + 1]) + 0.0722 * lin(px[i + 2]), i]);
  lums.sort((a, b) => b[0] - a[0]);
  const g = [0, 0, 0];
  const top = lums.slice(0, Math.max(1, Math.floor(lums.length * 0.03)));
  for (const [, i] of top) {
    g[0] += lin(px[i]);
    g[1] += lin(px[i + 1]);
    g[2] += lin(px[i + 2]);
  }
  const gp = Math.max(...g) || 1;
  return { sky: avg(0, 0.33), ground: avg(0.67, 1), glow: new THREE.Color(g[0] / gp, g[1] / gp, g[2] / gp), lum: lum / (W * H) };
}

let wallpaperVersion;
function updateLight(version) {
  if (version === wallpaperVersion) return;
  wallpaperVersion = version;
  const tinted = version ? wallpaperTint(version).catch(() => null) : Promise.resolve(null);
  tinted.then((colors) => {
    tintColors = colors;
    // the studio only as bright as the desktop: a dusky wallpaper gets a dusky phone, lit
    // mostly by its sky and by the glow behind it (Mojave: about 0.45), a bright one a bright phone
    LIGHT.hdrBoost = colors ? Math.min(1.35, Math.max(0.3, 0.25 + 3 * colors.lum)) : 1.35;
    return rebuildLight();
  });
}

// --- materials ---------------------------------------------------------------------------------
const MAT = {
  silver: new THREE.MeshPhysicalMaterial({ color: 0xe4e5e7, metalness: 1, roughness: 0.15 }),
  silverSatin: new THREE.MeshPhysicalMaterial({ color: 0xd6d7d9, metalness: 1, roughness: 0.26 }),
  mirror: new THREE.MeshPhysicalMaterial({ color: 0xd9dadc, metalness: 1, roughness: 0.2 }), // polished steel logo
  backGlass: new THREE.MeshPhysicalMaterial({ color: 0xf4f3f0, metalness: 0, roughness: 0.58 }), // frosted, no gloss
  bumpGlass: new THREE.MeshPhysicalMaterial({ color: 0xf1f0ed, metalness: 0, roughness: 0.32, clearcoat: 0.25, clearcoatRoughness: 0.3 }),
  antenna: new THREE.MeshStandardMaterial({ color: 0xc4c5c8, metalness: 0.05, roughness: 0.5 }),
  clearGlass: new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 0, roughness: 0.02, transparent: true, opacity: 0.12, depthWrite: false }),
  // the front camera: a dark dot in the black notch (the file's lens art is a bright chrome ring)
  frontLens: new THREE.MeshPhysicalMaterial({ color: 0x050608, metalness: 0, roughness: 0.4, clearcoat: 0.15, clearcoatRoughness: 0.3 }),
  lensTint: new THREE.MeshPhysicalMaterial({ color: 0x14163a, metalness: 0.2, roughness: 0.08, iridescence: 1, iridescenceIOR: 1.35, iridescenceThicknessRange: [250, 650] }),
};
// The model's own materials are double-sided and some of its faces point inwards, so the
// replacements must be too, or the back panel and the camera plateau vanish when seen from behind.
for (const m of Object.values(MAT)) m.side = THREE.DoubleSide;

// what each material of the downloaded model becomes (its own names)
const RECOLOR = {
  "Material.003": MAT.mirror, // Apple logo
  Material: MAT.backGlass, // back panel
  "Material.009": MAT.silver, // band, screws, port
  "Material.004": MAT.silverSatin, // camera barrels
  "Material.007": MAT.bumpGlass, // camera plateau top
  material_0: MAT.bumpGlass, // camera plateau
  "Material.010": MAT.antenna, // antenna bands
  "Material.012": MAT.silver, // keys
  "Material.001": MAT.clearGlass, // front glass, lens covers
  "Material.005": MAT.lensTint, // lens elements
};

// The display. The decoded frame goes straight into a texture, and a small GPU pass draws the
// display from it at one texel per screen pixel: each pixel is the average of the frame's area
// under it (sharp text, no shimmer), with the display's rounded corners, the quarter turn of a
// device on its side, the paused dimming and the status text. (Chrome's own high-quality canvas
// downscale of a 5-megapixel iPad frame took most of the GPU and halved the frame rate.)
const screenCanvas = document.createElement("canvas"); // status text only, drawn when it changes
const sctx = screenCanvas.getContext("2d");
const screenTex = new THREE.CanvasTexture(screenCanvas);
screenTex.colorSpace = THREE.SRGBColorSpace;
screenTex.generateMipmaps = false;
screenTex.minFilter = THREE.LinearFilter;

const frameTex = new THREE.Texture(); // the newest frame, bytes as sent
frameTex.colorSpace = THREE.NoColorSpace;
frameTex.flipY = false;
frameTex.generateMipmaps = false;
frameTex.minFilter = THREE.LinearFilter;
frameTex.magFilter = THREE.LinearFilter;
const picture = document.createElement("canvas"); // only if a frame can't be uploaded directly
const pctx = picture.getContext("2d");
let frameSize = [0, 0];
let frameViaCanvas = false;

const screenRT = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
screenRT.texture.colorSpace = THREE.SRGBColorSpace;
screenRT.texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
let screenDirty = true;

const displayPass = new THREE.ShaderMaterial({
  uniforms: {
    uFrame: { value: frameTex },
    uText: { value: screenTex },
    uFrameSize: { value: new THREE.Vector2(1, 1) }, // texels
    uSize: { value: new THREE.Vector2(1, 1) }, // the screen mesh, mm
    uDisp: { value: new THREE.Vector4(0, 0, 1, 1) }, // the lit area from the mesh's top-left, mm
    uRadius: { value: 0 }, // its corners, mm
    uPxPerMm: { value: 1 },
    uSrc: { value: new THREE.Vector2(1, 1) }, // the picture's share of the frame, from its top-left
    uTaps: { value: 1 }, // samples per pixel side: enough to cover the frame's area under it
    uTurn: { value: 0 },
    uHasPic: { value: 0 },
    uDim: { value: 0 },
    uIsland: { value: new THREE.Vector4(0, 0, 0, 0) }, // centre x, y and size w, h, as fractions of the display
    uIslandOn: { value: 0 },
    uIslandShape: { value: new THREE.Vector2(0, 1) }, // corner radius in mm (0: a pill), its own lens drawn
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = vec4(position.xy, 0.0, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D uFrame;
    uniform sampler2D uText;
    uniform vec2 uFrameSize;
    uniform vec2 uSize;
    uniform vec4 uDisp;
    uniform float uRadius;
    uniform float uPxPerMm;
    uniform vec2 uSrc;
    uniform float uTaps;
    uniform float uTurn;
    uniform float uHasPic;
    uniform float uDim;
    uniform vec4 uIsland;
    uniform float uIslandOn;
    uniform vec2 uIslandShape;
    varying vec2 vUv;

    vec3 toLinear(vec3 c) {
      return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
    }
    float roundBox(vec2 p, vec2 b, float r) {
      vec2 q = abs(p) - b + r;
      return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
    }
    // a point on the display (0..1, from its top-left) -> the frame's texture coordinates
    vec2 frameUv(vec2 n) {
      vec2 f = uTurn > 0.5 ? vec2(n.y, 1.0 - n.x) : n;
      vec2 edge = 0.5 / uFrameSize; // not into the padding past the picture
      return clamp(f * uSrc, edge, uSrc - edge);
    }
    void main() {
      vec2 mm = vec2(vUv.x * uSize.x, (1.0 - vUv.y) * uSize.y);
      vec2 q = mm - uDisp.xy;
      vec3 c = vec3(0.0);
      if (uHasPic > 0.5) {
        // the average of the frame under this pixel, from a grid of filtered taps across it
        vec3 sum = vec3(0.0);
        for (int i = 0; i < 8; i++) {
          if (float(i) >= uTaps) break;
          for (int j = 0; j < 8; j++) {
            if (float(j) >= uTaps) break;
            vec2 o = (vec2(float(i), float(j)) + 0.5) / uTaps - 0.5; // within the pixel
            sum += texture2D(uFrame, frameUv((q + o / uPxPerMm) / uDisp.zw)).rgb;
          }
        }
        c = toLinear(sum / (uTaps * uTaps));
        if (uDim > 0.5) c = mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, 0.85) * 0.16;
        float d = roundBox(q - uDisp.zw * 0.5, uDisp.zw * 0.5, uRadius);
        c *= clamp(0.5 - d * uPxPerMm, 0.0, 1.0); // the rounded corners, edge smoothed over a pixel
      }
      if (uIslandOn > 0.5) {
        // the Dynamic Island: a black pill fixed to the top of the panel, its camera lens at the right
        vec2 ic = uIsland.xy * uDisp.zw;
        vec2 ih = uIsland.zw * uDisp.zw * 0.5;
        float di = roundBox(q - ic, ih, uIslandShape.x > 0.0 ? uIslandShape.x : ih.y);
        c = mix(c, vec3(0.0), clamp(0.5 - di * uPxPerMm, 0.0, 1.0));
        float dl = length(q - (ic + vec2(ih.x - ih.y, 0.0))) - ih.y * 0.42;
        if (uIslandShape.y > 0.5) c = mix(c, vec3(0.007, 0.008, 0.016), clamp(0.5 - dl * uPxPerMm, 0.0, 1.0));
      }
      vec4 text = texture2D(uText, vUv);
      c = mix(c, text.rgb, text.a);
      gl_FragColor = vec4(c, 1.0); // linear: the sRGB target encodes it back to the bytes as sent
    }`,
  depthTest: false,
  depthWrite: false,
});
const passScene = new THREE.Scene();
const passCamera = new THREE.Camera();
{
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), displayPass);
  quad.frustumCulled = false;
  passScene.add(quad);
}

const screenMat = new THREE.MeshBasicMaterial({ map: screenRT.texture, side: THREE.DoubleSide });
// The cover glass over the display: it never hides the picture, it only adds what glass reflects
// (stronger at a slant, as glass does), so the picture sits under glass instead of on top.
const coverGlass = new THREE.MeshPhysicalMaterial({
  color: 0x000000,
  metalness: 0,
  roughness: 0.04,
  envMapIntensity: 0.5, // a sheen at a slant; stronger washes the picture out
  transparent: true,
  blending: THREE.AdditiveBlending,
  depthWrite: false,
});
screenMat.toneMapped = false;
screenMat.polygonOffset = true; // drawn a hair in front of a coplanar bezel: no flicker at the edges
screenMat.polygonOffsetFactor = -1;
screenMat.polygonOffsetUnits = -4; // the screen's colours stay exactly as the iPhone sends them

const phone = new THREE.Group();
scene.add(phone);
phone.visible = false; // until the host says the phone is out
// Where the picture lives, in the phone's mm space (x right, y up): the mesh, its rectangle,
// and the lit part inside it. bezel/notch are painted only on the fallback model.
let surface = null; // { mesh, x0, y0, w, h, disp: {x, y, w, h, r}, painted: bool }
let hullParts = { body: [], buttons: [], camera: [] }; // model-space points for the window cut
let modelHullPts = null; // the loaded model's own outline points, when its profile asks for them

// Points whose projections always enclose the model's silhouette: the model is cut into thin
// slabs along its depth, and each slab's outline (in x, y) is put at both of the slab's depths.
function modelHull(root, slabs = 8) {
  root.updateMatrixWorld(true);
  const pts = [];
  const v = new THREE.Vector3();
  root.traverse((o) => {
    if (!o.isMesh || !o.visible || !o.geometry?.attributes?.position) return;
    const pos = o.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
      pts.push([v.x, v.y, v.z]);
    }
  });
  let z0 = Infinity;
  let z1 = -Infinity;
  for (const q of pts) {
    z0 = Math.min(z0, q[2]);
    z1 = Math.max(z1, q[2]);
  }
  const step = (z1 - z0) / slabs || 1;
  const bins = Array.from({ length: slabs }, () => []);
  for (const q of pts) bins[Math.min(slabs - 1, Math.floor((q[2] - z0) / step))].push(q);
  const out = [];
  bins.forEach((bin, i) => {
    if (!bin.length) return;
    const lo = z0 + i * step;
    for (const [x, y] of hull(bin)) out.push([x, y, lo], [x, y, lo + step]);
  });
  return out;
}
let modelReady = false;

// --- the downloaded model ------------------------------------------------------------------------
async function loadModel() {
  const gltf = await new GLTFLoader().loadAsync(PROFILE.url);
  gltf.scene.updateMatrixWorld(true);
  const sizeOf = (o) => new THREE.Box3().setFromObject(o).getSize(new THREE.Vector3());
  let copy;
  if (device === "ipad") {
    const drop = [];
    gltf.scene.traverse((o) => {
      if (/pencil|^Line$/i.test(o.name || "")) drop.push(o);
    });
    for (const o of drop) o.parent && o.parent.remove(o);
    copy = gltf.scene;
  } else {
    const holder = gltf.scene.getObjectByName("GLTF_SceneRootNode") || gltf.scene;
    // the file holds the phone twice (front and back shots); keep the one lying flat facing us
    copy = holder.children.slice().sort((a, b) => sizeOf(a).z / sizeOf(a).y - sizeOf(b).z / sizeOf(b).y)[0];
  }
  const model = new THREE.Group();
  model.attach(copy);
  model.updateMatrixWorld(true);
  let bodyNode = findNode(copy, device === "ipad" ? /iPad[ _]Pro[ _]2020_Body/i : /phone.?body/i) || copy;
  if (PROFILE.bodyMaterial) {
    // the body: the biggest mesh in the band's material
    let most = 0;
    copy.traverse((o) => {
      const n = o.isMesh && o.material && o.material.name === PROFILE.bodyMaterial ? o.geometry.attributes.position.count : 0;
      if (n > most) {
        most = n;
        bodyNode = o;
      }
    });
  }
  // stand it up: the thinnest axis becomes z (towards the viewer), the long side y
  {
    const s = sizeOf(bodyNode);
    if (s.y < s.x && s.y < s.z) copy.rotateX(-Math.PI / 2);
    else if (s.x < s.y && s.x < s.z) copy.rotateY(Math.PI / 2);
    copy.updateMatrixWorld(true);
    const s2 = sizeOf(bodyNode);
    if (s2.x > s2.y) copy.rotateZ(Math.PI / 2);
    copy.updateMatrixWorld(true);
  }
  const box = new THREE.Box3().setFromObject(bodyNode);
  const center = box.getCenter(new THREE.Vector3());
  copy.position.sub(center);
  model.scale.setScalar(MM.H / box.getSize(new THREE.Vector3()).y);
  model.updateMatrixWorld(true);

  let screenMesh = null;
  copy.traverse((o) => {
    const name = o.isMesh && o.material && o.material.name;
    const isScreen = PROFILE.screenMaterial
      ? name === PROFILE.screenMaterial
      : name === "Material.011" || name === "Wallpaper" || name === "screen" || /^screen/i.test(o.parent?.name || "");
    if (name && !screenMesh && isScreen) screenMesh = o;
  });
  if (!screenMesh) throw new Error("no screen in the model");
  // models face any way: turn this one so its screen looks at the viewer (+z)
  const sc = new THREE.Box3().setFromObject(screenMesh).getCenter(new THREE.Vector3());
  if (Math.abs(sc.x) > Math.abs(sc.z)) model.rotation.y = sc.x > 0 ? -Math.PI / 2 : Math.PI / 2;
  else if (sc.z < 0) model.rotation.y = Math.PI;
  model.updateMatrixWorld(true);
  const real = PROFILE.real;
  if (real && model.rotation.y % Math.PI === 0) {
    const b0 = new THREE.Box3().setFromObject(bodyNode).getSize(new THREE.Vector3());
    model.scale.x *= real.W / b0.x;
    model.scale.z *= real.D / b0.z;
    model.updateMatrixWorld(true);
  }
  copy.traverse((o) => {
    if (!o.isMesh) return;
    const name = o.material && o.material.name;
    if (o === screenMesh) o.material = screenMat;
    else if (device === "ipad" && name === "Body") o.material = ipadBody(o.material);
    else if (PROFILE.hide && PROFILE.hide.includes(name)) o.visible = false;
    // the selfie camera in the notch: its glossy cover and chrome lens art lit up as a ring (and
    // with the cover gone, the hole around the lens showed light at a slant): one dark disc
    else if (look === "iphone" && /^Body_(Camera.?Glass|Lens)/.test(o.name)) o.material = MAT.frontLens;
    else if (PROFILE.recolor && PROFILE.recolor[name]) o.material = recolored(o.material, PROFILE.recolor[name]);
    else if (MODEL_FIX[name] && /^Body_Body/.test(o.name)) {
      o.material = o.material.clone(); // the camera plateau shares it and stays as it is
      Object.assign(o.material, MODEL_FIX[name]);
    }
    else if (RECOLOR_MODEL && RECOLOR[name]) o.material = RECOLOR[name];
    else if (name === "Screen_Glass") o.material = coverGlass; // real cover glass over the screen
    // parts lying in the screen's plane stay over it: the screen is pulled a hair forward, and
    // seen at a slant that pull grows and the picture covered the notch and earpiece
    const notchPart = look === "iphone" && /^Body_(Material|Mic|Camera.?Glass|Lens)_/.test(o.name);
    if (notchPart || (PROFILE.onTop && PROFILE.onTop.includes(name))) {
      o.material = o.material.clone();
      o.material.polygonOffset = true;
      o.material.polygonOffsetFactor = -2;
      o.material.polygonOffsetUnits = -8;
      o.renderOrder = 2;
    }
    const key = keyOf(o);
    if (key) o.userData.key = key;
  });

  // flat UVs over the screen's own rectangle (mm, model space)
  const sb = new THREE.Box3().setFromObject(screenMesh);
  const pos = screenMesh.geometry.attributes.position;
  const uv = new Float32Array(pos.count * 2);
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(screenMesh.matrixWorld);
    uv[2 * i] = (v.x - sb.min.x) / (sb.max.x - sb.min.x);
    uv[2 * i + 1] = (v.y - sb.min.y) / (sb.max.y - sb.min.y);
  }
  screenMesh.geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  const w = sb.max.x - sb.min.x;
  const h = sb.max.y - sb.min.y;
  surface = { mesh: screenMesh, x0: sb.min.x, y0: sb.min.y, w, h, disp: { x: 0, y: 0, w, h, r: 0 }, painted: false };
  modelHullPts = PROFILE.autoHull ? modelHull(model) : null;
  if (PROFILE.hideOnGlass) {
    // small parts lying on the front glass over the screen (a stray camera, sensors) go: the
    // display pass draws what belongs there
    copy.traverse((o) => {
      if (!o.isMesh || o === screenMesh || !o.visible || (PROFILE.onTop && PROFILE.onTop.includes(o.material?.name))) return;
      const b = new THREE.Box3().setFromObject(o);
      const c = b.getCenter(new THREE.Vector3());
      const sz = b.getSize(new THREE.Vector3());
      const onFront = b.max.z >= sb.max.z - 0.4 && b.min.z >= sb.min.z - 1.5;
      const inside = c.x > sb.min.x && c.x < sb.max.x && c.y > sb.min.y && c.y < sb.max.y - 1;
      if (onFront && inside && Math.max(sz.x, sz.y) < 12) o.visible = false;
    });
  }
  const frac = PROFILE.displayFrac;
  if (frac) {
    const dw = w * frac.w;
    const dh = Math.min(h * 0.985, dw * frac.aspect);
    surface.disp = { x: (w - dw) / 2, y: (h - dh) / 2, w: dw, h: dh, r: dw * frac.r };
  }
  const lit = PROFILE.display;
  if (lit && lit.w <= w && lit.h <= h) surface.disp = { x: (w - lit.w) / 2, y: (h - lit.h) / 2, w: lit.w, h: lit.h, r: lit.r };
  if (PROFILE.frontGlass) {
    let front = screenMesh;
    copy.traverse((o) => {
      if (front === screenMesh && o.isMesh && /bezel/i.test(`${o.name} ${o.parent?.name} ${o.material?.name}`)) front = o;
    });
    const fb = new THREE.Box3().setFromObject(front);
    const fw = fb.max.x - fb.min.x;
    const fh = fb.max.y - fb.min.y;
    const glass = new THREE.Mesh(new THREE.ShapeGeometry(roundedRect(fw - 0.2, fh - 0.2, cornerRadius(front, fb) - 0.1), 64), coverGlass);
    glass.position.set((fb.min.x + fb.max.x) / 2, (fb.min.y + fb.max.y) / 2, fb.max.z + 0.12);
    const wrap = new THREE.Group();
    wrap.add(model, glass);
    return wrap;
  }
  return model;
}

// The corner radius of a flat rounded-rect mesh: its vertex nearest the box's corner sits
// r * (sqrt 2 - 1) from it.
function cornerRadius(mesh, box) {
  const pos = mesh.geometry.attributes.position;
  const v = new THREE.Vector3();
  let best = Infinity;
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
    best = Math.min(best, Math.hypot(box.max.x - v.x, box.max.y - v.y));
  }
  return Math.max(0.5, best / (Math.SQRT2 - 1));
}

// A model's material in another finish: one shared clone per material name.
const recolorCache = {};
function recolored(src, finish) {
  if (!recolorCache[src.name]) {
    const m = src.clone();
    m.map = null; // the finish replaces the file's colour texture, if any
    m.color = new THREE.Color(finish.color);
    m.metalness = finish.metalness;
    m.roughness = finish.roughness;
    if (finish.emissive !== undefined && m.emissive) m.emissive = new THREE.Color(finish.emissive);
    if (finish.env !== undefined) m.envMapIntensity = finish.env;
    if (finish.plain) m.userData.plain = true; // no AgX: it would grey a white
    m.needsUpdate = true;
    recolorCache[src.name] = m;
  }
  return recolorCache[src.name];
}

let ipadBodyMat = null;
function ipadBody(src) {
  if (!ipadBodyMat) {
    ipadBodyMat = src.clone();
    const b = DEVICES.ipad.body;
    ipadBodyMat.color = new THREE.Color(b.color);
    ipadBodyMat.metalness = b.metalness;
    ipadBodyMat.roughness = b.roughness;
  }
  return ipadBodyMat;
}

function findNode(root, re) {
  let hit = null;
  root.traverse((o) => {
    if (!hit && re.test(o.name || "")) hit = o;
  });
  return hit;
}

// Which iPhone button a mesh of the model is.
function keyOf(o) {
  for (let p = o; p; p = p.parent) {
    const n = p.name || "";
    if (/power/i.test(n)) return "lock";
    if (/volume/i.test(n)) return "volume";
    if (/slider/i.test(n)) return "mute";
    if (/^button/i.test(n)) return "side"; // all side buttons in one part: told apart by where it's hit
  }
  return null;
}

// --- fallback: the phone modelled by hand, if the file can't be loaded ---------------------------
function roundedRect(w, h, r) {
  const s = new THREE.Shape();
  const x = -w / 2;
  const y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.absarc(x + w - r, y + r, r, -Math.PI / 2, 0, false);
  s.lineTo(x + w, y + h - r);
  s.absarc(x + w - r, y + h - r, r, 0, Math.PI / 2, false);
  s.lineTo(x + r, y + h);
  s.absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI, false);
  s.lineTo(x, y + r);
  s.absarc(x + r, y + r, r, Math.PI, 1.5 * Math.PI, false);
  return s;
}

function buildFallback() {
  const g = new THREE.Group();
  const D = MM.D;
  const b = MM.BEVEL;
  const bodyGeo = new THREE.ExtrudeGeometry(roundedRect(MM.W - 2 * b, MM.H - 2 * b, MM.R - b), {
    depth: D - 2 * b,
    bevelEnabled: true,
    bevelThickness: b,
    bevelSize: b,
    bevelSegments: 6,
    curveSegments: 48,
  });
  bodyGeo.translate(0, 0, -(D - 2 * b) / 2);
  g.add(new THREE.Mesh(bodyGeo, MAT.silver));
  const gw = MM.W - 2 * MM.BAND;
  const gh = MM.H - 2 * MM.BAND;
  const glassGeo = new THREE.ShapeGeometry(roundedRect(gw, gh, MM.R - MM.BAND), 48);
  const pos = glassGeo.attributes.position;
  const uv = glassGeo.attributes.uv;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getX(i) + gw / 2) / gw, (pos.getY(i) + gh / 2) / gh);
  const glass = new THREE.Mesh(glassGeo, screenMat);
  glass.position.z = D / 2 + 0.03;
  g.add(glass);
  const back = new THREE.Mesh(new THREE.ShapeGeometry(roundedRect(gw, gh, MM.R - MM.BAND), 48), MAT.backGlass);
  back.rotation.y = Math.PI;
  back.position.z = -D / 2 - 0.03;
  g.add(back);
  const bz = MM.BEZEL;
  surface = {
    mesh: glass,
    x0: -gw / 2,
    y0: -gh / 2,
    w: gw,
    h: gh,
    disp: { x: bz, y: bz, w: gw - 2 * bz, h: gh - 2 * bz, r: MM.R - MM.BAND - bz },
    painted: true,
  };
  return g;
}

// Bigger, invisible targets for the side buttons: the real keys are a few pixels thin, so each
// gets a box that reaches ~6 mm out past the band and a little beyond the key's ends.
const KEY_REACH = 6; // mm out from the band
function buttonTargets(g) {
  const group = new THREE.Group();
  const hidden = new THREE.MeshBasicMaterial({ visible: false });
  for (const [name, [side, top, bottom]] of Object.entries(g.buttons)) {
    let box;
    if (side === "top") {
      const len = (bottom - top) * MM.W + 3;
      box = new THREE.Mesh(new THREE.BoxGeometry(len, KEY_REACH + 2, MM.D + 2), hidden);
      box.position.set(-MM.W / 2 + ((top + bottom) / 2) * MM.W, MM.H / 2 + KEY_REACH / 2 - 1, 0);
      box.userData.key = name;
      group.add(box);
      continue;
    }
    const len = (bottom - top) * MM.H + 3;
    const dir = side === "left" ? -1 : 1;
    box = new THREE.Mesh(new THREE.BoxGeometry(KEY_REACH + 2, len, MM.D + 2), hidden);
    box.position.set(dir * (MM.W / 2 + KEY_REACH / 2 - 1), MM.H / 2 - ((top + bottom) / 2) * MM.H, 0);
    box.userData.key = name;
    group.add(box);
  }
  return group;
}

function outlinePoints(w, h, r, perCorner = 10) {
  const pts = [];
  const corner = (cx, cy, a0) => {
    for (let i = 0; i <= perCorner; i++) {
      const a = a0 + (Math.PI / 2) * (i / perCorner);
      pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
    }
  };
  corner(w / 2 - r, h / 2 - r, 0);
  corner(-w / 2 + r, h / 2 - r, Math.PI / 2);
  corner(-w / 2 + r, -h / 2 + r, Math.PI);
  corner(w / 2 - r, -h / 2 + r, 1.5 * Math.PI);
  return pts;
}

// Outline points for the Chrome fallback's window cut (the Electron window needs none).
function buildHull(g) {
  const D = MM.D;
  hullParts = { body: [], buttons: [], camera: [] };
  if (modelHullPts) hullParts.body = modelHullPts;
  else for (const [x, y] of outlinePoints(MM.W + 0.6, MM.H + 0.6, MM.R + 0.3, 12)) hullParts.body.push([x, y, D / 2], [x, y, -D / 2]);
  for (const [side, top, bottom] of Object.values(g.buttons)) {
    if (side === "top") {
      // a key on the top edge: its target reaches up past the edge
      const x0 = -MM.W / 2 + top * MM.W;
      const x1 = -MM.W / 2 + bottom * MM.W;
      const pts = [];
      for (const x of [x0 - 1.5, x1 + 1.5]) for (const y of [MM.H / 2 - 1, MM.H / 2 + KEY_REACH]) for (const z of [-MM.D / 2 - 1, MM.D / 2 + 1]) pts.push([x, y, z]);
      hullParts.buttons.push(pts);
      continue;
    }
    const dir = side === "left" ? -1 : 1;
    const y0 = MM.H / 2 - top * MM.H;
    const y1 = MM.H / 2 - bottom * MM.H;
    const pts = [];
    for (const x of [dir * MM.W / 2, dir * (MM.W / 2 + KEY_REACH)]) for (const y of [y0 + 1.5, y1 - 1.5]) for (const z of [-MM.D / 2 - 1, MM.D / 2 + 1]) pts.push([x, y, z]);
    hullParts.buttons.push(pts);
  }
  if (modelHullPts) return; // the camera is in the model's own outline
  const cx = MM.W / 2 - 22.1;
  const cy = MM.H / 2 - 22.85;
  for (const [x, y] of outlinePoints(37, 38.5, 9.5, 6)) hullParts.camera.push([x + cx, y + cy, -D / 2 - 1.3]);
  for (const [u, v] of [[10.3, 10.3], [10.3, 28.2], [26.8, 19.25]]) {
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      hullParts.camera.push([MM.W / 2 - 3.6 - u + 8 * Math.cos(a), MM.H / 2 - 3.6 - v + 8 * Math.sin(a), -D / 2 - 4]);
    }
  }
}

// --- the display ----------------------------------------------------------------------------------
let hasPicture = false;
let live = false;
let pxPerMm = 1;
let landscape = false;

function sizeScreen() {
  if (!geo || !surface) return;
  pxPerMm = (geo.long / MM.H) * Math.min(devicePixelRatio, 2);
  const W = Math.round(surface.w * pxPerMm);
  const H = Math.round(surface.h * pxPerMm);
  screenCanvas.width = W;
  screenCanvas.height = H;
  screenTex.dispose(); // new size: let three re-allocate
  screenRT.setSize(W, H);
  const u = displayPass.uniforms;
  u.uSize.value.set(surface.w, surface.h);
  const d = surface.disp;
  u.uDisp.value.set(d.x, d.y, d.w, d.h);
  u.uRadius.value = d.r;
  u.uPxPerMm.value = W / surface.w;
  const isl = PROFILE.island;
  u.uIslandOn.value = isl ? 1 : 0;
  if (isl) {
    u.uIsland.value.set(0.5, isl.top + isl.h / 2, isl.w, isl.h);
    u.uIslandShape.value.set(isl.r || 0, isl.lens === false ? 0 : 1);
  }
  setTaps();
  paintScreen();
}

// Enough samples per pixel side to cover the frame's area under it (1 when magnifying).
function setTaps() {
  const u = displayPass.uniforms;
  if (!surface || !frameSize[0]) return;
  const sw = u.uSrc.value.x * frameSize[0];
  const sh = u.uSrc.value.y * frameSize[1];
  const [along, across] = u.uTurn.value > 0.5 ? [sh, sw] : [sw, sh];
  const k = u.uPxPerMm.value;
  const scale = Math.max(along / (surface.disp.w * k), across / (surface.disp.h * k));
  u.uTaps.value = Math.min(8, Math.max(1, Math.ceil(scale)));
}

// The frame into the texture right away (it is closed after this call).
function uploadFrame(frame) {
  const w = frame.displayWidth;
  const h = frame.displayHeight;
  if (w !== frameSize[0] || h !== frameSize[1]) {
    frameTex.dispose(); // a new size: a new texture
    frameSize = [w, h];
    displayPass.uniforms.uFrameSize.value.set(w, h);
  }
  if (!frameViaCanvas) {
    try {
      // three reads an image's size from width/height, which a VideoFrame names otherwise
      Object.defineProperty(frame, "width", { value: w, configurable: true });
      Object.defineProperty(frame, "height", { value: h, configurable: true });
      frameTex.image = frame;
      frameTex.needsUpdate = true;
      renderer.initTexture(frameTex);
      frameTex.image = { width: w, height: h }; // never touch the closed frame again
      return;
    } catch (err) {
      console.warn("frame upload failed, going through a canvas", err);
      frameViaCanvas = true;
      frameTex.dispose();
    }
  }
  if (picture.width !== w || picture.height !== h) {
    picture.width = w;
    picture.height = h;
  }
  pctx.drawImage(frame, 0, 0); // 1:1, no resampling
  frameTex.image = picture;
  frameTex.needsUpdate = true;
  renderer.initTexture(frameTex);
}

function paintFrame(frame, src) {
  if (!surface) return;
  uploadFrame(frame);
  const u = displayPass.uniforms;
  u.uSrc.value.set(src.w / frame.displayWidth, src.h / frame.displayHeight);
  u.uTurn.value = src.landscape ? 1 : 0; // on its side: the picture is turned a quarter on the upright display
  u.uHasPic.value = 1;
  setTaps();
  hasPicture = true;
  screenDirty = true;
  dirty = true;
  // also when the host still has the other way (the page started over, e.g. on a device switch)
  const rot = stream.rotation || 0;
  const hostOff = geo && !!geo.landscape !== sideways && performance.now() - orientAt > 2000;
  if (src.landscape !== landscape || rot !== uiRotation || hostOff) setLandscape(src.landscape, rot);
}

let spinnerAngle = 0;
function paintScreen() {
  const W = screenCanvas.width;
  const H = screenCanvas.height;
  if (!W || !surface) return;
  const k = W / surface.w;
  const ctx = sctx;
  ctx.clearRect(0, 0, W, H); // the text layer: the picture is drawn under it on the GPU
  const d = surface.disp;
  if (surface.painted && !landscape) paintNotch(ctx, k);
  paintMessage(ctx, d.x * k, d.y * k, d.w * k, d.h * k);
  screenTex.needsUpdate = true;
  screenDirty = true;
  dirty = true;
}

function paintNotch(ctx, k) {
  // only for the fallback model; the downloaded one has its own
  const cx = (surface.w / 2) * k;
  const w = 27 * k;
  const nh = 5.45 * k;
  const y0 = surface.disp.y * k;
  const r = nh * 0.62;
  ctx.fillStyle = "#000";
  ctx.beginPath();
  ctx.moveTo(cx - w / 2, 0);
  ctx.lineTo(cx - w / 2, y0 + nh - r);
  ctx.arcTo(cx - w / 2, y0 + nh, cx - w / 2 + r, y0 + nh, r);
  ctx.lineTo(cx + w / 2 - r, y0 + nh);
  ctx.arcTo(cx + w / 2, y0 + nh, cx + w / 2, y0 + nh - r, r);
  ctx.lineTo(cx + w / 2, 0);
  ctx.closePath();
  ctx.fill();
}

let note = null; // {title, hint, busy, warn}
function paintMessage(ctx, dx, dy, dw, dh) {
  if (!note) return;
  const s = Math.min(devicePixelRatio, 2);
  const cx = dx + dw / 2;
  let y = dy + dh / 2 - 10 * s;
  if (note.busy) {
    ctx.save();
    ctx.translate(cx, y - 22 * s);
    ctx.rotate(spinnerAngle);
    ctx.lineWidth = 2.5 * s;
    ctx.lineCap = "round";
    for (let i = 0; i < 12; i++) {
      ctx.strokeStyle = `rgba(235,235,245,${0.12 + (0.6 * i) / 11})`;
      ctx.rotate(Math.PI / 6);
      ctx.beginPath();
      ctx.moveTo(0, 6 * s);
      ctx.lineTo(0, 10 * s);
      ctx.stroke();
    }
    ctx.restore();
  }
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = note.warn ? "#ff9f0a" : "#f2f2f7";
  ctx.font = `600 ${15 * s}px "Segoe UI Variable Text", "Segoe UI", sans-serif`;
  ctx.fillText(note.title, cx, y);
  if (note.hint) {
    ctx.fillStyle = "rgba(235,235,245,0.62)";
    ctx.font = `400 ${12.5 * s}px "Segoe UI Variable Text", "Segoe UI", sans-serif`;
    const max = dw * 0.74;
    let line = "";
    y += 22 * s;
    for (const word of note.hint.split(" ")) {
      const test = line ? `${line} ${word}` : word;
      if (ctx.measureText(test).width > max && line) {
        ctx.fillText(line, cx, y);
        line = word;
        y += 17 * s;
      } else {
        line = test;
      }
    }
    if (line) ctx.fillText(line, cx, y);
  }
}

// --- pose ------------------------------------------------------------------------------------------------
let yaw = 0;
let pitch = 0;
let roll = 0;
let rollTarget = 0;
let spin = null;
let homing = null;
let turning = null;
let poseChanged = true;

function isFront() {
  return Math.abs(yaw) < 0.01 && Math.abs(pitch) < 0.01 && !turning && !spin && !homing;
}

let orientAt = 0;
let uiRotation = 0; // how far the device's own picture is turned (its UI follows how it is held)
let sideways = false; // the widget lies on its side
// Turn the 3D device the way the real one is held: a landscape frame lies a quarter turn on the
// upright panel, and the device's reported rotation turns its UI further. The model rolls the
// short way round, so the picture always ends up upright.
function setLandscape(on, rot = 0) {
  landscape = on; // the frame's own shape (touches follow the frame)
  uiRotation = rot;
  orientAt = performance.now();
  const want = (on ? 90 : 0) - rot;
  rollTarget = roll + ((((want - roll) % 360) + 540) % 360) - 180;
  sideways = Math.round(Math.abs(rollTarget) / 90) % 2 === 1;
  post("/api/widget/orientation", { landscape: sideways });
  paintScreen();
}

function applyPose() {
  const d = Math.PI / 180;
  phone.rotation.set(pitch * d, yaw * d, roll * d, "XYZ");
  dirty = true;
  poseChanged = true;
}

function layoutCamera() {
  if (!geo) return;
  const w = innerWidth;
  const h = innerHeight;
  renderer.setPixelRatio(devicePixelRatio);
  renderer.setSize(w, h, false);
  composer.setPixelRatio(devicePixelRatio);
  composer.setSize(w, h);
  if (!renderPass) {
    renderPass = new RenderPass(scene, camera);
    renderPass.clearColor = new THREE.Color(0, 0, 0);
    renderPass.clearAlpha = SHELL ? 0 : 1;
    gtao = new GTAOPass(scene, camera, w, h);
    gtao.output = GTAOPass.OUTPUT.Default;
    gtao.blendIntensity = AO.intensity;
    composer.addPass(renderPass);
    composer.addPass(gtao);
    composer.addPass(new OutputPass());
  }
  tuneAO();
  const k = geo.long / MM.H;
  phone.scale.setScalar(k);
  const dist = geo.perspective;
  const zFront = (MM.D / 2) * k;
  // the display, facing the viewer, lands exactly on the page's pixels
  camera.fov = (2 * Math.atan(h / 2 / (dist - zFront)) * 180) / Math.PI;
  camera.aspect = w / h;
  camera.position.set(0, 0, dist);
  camera.near = dist / 20;
  camera.far = dist * 4;
  camera.updateProjectionMatrix();
  dirty = true;
  poseChanged = true;
}

// --- where the phone is: the window cut (Chrome) ------------------------------------------------
function hull(points) {
  const pts = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length < 3) return pts;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

const tmp = new THREE.Vector3();
function silhouette() {
  phone.updateMatrixWorld(true);
  const w = innerWidth;
  const h = innerHeight;
  const project = ([x, y, z]) => {
    tmp.set(x, y, z).applyMatrix4(phone.matrixWorld).project(camera);
    return [((tmp.x + 1) / 2) * w, ((1 - tmp.y) / 2) * h];
  };
  const grow = SHELL ? CUT_MARGIN : 0; // the Chrome window is opaque: its cut stays on the edge
  return [hullParts.body, ...hullParts.buttons, hullParts.camera]
    .filter((pts) => pts.length >= 3)
    .map((pts) => expand(hull(pts.map(project)), grow).flatMap((p) => [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10]));
}

const CUT_MARGIN = 2; // CSS px
// A convex polygon moved out by m along its edges' normals (mitred corners, capped).
function expand(poly, m) {
  const n = poly.length;
  if (!m || n < 3) return poly;
  let area = 0;
  for (let i = 0; i < n; i++) {
    const [ax, ay] = poly[i];
    const [bx, by] = poly[(i + 1) % n];
    area += ax * by - bx * ay;
  }
  const s = area > 0 ? 1 : -1;
  const normal = (a, b) => {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const l = Math.hypot(dx, dy) || 1;
    return [(s * dy) / l, (-s * dx) / l];
  };
  return poly.map((p, i) => {
    const n1 = normal(poly[(i - 1 + n) % n], p);
    const n2 = normal(p, poly[(i + 1) % n]);
    const k = m / Math.max(0.35, 1 + n1[0] * n2[0] + n1[1] * n2[1]);
    return [p[0] + (n1[0] + n2[0]) * k, p[1] + (n1[1] + n2[1]) * k];
  });
}

let shapeBusy = false;
let shapePending = null;
function sendShape() {
  shapePending = { polys: silhouette() };
  if (!shapeBusy) flushShape();
}
async function flushShape() {
  shapeBusy = true;
  while (shapePending) {
    const p = shapePending;
    shapePending = null;
    await post("/api/widget/shape", p);
  }
  shapeBusy = false;
}

// --- frame loop: render only when something changed ----------------------------------------------------
const stats = { frames: 0, paintMs: 0, renders: 0, renderMs: 0 };
let lastTick = performance.now();
let lastSpin = 0;
function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(48, now - lastTick);
  lastTick = now;
  if (spin) {
    yaw += spin.vy * dt;
    pitch = Math.max(-85, Math.min(85, pitch + spin.vp * dt));
    const keep = Math.pow(0.94, dt / 16.7);
    spin.vy *= keep;
    spin.vp *= keep;
    if (Math.hypot(spin.vy, spin.vp) < 0.004) spin = null;
    applyPose();
  }
  if (homing) {
    const t = Math.min(1, (now - homing.start) / 420);
    const e = 1 - Math.pow(1 - t, 3);
    yaw = homing.yaw * (1 - e);
    pitch = homing.pitch * (1 - e);
    if (t >= 1) {
      yaw = 0;
      pitch = 0;
      homing = null;
    }
    applyPose();
  }
  if (roll !== rollTarget) {
    const step = dt * 0.35;
    roll = Math.abs(rollTarget - roll) <= step ? rollTarget : roll + Math.sign(rollTarget - roll) * step;
    applyPose();
  }
  if (note && note.busy && now - lastSpin > 40) {
    lastSpin = now;
    spinnerAngle += Math.PI / 6;
    paintScreen();
  }
  const dim = live ? 0 : 1; // a paused picture is dimmed under its status text
  if (displayPass.uniforms.uDim.value !== dim) {
    displayPass.uniforms.uDim.value = dim;
    screenDirty = true;
    dirty = true;
  }
  if (!dirty || !geo || !modelReady) return;
  dirty = false;
  const r0 = performance.now();
  if (screenDirty) {
    screenDirty = false;
    renderer.setRenderTarget(screenRT);
    renderer.render(passScene, passCamera);
    renderer.setRenderTarget(null);
  }
  if (renderPass && AO.on) composer.render();
  else renderer.render(scene, camera);
  stats.renders++;
  stats.renderMs += performance.now() - r0;
  if (poseChanged) {
    poseChanged = false;
    sendShape();
  }
}

// --- the stream ----------------------------------------------------------------------------------------
let loadedSession = null;
let restartTimer = 0;
// The stream's screen shape says what is connected: an iPhone is ~2.2:1, an iPad ~1.4:1.
let reportedDevice = null;
let reportedAt = 0;
function detectDevice(frame) {
  const d = stream.display || { width: frame.displayWidth, height: frame.displayHeight };
  if (!d.width || !d.height || !geo) return;
  const ratio = Math.max(d.width, d.height) / Math.min(d.width, d.height);
  const seen = ratio < 1.75 ? "ipad" : "iphone";
  if (seen === (geo.device || "iphone")) return;
  if (seen === reportedDevice && performance.now() - reportedAt < 3000) return; // told it already
  reportedDevice = seen;
  reportedAt = performance.now();
  post("/api/widget/device", { device: seen });
}

const stream = new MirrorStream({
  onFrame: (frame, src) => {
    if (!live) {
      live = true;
      showNote();
    }
    detectDevice(frame);
    const t0 = performance.now();
    paintFrame(frame, src);
    stats.frames++;
    stats.paintMs += performance.now() - t0;
  },
  onState: (state) => {
    if (state === "live") live = true;
    if (state === "failed") {
      live = false;
      clearTimeout(restartTimer);
      restartTimer = setTimeout(() => {
        if (st && st.mode === "out" && st.screen.phase === "running") stream.start();
      }, 3000);
    }
    showNote();
  },
});

// the device's sound plays while its picture does; muted from the menu (kept across starts)
const sound = new MirrorAudio();
try {
  sound.setMuted(localStorage.getItem("ledge.muted") === "1");
} catch (_) {}

function syncStream() {
  const s = st.screen;
  const want = st.mode === "out" && s.phase === "running";
  if (want && loadedSession !== s.session) {
    loadedSession = s.session;
    live = false;
    stream.start();
    sound.start();
  } else if (!want && loadedSession !== null) {
    loadedSession = null;
    live = false;
    stream.stop();
    sound.stop();
    paintScreen();
  }
}

function describe() {
  if (!st || st.mode !== "out" || live) return null;
  const s = st.screen;
  const err = (s.error || "").toLowerCase();
  const it = device === "ipad" ? "iPad" : "iPhone";
  // first run: the host says which step the user is on
  const SETUP = {
    driver: { title: "Install Apple Devices", hint: "Free in the Microsoft Store. It adds the iPhone USB driver", warn: true },
    plug: { title: "Plug in your iPhone or iPad", hint: "Use a cable the first time. After that it works over Wi‑Fi" },
    trust: { title: "Unlock it and tap Trust", hint: "“Trust This Computer” on the device, then enter the passcode" },
    devmode: { title: "Turn on Developer Mode", hint: "Settings → Privacy & Security → Developer Mode. It restarts, then tap Turn On" },
    wifi: { title: "Setting up Wi‑Fi…", hint: "Keep the cable in for a few seconds", busy: true },
  };
  if (st.setup && SETUP[st.setup] && s.phase !== "running") return SETUP[st.setup];
  if (s.phase === "running") return { title: "Waiting for the picture…", hint: `If the ${it} screen went dark, unlock it`, busy: true };
  if (s.phase === "starting") return { title: s.transport === "usb" ? "Connecting over USB…" : "Connecting over Wi‑Fi…", busy: true };
  if (s.phase === "stopping") return { title: "Reconnecting…", busy: true };
  if (/camera|microphone/.test(err)) return { title: "Camera or microphone in use", hint: `Close them on the ${it}; the screen comes back by itself`, warn: true };
  if (/unlock|locked|passcode/.test(err)) return { title: `Unlock your ${it}`, hint: "The screen comes back by itself" };
  if (/not found on the network|broadcast|connect the iphone|not on the cable|wi-fi/.test(err)) {
    return { title: `${it} not found`, hint: "It must be on the same Wi‑Fi and awake. Trying again…" };
  }
  if (/developer mode/.test(err)) return { title: "Turn on Developer Mode", hint: "Settings → Privacy & Security" };
  if (s.error) return { title: "No picture", hint: s.error.slice(0, 160) };
  return { title: "Connecting…", busy: true };
}

function showNote() {
  const next = describe();
  if (JSON.stringify(next) === JSON.stringify(note)) return;
  note = next;
  paintScreen();
}

// --- pointer: touch the screen, turn the body, move the window --------------------------------------
const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const plane = new THREE.Plane();

function ray(e) {
  const r = canvas.getBoundingClientRect();
  ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
}

function hitPhone(e) {
  ray(e);
  // see-through glass layers (over the screen, the lenses) don't catch the pointer
  return raycaster.intersectObject(phone, true).find((h) => !h.object.material.transparent) || null;
}

// The pointer on the display, in mm from the display's top-left; with clamp, the display's plane is
// used even off the display so a drag can run past its edge.
function screenPoint(e, clamp) {
  if (!surface) return null;
  ray(e);
  phone.updateMatrixWorld(true);
  let world = null;
  if (clamp) {
    const n = new THREE.Vector3(0, 0, 1).transformDirection(phone.matrixWorld);
    const p = surface.mesh.getWorldPosition(new THREE.Vector3());
    plane.setFromNormalAndCoplanarPoint(n, p);
    world = raycaster.ray.intersectPlane(plane, new THREE.Vector3());
  } else {
    const hit = hitPhone(e);
    if (hit && hit.object === surface.mesh) world = hit.point;
  }
  if (!world) return null;
  const p = phone.worldToLocal(world.clone()); // mm, x right, y up
  return { x: p.x - surface.x0 - surface.disp.x, y: surface.y0 + surface.h - p.y - surface.disp.y };
}

function onDisplay(g) {
  if (!g || !surface) return false;
  const d = surface.disp;
  return g.x >= 0 && g.y >= 0 && g.x <= d.w && g.y <= d.h;
}

// display mm -> iPhone touch coordinates (0..65535)
function toDevice(g) {
  let nx = g.x / surface.disp.w;
  let ny = g.y / surface.disp.h;
  // The iPhone takes touches in the landscape picture's own space; the iPad takes them in its
  // panel's native (portrait) space, which is the upright display of the model as drawn.
  if (landscape && device !== "ipad") [nx, ny] = [ny, 1 - nx];
  const c = (v) => Math.max(0, Math.min(65535, Math.round(v * 65535)));
  return { x: c(nx), y: c(ny) };
}

const EDGE = 2500; // system gestures start on the screen edge itself
const snap = (c) => ({
  x: c.x < EDGE ? 0 : c.x > 65535 - EDGE ? 65535 : c.x,
  y: c.y < EDGE ? 0 : c.y > 65535 - EDGE ? 65535 : c.y,
});
const HOME_SWIPE_MIN = 5000;
const SWITCHER_HOLD_MS = 450;

let touch = null; // {id, last, edge}
let press = null; // a drag that moves the widget (right button, or Alt + left)
let suppressMenu = false;
let lastActivity = performance.now();

// The model's volume keys are one part: the upper half is louder.
function buttonName(hit) {
  const key = hit && hit.object.userData.key;
  if (key === "side") {
    const at = phone.worldToLocal(hit.point.clone());
    if (at.x > 0) return "lock";
    const t = (MM.H / 2 - at.y) / MM.H; // 0 at the top of the phone
    let best = "volume-up";
    let gap = Infinity;
    for (const [name, [side, top, bottom]] of Object.entries(geo.buttons)) {
      const d = side === "left" ? Math.abs(t - (top + bottom) / 2) : Infinity;
      if (d < gap) [best, gap] = [name, d];
    }
    return best;
  }
  if (key !== "volume") return key || null;
  const mid = phone.worldToLocal(new THREE.Box3().setFromObject(hit.object).getCenter(new THREE.Vector3()));
  const at = phone.worldToLocal(hit.point.clone());
  return at.y > mid.y ? "volume-up" : "volume-down"; // phone space: y runs up the phone
}

canvas.addEventListener("pointerdown", (e) => {
  lastActivity = performance.now();
  if (!st || st.mode !== "out" || !menu.hidden || !geo) return;
  if (e.button === 2 || (e.button === 0 && e.altKey)) {
    press = { x: e.screenX, y: e.screenY, button: e.button === 2 ? "right" : "left" };
    return;
  }
  if (e.button !== 0) return;
  const hit = hitPhone(e);
  const key = buttonName(hit);
  if (key) {
    iphone.button(key);
    return;
  }
  const g = hit && hit.object === surface?.mesh ? screenPoint(e, false) : null;
  try {
    canvas.setPointerCapture(e.pointerId);
  } catch (_) {}
  if (live && onDisplay(g)) {
    const c = snap(toDevice(g));
    touch = { id: e.pointerId, last: c, edge: null };
    if (c.y === 65535) touch.edge = { start: c, armed: false, lastMoveAt: performance.now(), lastY: c.y };
    else sendTouch("contact", c.x, c.y);
    return;
  }
  spin = null;
  homing = null;
  turning = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), vy: 0, vp: 0, started: false };
});

canvas.addEventListener("pointermove", (e) => {
  lastActivity = performance.now();
  if (press) {
    if (Math.hypot(e.screenX - press.x, e.screenY - press.y) > 4) {
      if (press.button === "right") suppressMenu = true;
      post("/api/widget/drag", { button: press.button }); // the host moves the window from here
      press = null;
    }
    return;
  }
  if (touch && e.pointerId === touch.id) {
    const g = screenPoint(e, true);
    if (!g) return;
    const c = toDevice(g);
    touch.last = c;
    if (touch.edge) {
      if (touch.edge.start.y - c.y > HOME_SWIPE_MIN) touch.edge.armed = true;
      if (Math.abs(c.y - touch.edge.lastY) > 600) {
        touch.edge.lastMoveAt = performance.now();
        touch.edge.lastY = c.y;
      }
    } else {
      sendTouch("contact", c.x, c.y, true);
    }
    return;
  }
  if (turning && e.pointerId === turning.id) {
    const dx = e.clientX - turning.x;
    const dy = e.clientY - turning.y;
    if (!turning.started) {
      if (Math.hypot(dx, dy) < 3) return;
      turning.started = true;
      canvas.classList.add("turning");
    }
    const now = performance.now();
    const dt = Math.max(1, now - turning.t);
    const dyaw = dx * TURN_DEG_PER_PX;
    const dpitch = dy * TURN_DEG_PER_PX;
    yaw += dyaw;
    pitch = Math.max(-85, Math.min(85, pitch + dpitch));
    turning.vy = 0.6 * turning.vy + 0.4 * (dyaw / dt);
    turning.vp = 0.6 * turning.vp + 0.4 * (dpitch / dt);
    turning.x = e.clientX;
    turning.y = e.clientY;
    turning.t = now;
    applyPose();
    return;
  }
});

async function pressHome(times) {
  for (let i = 0; i < times; i++) {
    if (i) await new Promise((r) => setTimeout(r, 120));
    await iphone.button("home");
  }
}

function endPointer(e) {
  press = null;
  if (touch && e.pointerId === touch.id) {
    const t = touch;
    touch = null;
    if (t.edge) {
      if (t.edge.armed) pressHome(performance.now() - t.edge.lastMoveAt > SWITCHER_HOLD_MS ? 2 : 1);
      else {
        sendTouch("contact", t.edge.start.x, t.edge.start.y);
        sendTouch("release", t.edge.start.x, t.edge.start.y);
      }
    } else {
      sendTouch("release", t.last.x, t.last.y);
    }
    return;
  }
  if (turning && e.pointerId === turning.id) {
    const t = turning;
    turning = null;
    canvas.classList.remove("turning");
    if (t.started && performance.now() - t.t < 80 && Math.hypot(t.vy, t.vp) > 0.03) spin = { vy: t.vy, vp: t.vp };
    applyPose();
  }
}
canvas.addEventListener("pointerup", endPointer);
canvas.addEventListener("pointercancel", endPointer);

// Hover: the cursor, and (Electron) whether the window catches the mouse at all.
let catching = false;
let lastHover = 0;
addEventListener("pointermove", (e) => {
  const now = performance.now();
  if (now - lastHover < 30 || !geo || !modelReady) return;
  lastHover = now;
  const busy = !!(touch || turning || press || !menu.hidden);
  const hit = busy ? null : hitPhone(e);
  const overShield = st && st.mode === "tucked" && e.target === shield;
  catching = busy || !!hit || overShield;
  if (!busy) {
    const overScreen = !!hit && hit.object === surface?.mesh && live;
    canvas.classList.toggle("over-screen", overScreen);
    canvas.classList.toggle("over-key", !overScreen && !!buttonName(hit));
  }
});

// Turn back to face the viewer by the shortest way.
function home(instant = false) {
  spin = null;
  turning = null;
  if (instant) {
    homing = null;
    yaw = 0;
    pitch = 0;
    applyPose();
    return;
  }
  homing = { yaw: ((((yaw + 180) % 360) + 360) % 360) - 180, pitch, start: performance.now() };
}

canvas.addEventListener("dblclick", (e) => {
  if (live && onDisplay(screenPoint(e, false))) return; // a double tap on the screen is for the iPhone
  if (isFront()) tuck("double-click");
  else home();
});

canvas.addEventListener("contextmenu", (e) => {
  e.preventDefault();
  if (suppressMenu) {
    suppressMenu = false;
    return;
  }
  if (!st || st.mode !== "out") return;
  if (live && onDisplay(screenPoint(e, false))) pressHome(1); // right-click on the screen = Home
  else openMenu();
});

// The mouse wheel scrolls like a finger: a burst of steps becomes one drag from the cursor.
let wheel = null;
canvas.addEventListener(
  "wheel",
  (e) => {
    e.preventDefault();
    lastActivity = performance.now();
    if (touch || !live || !surface) return;
    if (!wheel) {
      const g = screenPoint(e, false);
      if (!onDisplay(g)) return;
      const c = toDevice(g);
      wheel = { x: Math.max(1500, Math.min(64035, c.x)), y: Math.max(1500, Math.min(64035, c.y)), timer: 0 };
      sendTouch("contact", wheel.x, wheel.y);
    }
    const unit = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? 800 : 1;
    const k = geo.long / MM.H; // CSS px per mm
    const clampV = (v) => Math.max(1500, Math.min(64035, Math.round(v)));
    let dyDev = ((e.deltaY * unit * 0.7) / (surface.disp.h * k)) * 65535;
    let dxDev = ((e.deltaX * unit * 0.7) / (surface.disp.w * k)) * 65535;
    if (landscape && device !== "ipad") [dxDev, dyDev] = [dyDev, -dxDev];
    wheel.y = clampV(wheel.y - dyDev);
    wheel.x = clampV(wheel.x - dxDev);
    sendTouch("contact", wheel.x, wheel.y, true);
    clearTimeout(wheel.timer);
    const w = wheel;
    w.timer = setTimeout(() => {
      sendTouch("release", w.x, w.y);
      if (wheel === w) wheel = null;
    }, 120);
  },
  { passive: false },
);

// The PC keyboard types on the iPhone (keys.js), while the widget has focus.
window.HandsetKeys.attach({
  post: (payload) => iphone.key(payload),
  enabled: () => !!st && st.mode === "out" && live && menu.hidden,
});

function tuck(reason) {
  home(true);
  post("/api/widget/tuck", { reason });
}

// --- menu -------------------------------------------------------------------------------------
function openMenu() {
  menu.hidden = false;
  menu.querySelector("[data-act=front]").hidden = isFront();
  menu.querySelector("[data-act=sound]").textContent = sound.muted ? "Unmute sound" : "Mute sound";
  const lookItem = menu.querySelector("[data-act=look]");
  lookItem.hidden = device !== "iphone";
  lookItem.textContent = `Show as ${look === "iphone17" ? DEVICES.iphone.label : DEVICES.iphone17.label}`;
  const sw = st && st.switch;
  const item = menu.querySelector("[data-act=switch]");
  item.hidden = !sw;
  if (sw) item.textContent = `Switch to ${sw.name || (sw.kind === "ipad" ? "iPad" : sw.kind === "iphone" ? "iPhone" : "the other device")}`;
  for (const p of menu.querySelectorAll(".credits")) p.hidden = p.dataset.for !== look;
  menu.querySelector("button:not([hidden])").focus({ preventScroll: true });
}
function closeMenu() {
  menu.hidden = true;
}
menu.addEventListener("click", (e) => {
  const act = e.target.closest("[data-act]")?.dataset.act;
  if (!act) return;
  closeMenu();
  if (act === "front") home();
  else if (act === "tuck") tuck("menu");
  else if (act === "look") post("/api/widget/look", { look: look === "iphone17" ? "iphone" : "iphone17" });
  else if (act === "sound") {
    sound.setMuted(!sound.muted);
    try {
      localStorage.setItem("ledge.muted", sound.muted ? "1" : "0");
    } catch (_) {}
  }
  else post(`/api/widget/${act}`);
});
addEventListener("keydown", (e) => {
  lastActivity = performance.now();
  if (e.key === "Escape" && !menu.hidden) closeMenu();
});
addEventListener(
  "pointerdown",
  (e) => {
    if (!menu.hidden && !menu.contains(e.target)) closeMenu();
  },
  true,
);

// --- tucked: hover peeks out a little, a click brings the phone back ---------------------
shield.addEventListener("click", () => post("/api/widget/out"));
shield.addEventListener("pointerenter", () => {
  if (st && st.mode === "tucked") post("/api/widget/peek");
});
shield.addEventListener("pointerleave", () => {
  if (st && st.mode === "tucked") post("/api/widget/unpeek");
});

// --- idle: tuck away when nobody has touched the phone for a while ------------------------
let hovering = false;
document.documentElement.addEventListener("pointerenter", () => {
  hovering = true;
});
document.documentElement.addEventListener("pointerleave", () => {
  hovering = false;
});
setInterval(() => {
  if (!st || st.mode !== "out" || !menu.hidden || turning || spin || touch || hovering) return;
  if (performance.now() - lastActivity > IDLE_MS) tuck("idle");
}, 2000);

// --- host state, size reports -------------------------------------------------------------------
let modelLoading = false;
async function ensureModel(g) {
  if (modelReady || modelLoading) return;
  modelLoading = true;
  device = g.device === "ipad" ? "ipad" : "iphone";
  look = device === "iphone" && DEVICES[g.look] ? g.look : device;
  PROFILE = DEVICES[look];
  MM = PROFILE.mm;
  let model;
  try {
    model = await loadModel();
  } catch (err) {
    console.warn("model failed, using the built-in one", err);
    model = buildFallback();
  }
  phone.add(model);
  phone.add(buttonTargets(g));
  model.traverse((o) => {
    if (o.isMesh && o.material !== screenMat && !o.material.userData.plain) photoTone(o.material);
  });
  buildHull(g);
  modelReady = true;
  layoutCamera();
  sizeScreen();
  applyPose();
}

function applyGeometry(g) {
  const key = JSON.stringify(g);
  if (geo && key === JSON.stringify(geo)) return;
  const wantLook = g.device === "ipad" ? "ipad" : DEVICES[g.look] ? g.look : "iphone";
  if ((modelReady || modelLoading) && ((g.device || "iphone") !== device || wantLook !== look)) {
    location.reload(); // another device or look: start over with its model
    return;
  }
  geo = g;
  ensureModel(g);
  const [bx, by, bw, bh] = g.box;
  Object.assign(shield.style, { left: `${bx}px`, top: `${by}px`, width: `${bw}px`, height: `${bh}px` });
  layoutCamera();
  sizeScreen();
}

function render() {
  if (!st) return;
  if (st.geometry) applyGeometry(st.geometry);
  updateLight(st.wallpaper || null);
  if (body.dataset.mode !== st.mode) {
    if (st.mode !== "out") {
      closeMenu();
      home(true); // tucked and hidden phones face front
    } else {
      lastActivity = performance.now();
    }
    body.dataset.mode = st.mode;
    phone.visible = st.mode !== "hidden"; // away: the (Electron) window stays, empty
    dirty = true;
  }
  syncStream();
  showNote();
}

async function poll() {
  try {
    const r = await fetch("/api/widget", { cache: "no-store" });
    if (r.ok) {
      st = await r.json();
      render();
    }
  } catch (_) {}
  setTimeout(poll, st && st.mode === "out" ? 400 : 1000);
}

let metricsTimer = 0;
function sendMetrics() {
  post("/api/widget/metrics", { iw: innerWidth, ih: innerHeight, dpr: devicePixelRatio });
}
addEventListener("resize", () => {
  layoutCamera();
  sizeScreen();
  clearTimeout(metricsTimer);
  metricsTimer = setTimeout(sendMetrics, 30);
});

// for tuning from the shell's DevTools: turn the phone and tweak materials without the mouse
window.__pane = {
  pose(y, p) {
    yaw = y;
    pitch = p;
    applyPose();
  },
  MAT,
  scene,
  renderer,
  redraw() {
    dirty = true;
  },
  LIGHT,
  relight: () => rebuildLight(),
  stats,
  stream,
  cut: () => silhouette(),
  coverGlass,
  AO,
  tuneAO,
};

sendMetrics();
applyPose();
requestAnimationFrame(loop);
poll();
