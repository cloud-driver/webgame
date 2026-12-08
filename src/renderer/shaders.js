// Shader-Grade WGSL Shaders:
// - Real-time 2048x2048 PCF Soft Sun Shadows
// - Up to 32 Real-Time Dynamic Point Lights (Torches, Glowstone, Handheld Torch, Explosions)
// - Fresnel + Animated Wave Reflections on Water + Underwater Caustics
// - ACES Filmic Tone Mapping + Atmospheric Sky Scattering + Layered Clouds
// - Foliage Wind Sway, Torch Flicker, and First-Person Hand Viewmodel

const UNIFORM_STRUCT = /* wgsl */ `
struct Uniforms {
  viewProj: mat4x4<f32>,
  invViewProj: mat4x4<f32>,
  lightViewProj: mat4x4<f32>,
  cameraPos: vec4<f32>,    // xyz = camera world pos, w = elapsed time (sec)
  sunDir: vec4<f32>,       // xyz = normalized sun dir, w = dayFactor [0..1]
  skyZenith: vec4<f32>,    // rgb = zenith color, w = fogStart
  skyHorizon: vec4<f32>,   // rgb = horizon color, w = fogEnd
  highlightPos: vec4<f32>, // xyz = targeted block pos, w = underwater (1.0 or 0.0)
};
@group(0) @binding(0) var<uniform> u: Uniforms;
`;

const LIGHT_STRUCT_AND_HELPERS = /* wgsl */ `
struct LightData {
  lightInfo: vec4<f32>,            // x = active light count
  positions: array<vec4<f32>, 32>, // xyz = world pos, w = radius
  colors: array<vec4<f32>, 32>,    // rgb = color, w = intensity
};

fn acesToneMap(x: vec3<f32>) -> vec3<f32> {
  let a = 2.51;
  let b = 0.03;
  let c = 2.43;
  let d = 0.59;
  let e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), vec3<f32>(0.0), vec3<f32>(1.0));
}

fn calcPointLights(worldPos: vec3<f32>, normal: vec3<f32>, ld: LightData) -> vec3<f32> {
  let count = min(u32(ld.lightInfo.x), 32u);
  var accum = vec3<f32>(0.0);
  for (var i = 0u; i < count; i = i + 1u) {
    let lp = ld.positions[i];
    let toLight = lp.xyz - worldPos;
    // Fast squared-distance reject avoids expensive sqrt() on out-of-range lights!
    let dist2 = dot(toLight, toLight);
    let r2 = lp.w * lp.w;
    if (dist2 < r2) {
      let lc = ld.colors[i];
      let dist = sqrt(dist2);
      let invDist = 1.0 / max(dist, 0.001);
      let t = 1.0 - dist / max(lp.w, 0.001);
      let atten = (t * t) / (1.0 + dist2 * 0.045);
      let diff = 0.42 + 0.58 * max(dot(normal, toLight * invDist), 0.0);
      accum += lc.rgb * lc.w * atten * diff;
    }
  }
  return accum;
}
`;

export const SHADOW_VOXEL_SHADER = /* wgsl */ `
${UNIFORM_STRUCT}

struct ShadowIn {
  @location(0) pos: vec3<f32>,
  @location(1) normal: vec3<f32>,
  @location(2) uv: vec2<f32>,
  @location(3) ao: f32,
  @location(4) flags: f32,
};

@vertex
fn vs_main(in: ShadowIn) -> @builtin(position) vec4<f32> {
  // Skip non-shadow-casting foliage cross-quads (flags 3.0 & 4.0) so flowers/grass don't cast solid square shadows
  if (in.flags > 2.5 && in.flags < 9.5) {
    return vec4<f32>(0.0, 0.0, 2.0, 1.0);
  }
  return u.lightViewProj * vec4<f32>(in.pos, 1.0);
}
`;

export const SHADOW_ENTITY_SHADER = /* wgsl */ `
${UNIFORM_STRUCT}

struct ShadowEntityIn {
  @location(0) pos: vec3<f32>,
  @location(1) normal: vec3<f32>,
  @location(2) color: vec3<f32>,
};

@vertex
fn vs_main(in: ShadowEntityIn) -> @builtin(position) vec4<f32> {
  return u.lightViewProj * vec4<f32>(in.pos, 1.0);
}
`;

export const SKY_SHADER = /* wgsl */ `
${UNIFORM_STRUCT}

struct SkyOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) ndc: vec2<f32>,
};

@vertex
fn vs_main(@builtin(vertex_index) vid: u32) -> SkyOut {
  var positions = array<vec2<f32>, 3>(
    vec2<f32>(-1.0, -1.0),
    vec2<f32>( 3.0, -1.0),
    vec2<f32>(-1.0,  3.0)
  );
  let p = positions[vid];
  var out: SkyOut;
  out.pos = vec4<f32>(p, 0.9999, 1.0);
  out.ndc = p;
  return out;
}

fn hash21(p: vec2<f32>) -> f32 {
  var p3 = fract(vec3<f32>(p.x, p.y, p.x) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

fn acesSky(x: vec3<f32>) -> vec3<f32> {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), vec3<f32>(0.0), vec3<f32>(1.0));
}

@fragment
fn fs_main(in: SkyOut) -> @location(0) vec4<f32> {
  let farWorld = u.invViewProj * vec4<f32>(in.ndc, 1.0, 1.0);
  let dir = normalize(farWorld.xyz / farWorld.w - u.cameraPos.xyz);

  let up = clamp(dir.y, 0.0, 1.0);
  let grad = pow(up, 0.52);
  var col = mix(u.skyHorizon.rgb, u.skyZenith.rgb, grad);

  // Atmospheric Mie forward scattering glow around sun (u.sunDir.xyz is pre-normalized on CPU)
  let sunDir = u.sunDir.xyz;
  let sunDot = dot(dir, sunDir);
  let dayVis = smoothstep(-0.12, 0.18, sunDir.y);
  let sunsetFactor = clamp(1.0 - abs(sunDir.y) * 2.4, 0.0, 1.0) * smoothstep(-0.18, 0.22, sunDir.y);

  let mieGlow = pow(max(sunDot, 0.0), 6.0) * 0.32 * dayVis;
  let warmSunset = pow(max(sunDot, 0.0), 3.0) * sunsetFactor * 0.95;
  col += vec3<f32>(1.0, 0.85, 0.62) * mieGlow + vec3<f32>(0.85, 0.34, 0.08) * warmSunset;

  // Crisp glowing sun disc + corona
  let sunHalo = pow(max(sunDot, 0.0), 42.0) * 0.7 * dayVis;
  let sunDisc = smoothstep(0.9975, 0.9990, sunDot) * smoothstep(-0.08, 0.05, sunDir.y);
  col += vec3<f32>(1.0, 0.96, 0.84) * (sunHalo + sunDisc * 2.2);

  // Moon disc + soft lunar halo at night
  let moonDot = dot(dir, -sunDir);
  let moonVis = smoothstep(-0.05, 0.15, -sunDir.y);
  let moonHalo = pow(max(moonDot, 0.0), 36.0) * 0.25 * moonVis;
  let moonDisc = smoothstep(0.9982, 0.9991, moonDot) * moonVis;
  col += vec3<f32>(0.78, 0.88, 1.0) * (moonHalo + moonDisc * 1.35);

  // Crisp twinkling starfield at night
  let nightFactor = clamp(1.0 - u.sunDir.w * 2.2, 0.0, 1.0);
  if (nightFactor > 0.01 && dir.y > 0.04) {
    let starGrid = floor(dir.xz / max(dir.y, 0.14) * 48.0);
    let h = hash21(starGrid);
    if (h > 0.982) {
      let twinkle = 0.55 + 0.45 * sin(u.cameraPos.w * 3.5 + h * 120.0);
      let starTint = mix(vec3<f32>(0.82, 0.9, 1.0), vec3<f32>(1.0, 0.92, 0.8), fract(h * 17.3));
      col += starTint * nightFactor * twinkle * 1.2 * smoothstep(0.04, 0.28, dir.y);
    }
  }

  // Two-layer volumetric-feel blocky Minecraft clouds with sunlit rim
  if (dir.y > 0.05) {
    let cloudPlane = (dir.xz / dir.y) * 18.0 + vec2<f32>(u.cameraPos.w * 0.4, u.cameraPos.w * 0.08);
    let cell1 = floor(cloudPlane * 0.20);
    let cell2 = floor(cloudPlane * 0.10 + vec2<f32>(3.7, 1.9));
    let density = hash21(cell1) * 0.55 + hash21(cell2) * 0.45;
    if (density > 0.62) {
      let fade = smoothstep(0.05, 0.30, dir.y);
      let baseCloud = mix(vec3<f32>(0.16, 0.20, 0.32), vec3<f32>(1.05, 1.04, 1.02), u.sunDir.w);
      let sunLitCloud = mix(baseCloud, vec3<f32>(1.15, 0.65, 0.40), sunsetFactor * 0.75);
      let rim = pow(max(sunDot, 0.0), 4.0) * 0.35 * dayVis;
      col = mix(col, sunLitCloud + vec3<f32>(1.0, 0.92, 0.8) * rim, 0.62 * fade);
    }
  }

  // Underwater deep teal-blue gradient + subtle caustic rays
  if (u.highlightPos.w > 0.5) {
    let uwCol = mix(vec3<f32>(0.04, 0.22, 0.42), vec3<f32>(0.10, 0.44, 0.68), clamp(dir.y * 0.5 + 0.5, 0.0, 1.0));
    col = mix(col, uwCol, 0.84);
  }

  return vec4<f32>(acesSky(col * 0.86), 1.0);
}
`;

export const VOXEL_SHADER = /* wgsl */ `
${UNIFORM_STRUCT}
${LIGHT_STRUCT_AND_HELPERS}

@group(0) @binding(1) var atlasTex: texture_2d<f32>;
@group(0) @binding(2) var atlasSampler: sampler;
@group(0) @binding(3) var<uniform> lightData: LightData;
@group(0) @binding(4) var shadowMap: texture_depth_2d;
@group(0) @binding(5) var shadowSampler: sampler_comparison;

struct VoxelIn {
  @location(0) pos: vec3<f32>,
  @location(1) normal: vec3<f32>,
  @location(2) uv: vec2<f32>,
  @location(3) ao: f32,
  @location(4) flags: f32,
};

struct VoxelOut {
  @builtin(position) clipPos: vec4<f32>,
  @location(0) worldPos: vec3<f32>,
  @location(1) normal: vec3<f32>,
  @location(2) uv: vec2<f32>,
  @location(3) ao: f32,
  @location(4) flags: f32,
  @location(5) @interpolate(flat) tileIdx: i32,
};

@vertex
fn vs_main(in: VoxelIn) -> VoxelOut {
  var wp = in.pos;
  let t = u.cameraPos.w;

  // Decode greedy-tiled vertex flags (>= 10.0) vs raw atlas UV flags (< 10.0)
  let isTiled = in.flags >= 9.5;
  var mode = in.flags;
  var tileIdx: i32 = -1;
  if (isTiled) {
    let enc = in.flags - 10.0;
    mode = floor((enc + 0.5) * 0.01);
    tileIdx = i32(round(enc - mode * 100.0));
  }

  // Crack-free synchronized water wave animation (mode == 2.0):
  // Applied identically to BOTH water surface quads AND upper edges of exposed water side faces (0.05 < fract(y) < 0.95).
  // Submerged water seams & block bottoms (fract(y) == 0.0) stay locked -> ZERO wave tearing or cracks!
  let fy = fract(wp.y);
  if (mode > 1.5 && mode < 2.5 && fy > 0.05 && fy < 0.95) {
    wp.y += sin(wp.x * 0.9 + t * 2.2) * 0.022 + cos(wp.z * 0.85 + t * 1.9) * 0.018;
  }
  // Natural breeze sway on upper vertices of tall grass & flowers (mode == 3.0)
  if (!isTiled && mode > 2.5 && mode < 3.5) {
    let phase = wp.x * 0.72 + wp.z * 0.54 + t * 2.5;
    wp.x += sin(phase) * 0.08;
    wp.z += cos(phase * 0.85) * 0.06;
  }

  var out: VoxelOut;
  out.clipPos = u.viewProj * vec4<f32>(wp, 1.0);
  out.worldPos = wp;
  out.normal = in.normal;
  out.uv = in.uv;
  out.ao = in.ao;
  // Map shadow-skipping torch flame (5.0) to emissive (1.0), and foliage/torch stick (3.0/4.0) to 0.0
  var fragFlags = mode;
  if (mode > 4.5 && mode < 5.5) {
    fragFlags = 1.0;
  } else if (mode > 2.5) {
    fragFlags = 0.0;
  }
  out.flags = fragFlags;
  out.tileIdx = tileIdx;
  return out;
}

// 5-tap hardware-bilinear PCF soft sun shadow sampling (20 effective taps, ~2x faster than 3x3!)
fn sampleSunShadow(worldPos: vec3<f32>, normal: vec3<f32>) -> f32 {
  let biasedPos = worldPos + normal * 0.065;
  let lightClip = u.lightViewProj * vec4<f32>(biasedPos, 1.0);
  let ndc = lightClip.xyz / lightClip.w;
  let uv = vec2<f32>(ndc.x * 0.5 + 0.5, 0.5 - ndc.y * 0.5);
  let depth = ndc.z - 0.0008;
  let inBounds = uv.x >= 0.01 && uv.x <= 0.99 && uv.y >= 0.01 && uv.y <= 0.99 && depth > 0.0 && depth < 1.0;

  let clampedUV = clamp(uv, vec2<f32>(0.001), vec2<f32>(0.999));
  let clampedDepth = clamp(depth, 0.0, 1.0);
  let r = 1.45 / 2048.0;

  var sum = textureSampleCompare(shadowMap, shadowSampler, clampedUV, clampedDepth) * 2.0;
  sum += textureSampleCompare(shadowMap, shadowSampler, clampedUV + vec2<f32>( r,  r), clampedDepth);
  sum += textureSampleCompare(shadowMap, shadowSampler, clampedUV + vec2<f32>(-r,  r), clampedDepth);
  sum += textureSampleCompare(shadowMap, shadowSampler, clampedUV + vec2<f32>( r, -r), clampedDepth);
  sum += textureSampleCompare(shadowMap, shadowSampler, clampedUV + vec2<f32>(-r, -r), clampedDepth);
  return select(1.0, sum * (1.0 / 6.0), inBounds);
}

@fragment
fn fs_main(in: VoxelOut) -> @location(0) vec4<f32> {
  // Uniform control flow: skip shadow map sampling completely at night (u.sunDir.y is uniform!)
  var shadow = 1.0;
  if (u.sunDir.y > 0.04) {
    shadow = sampleSunShadow(in.worldPos, in.normal);
  }

  // Greedy-meshed quads wrap fract(uv) inside their atlas tile; raw quads use uv directly
  var sampleUV = in.uv;
  if (in.tileIdx >= 0) {
    let tx = f32(in.tileIdx % 16) * (1.0 / 16.0);
    let ty = f32(in.tileIdx / 16) * (1.0 / 16.0);
    let localUV = fract(in.uv);
    sampleUV = vec2<f32>(
      tx + 0.0006 + localUV.x * (1.0 / 16.0 - 0.0012),
      ty + 0.0006 + localUV.y * (1.0 / 16.0 - 0.0012)
    );
  }

  var texCol = textureSample(atlasTex, atlasSampler, sampleUV);
  if (texCol.a < 0.05) {
    discard;
  }

  let sunDir = u.sunDir.xyz;
  let day = u.sunDir.w;
  let toCam = u.cameraPos.xyz - in.worldPos;
  let dist = length(toCam);
  let viewDir = toCam / max(dist, 0.001);
  let t = u.cameraPos.w;
  let isEmissive = in.flags > 0.5 && in.flags < 1.5;
  let isWater = in.flags > 1.5 && in.flags < 2.5;

  // Classic Minecraft directional face shading (softened slightly since we have real shadows!)
  var faceShade = 1.0;
  if (in.normal.y > 0.5) {
    faceShade = 1.0;
  } else if (in.normal.y < -0.5) {
    faceShade = 0.62;
  } else if (abs(in.normal.x) > 0.5) {
    faceShade = 0.88;
  } else {
    faceShade = 0.78;
  }

  // Real-time dynamic point lights (Torches, Glowstone, Handheld Torch, Explosions!)
  let pointLight = calcPointLights(in.worldPos, in.normal, lightData);

  // Sun directional light + real-time soft shadows + hemisphere sky/ground ambient
  let ndl = max(dot(in.normal, sunDir), 0.0);
  let sunsetWarmth = smoothstep(0.02, 0.32, sunDir.y);
  let sunColor = mix(vec3<f32>(1.05, 0.54, 0.24), vec3<f32>(0.92, 0.88, 0.80), sunsetWarmth);
  let skyAmbient = mix(vec3<f32>(0.11, 0.15, 0.27), vec3<f32>(0.34, 0.42, 0.54), day);
  let bounceAmbient = mix(vec3<f32>(0.05, 0.07, 0.11), vec3<f32>(0.18, 0.22, 0.18), day);
  let hemiAmbient = mix(bounceAmbient, skyAmbient, in.normal.y * 0.5 + 0.5);

  // Smooth shadow fade near horizon
  let shadowStrength = smoothstep(0.05, 0.22, sunDir.y);
  let shadowFactor = mix(1.0, shadow, shadowStrength);

  var lit: vec3<f32>;
  var outAlpha = texCol.a;

  if (isEmissive) {
    // Emissive Glowstone, Torches, Flame & Fireball particles glow richly!
    let flicker = 1.0 + 0.08 * sin(t * 12.0 + in.worldPos.x * 3.1 + in.worldPos.z * 2.7);
    lit = texCol.rgb * 1.65 * flicker;
  } else if (isWater) {
    // Shader-grade animated water: perturbed wave normal, Fresnel sky reflection, sun & torch sparkle!
    let w1 = sin(in.worldPos.x * 2.6 + t * 2.5) * cos(in.worldPos.z * 2.2 - t * 2.1);
    let w2 = cos(in.worldPos.x * 4.1 - t * 3.1 + in.worldPos.z * 3.7);
    let nWave = normalize(in.normal + vec3<f32>((w1 + w2 * 0.5) * 0.12, 0.0, (w2 - w1 * 0.5) * 0.12));

    let fresnel = clamp(0.14 + 0.86 * pow(1.0 - max(dot(viewDir, nWave), 0.0), 3.6), 0.0, 0.90);
    let waterBase = texCol.rgb * (hemiAmbient + sunColor * max(dot(nWave, sunDir), 0.0) * 0.52 * day * shadowFactor + pointLight * 1.0);
    let reflCol = mix(u.skyHorizon.rgb, u.skyZenith.rgb, 0.52) * (0.72 + 0.22 * day);

    let rawHalf = sunDir + viewDir;
    let halfLen = length(rawHalf);
    let halfVec = select(vec3<f32>(0.0, 1.0, 0.0), rawHalf / halfLen, halfLen > 0.001);
    let sunSpec = pow(max(dot(nWave, halfVec), 0.0), 96.0) * 1.45 * day * shadowFactor;

    lit = mix(waterBase, reflCol, fresnel * 0.62) + sunColor * sunSpec + pointLight * 0.55;
    outAlpha = clamp(mix(0.64, 0.93, fresnel), 0.56, 0.94);
  } else {
    let direct = sunColor * ndl * 0.68 * day * shadowFactor;
    let totalLight = (hemiAmbient + direct) * faceShade * in.ao + pointLight * 1.2 * (0.45 + 0.55 * in.ao);
    lit = texCol.rgb * totalLight;
  }

  // Subtle animated underwater caustic light shimmer on submerged surfaces
  if (u.highlightPos.w > 0.5 && !isEmissive) {
    let c1 = sin(in.worldPos.x * 2.5 + t * 2.4) * cos(in.worldPos.z * 2.5 - t * 2.0);
    let caustic = smoothstep(0.35, 0.95, c1) * 0.22 * day;
    lit += vec3<f32>(0.35, 0.78, 1.0) * caustic;
  }

  // Distance atmospheric fog (reusing precomputed dist above!)
  var fogColor = u.skyHorizon.rgb;
  var fogStart = u.skyZenith.w;
  var fogEnd = u.skyHorizon.w;

  if (u.highlightPos.w > 0.5) {
    fogColor = vec3<f32>(0.05, 0.28, 0.50);
    fogStart = 1.5;
    fogEnd = 24.0;
  }

  let fogFactor = clamp((dist - fogStart) / max(fogEnd - fogStart, 1.0), 0.0, 1.0);
  let fogged = mix(lit, fogColor, fogFactor * fogFactor);

  // ACES Filmic tone mapping with balanced exposure (crisp daytime, cozy glowing nights)
  let finalRgb = acesToneMap(fogged * 0.88);
  return vec4<f32>(finalRgb, outAlpha);
}
`;

// Ultra-Fast Dedicated Water Shader:
// - ZERO discard -> enables 100% GPU Hardware Early-Z culling with front-to-back depthWrite!
// - 1-tap hardware bilinear PCF shadow (5x less shadow bandwidth, identical look on rippling water)
// - Algebraic Fresnel & Sun Specular (ZERO pow() transcendental instructions!)
export const WATER_SHADER = /* wgsl */ `
${UNIFORM_STRUCT}
${LIGHT_STRUCT_AND_HELPERS}

@group(0) @binding(1) var atlasTex: texture_2d<f32>;
@group(0) @binding(2) var atlasSampler: sampler;
@group(0) @binding(3) var<uniform> lightData: LightData;
@group(0) @binding(4) var shadowMap: texture_depth_2d;
@group(0) @binding(5) var shadowSampler: sampler_comparison;

struct WaterIn {
  @location(0) pos: vec3<f32>,
  @location(1) normal: vec3<f32>,
  @location(2) uv: vec2<f32>,
  @location(3) ao: f32,
  @location(4) flags: f32,
};

struct WaterOut {
  @builtin(position) clipPos: vec4<f32>,
  @location(0) worldPos: vec3<f32>,
  @location(1) normal: vec3<f32>,
  @location(2) uv: vec2<f32>,
};

@vertex
fn vs_main(in: WaterIn) -> WaterOut {
  var wp = in.pos;
  let t = u.cameraPos.w;
  // Crack-free synchronized wave on BOTH top surface and upper edges of exposed water side faces
  let fy = fract(wp.y);
  if (fy > 0.05 && fy < 0.95) {
    wp.y += sin(wp.x * 0.9 + t * 2.2) * 0.022 + cos(wp.z * 0.85 + t * 1.9) * 0.018;
  }
  var out: WaterOut;
  out.clipPos = u.viewProj * vec4<f32>(wp, 1.0);
  out.worldPos = wp;
  out.normal = in.normal;
  out.uv = in.uv;
  return out;
}

fn sampleWaterShadow(worldPos: vec3<f32>, normal: vec3<f32>) -> f32 {
  let lightClip = u.lightViewProj * vec4<f32>(worldPos + normal * 0.06, 1.0);
  let ndc = lightClip.xyz / lightClip.w;
  let uv = vec2<f32>(ndc.x * 0.5 + 0.5, 0.5 - ndc.y * 0.5);
  let depth = ndc.z - 0.0008;
  let inBounds = uv.x >= 0.01 && uv.x <= 0.99 && uv.y >= 0.01 && uv.y <= 0.99 && depth > 0.0 && depth < 1.0;
  let s = textureSampleCompare(shadowMap, shadowSampler, clamp(uv, vec2<f32>(0.001), vec2<f32>(0.999)), clamp(depth, 0.0, 1.0));
  return select(1.0, s, inBounds);
}

@fragment
fn fs_main(in: WaterOut) -> @location(0) vec4<f32> {
  // Uniform control flow: skip shadow lookup completely at night
  var shadow = 1.0;
  if (u.sunDir.y > 0.04) {
    shadow = sampleWaterShadow(in.worldPos, in.normal);
  }

  // Water tile is index 10 (col 10, row 0) in 16x16 atlas
  let localUV = fract(in.uv);
  let sampleUV = vec2<f32>(
    (10.0 / 16.0) + 0.0006 + localUV.x * (1.0 / 16.0 - 0.0012),
    0.0006 + localUV.y * (1.0 / 16.0 - 0.0012)
  );
  let texCol = textureSample(atlasTex, atlasSampler, sampleUV);

  let sunDir = u.sunDir.xyz;
  let day = u.sunDir.w;
  let toCam = u.cameraPos.xyz - in.worldPos;
  let dist = length(toCam);
  let viewDir = toCam / max(dist, 0.001);
  let t = u.cameraPos.w;

  let w1 = sin(in.worldPos.x * 2.6 + t * 2.5) * cos(in.worldPos.z * 2.2 - t * 2.1);
  let w2 = cos(in.worldPos.x * 4.1 - t * 3.1 + in.worldPos.z * 3.7);
  let nWave = normalize(in.normal + vec3<f32>((w1 + w2 * 0.5) * 0.12, 0.0, (w2 - w1 * 0.5) * 0.12));

  // Algebraic Fresnel (zero pow!)
  let ndv = 1.0 - max(dot(viewDir, nWave), 0.0);
  let ndv2 = ndv * ndv;
  let fresnel = clamp(0.14 + 0.86 * (ndv2 * ndv2), 0.0, 0.90);

  let sunsetWarmth = smoothstep(0.02, 0.32, sunDir.y);
  let sunColor = mix(vec3<f32>(1.05, 0.54, 0.24), vec3<f32>(0.92, 0.88, 0.80), sunsetWarmth);
  let skyAmbient = mix(vec3<f32>(0.11, 0.15, 0.27), vec3<f32>(0.34, 0.42, 0.54), day);
  let bounceAmbient = mix(vec3<f32>(0.05, 0.07, 0.11), vec3<f32>(0.18, 0.22, 0.18), day);
  let hemiAmbient = mix(bounceAmbient, skyAmbient, in.normal.y * 0.5 + 0.5);
  let shadowFactor = mix(1.0, shadow, smoothstep(0.05, 0.22, sunDir.y));

  // Water only needs the closest 4 point lights (already sorted by distance) -> 3x-8x faster fragment shading!
  var pointLight = vec3<f32>(0.0);
  let wLightCount = min(u32(lightData.lightInfo.x), 4u);
  for (var i = 0u; i < wLightCount; i = i + 1u) {
    let lp = lightData.positions[i];
    let toLight = lp.xyz - in.worldPos;
    let dist2 = dot(toLight, toLight);
    let r2 = lp.w * lp.w;
    if (dist2 < r2) {
      let lc = lightData.colors[i];
      let d = sqrt(dist2);
      let att = 1.0 - d / max(lp.w, 0.001);
      pointLight += lc.rgb * lc.w * ((att * att) / (1.0 + dist2 * 0.045));
    }
  }

  let waterBase = texCol.rgb * (hemiAmbient + sunColor * max(dot(nWave, sunDir), 0.0) * 0.52 * day * shadowFactor + pointLight);
  let reflCol = mix(u.skyHorizon.rgb, u.skyZenith.rgb, 0.52) * (0.72 + 0.22 * day);

  // Algebraic sun specular (nh^64 without pow!) with NaN-safe halfVec
  let rawHalf = sunDir + viewDir;
  let halfLen = length(rawHalf);
  let halfVec = select(vec3<f32>(0.0, 1.0, 0.0), rawHalf / halfLen, halfLen > 0.001);
  let nh = max(dot(nWave, halfVec), 0.0);
  let nh2 = nh * nh;
  let nh4 = nh2 * nh2;
  let nh8 = nh4 * nh4;
  let nh16 = nh8 * nh8;
  let nh64 = nh16 * nh16 * nh16 * nh16;
  let sunSpec = nh64 * 1.45 * day * shadowFactor;

  var lit = mix(waterBase, reflCol, fresnel * 0.62) + sunColor * sunSpec + pointLight * 0.55;
  let outAlpha = clamp(mix(0.64, 0.93, fresnel), 0.56, 0.94);

  var fogColor = u.skyHorizon.rgb;
  var fogStart = u.skyZenith.w;
  var fogEnd = u.skyHorizon.w;
  if (u.highlightPos.w > 0.5) {
    fogColor = vec3<f32>(0.05, 0.28, 0.50);
    fogStart = 1.5;
    fogEnd = 24.0;
  }
  let fogFactor = clamp((dist - fogStart) / max(fogEnd - fogStart, 1.0), 0.0, 1.0);
  let fogged = mix(lit, fogColor, fogFactor * fogFactor);
  return vec4<f32>(acesToneMap(fogged * 0.88), outAlpha);
}
`;

export const HIGHLIGHT_SHADER = /* wgsl */ `
${UNIFORM_STRUCT}

@vertex
fn vs_main(@location(0) pos: vec3<f32>) -> @builtin(position) vec4<f32> {
  let wp = pos + u.highlightPos.xyz;
  return u.viewProj * vec4<f32>(wp, 1.0);
}

@fragment
fn fs_main() -> @location(0) vec4<f32> {
  let pulse = 0.65 + 0.35 * sin(u.cameraPos.w * 5.0);
  return vec4<f32>(0.95, 0.98, 1.0, 0.55 + 0.35 * pulse);
}
`;

export const VIEWMODEL_SHADER = /* wgsl */ `
struct HandUniforms {
  mvp: mat4x4<f32>,
  params: vec4<f32>, // x = dayFactor, y = underwater, z = time, w = heldTorchGlow
};
@group(0) @binding(0) var<uniform> hu: HandUniforms;
@group(0) @binding(1) var atlasTex: texture_2d<f32>;
@group(0) @binding(2) var atlasSampler: sampler;

struct HandIn {
  @location(0) pos: vec3<f32>,
  @location(1) normal: vec3<f32>,
  @location(2) uv: vec2<f32>,
  @location(3) ao: f32,
  @location(4) flags: f32,
};

struct HandOut {
  @builtin(position) clipPos: vec4<f32>,
  @location(0) normal: vec3<f32>,
  @location(1) uv: vec2<f32>,
  @location(2) flags: f32,
};

fn acesHand(x: vec3<f32>) -> vec3<f32> {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), vec3<f32>(0.0), vec3<f32>(1.0));
}

@vertex
fn vs_main(in: HandIn) -> HandOut {
  var out: HandOut;
  out.clipPos = hu.mvp * vec4<f32>(in.pos, 1.0);
  out.normal = in.normal;
  out.uv = in.uv;
  out.flags = in.flags;
  return out;
}

@fragment
fn fs_main(in: HandOut) -> @location(0) vec4<f32> {
  let texCol = textureSample(atlasTex, atlasSampler, in.uv);
  if (texCol.a < 0.05) {
    discard;
  }

  let day = hu.params.x;
  let t = hu.params.z;
  let torchGlow = hu.params.w;

  var faceShade = 0.84;
  if (in.normal.y > 0.5) {
    faceShade = 1.0;
  } else if (in.normal.y < -0.5) {
    faceShade = 0.62;
  } else if (abs(in.normal.x) > 0.5) {
    faceShade = 0.88;
  } else {
    faceShade = 0.76;
  }

  var rgb: vec3<f32>;
  if (in.flags > 0.5) {
    let flicker = 1.0 + 0.12 * sin(t * 14.0);
    rgb = texCol.rgb * 1.65 * flicker;
  } else {
    let baseLight = mix(vec3<f32>(0.24, 0.30, 0.48), vec3<f32>(0.88, 0.86, 0.82), day);
    let warmHand = vec3<f32>(1.0, 0.66, 0.30) * torchGlow * (0.75 + 0.08 * sin(t * 13.0));
    rgb = texCol.rgb * (baseLight + warmHand) * faceShade;
  }

  if (hu.params.y > 0.5) {
    rgb = mix(rgb, vec3<f32>(0.10, 0.38, 0.64), 0.38);
  }

  return vec4<f32>(acesHand(rgb * 0.90), texCol.a);
}
`;

export const ENTITY_SHADER = /* wgsl */ `
${UNIFORM_STRUCT}
${LIGHT_STRUCT_AND_HELPERS}

@group(0) @binding(1) var<uniform> lightData: LightData;
@group(0) @binding(2) var shadowMap: texture_depth_2d;
@group(0) @binding(3) var shadowSampler: sampler_comparison;

struct EntityIn {
  @location(0) pos: vec3<f32>,
  @location(1) normal: vec3<f32>,
  @location(2) color: vec3<f32>,
};

struct EntityOut {
  @builtin(position) clipPos: vec4<f32>,
  @location(0) worldPos: vec3<f32>,
  @location(1) normal: vec3<f32>,
  @location(2) color: vec3<f32>,
};

@vertex
fn vs_main(in: EntityIn) -> EntityOut {
  var out: EntityOut;
  out.clipPos = u.viewProj * vec4<f32>(in.pos, 1.0);
  out.worldPos = in.pos;
  out.normal = in.normal;
  out.color = in.color;
  return out;
}

fn sampleEntityShadow(worldPos: vec3<f32>, normal: vec3<f32>) -> f32 {
  let lightClip = u.lightViewProj * vec4<f32>(worldPos + normal * 0.05, 1.0);
  let ndc = lightClip.xyz / lightClip.w;
  let uv = vec2<f32>(ndc.x * 0.5 + 0.5, 0.5 - ndc.y * 0.5);
  let depth = ndc.z - 0.001;
  let inBounds = uv.x >= 0.01 && uv.x <= 0.99 && uv.y >= 0.01 && uv.y <= 0.99 && depth > 0.0 && depth < 1.0;
  let s = textureSampleCompare(shadowMap, shadowSampler, clamp(uv, vec2<f32>(0.001), vec2<f32>(0.999)), clamp(depth, 0.0, 1.0));
  return select(1.0, s, inBounds);
}

@fragment
fn fs_main(in: EntityOut) -> @location(0) vec4<f32> {
  let n = normalize(in.normal);
  var shadow = 1.0;
  if (u.sunDir.y > 0.04) {
    shadow = sampleEntityShadow(in.worldPos, n);
  }
  let sunDir = u.sunDir.xyz;
  let day = u.sunDir.w;
  let ndl = max(dot(n, sunDir), 0.0);

  let sunColor = mix(vec3<f32>(1.05, 0.54, 0.24), vec3<f32>(0.92, 0.88, 0.80), smoothstep(0.02, 0.32, sunDir.y));
  let ambientColor = mix(vec3<f32>(0.14, 0.18, 0.30), vec3<f32>(0.36, 0.44, 0.54), day);
  let shadowFactor = mix(1.0, shadow, smoothstep(0.05, 0.22, sunDir.y));
  let pointLight = calcPointLights(in.worldPos, n, lightData);

  let lit = in.color * (ambientColor + sunColor * ndl * 0.68 * day * shadowFactor + pointLight * 1.2);

  let dist = length(in.worldPos - u.cameraPos.xyz);
  var fogColor = u.skyHorizon.rgb;
  var fogStart = u.skyZenith.w;
  var fogEnd = u.skyHorizon.w;
  if (u.highlightPos.w > 0.5) {
    fogColor = vec3<f32>(0.05, 0.28, 0.50);
    fogStart = 1.5;
    fogEnd = 24.0;
  }
  let fogFactor = clamp((dist - fogStart) / max(fogEnd - fogStart, 1.0), 0.0, 1.0);
  let fogged = mix(lit, fogColor, fogFactor * fogFactor);
  return vec4<f32>(acesToneMap(fogged * 0.88), 1.0);
}
`;
