/**
 * WebGL backend of the particle pool, built on a GLSL shader material; created by `VFXParticlesCore` when the
 * renderer is the classic WebGL one.
 *
 * @gotcha Soft particles (softness) and lit particles are not supported: they are ignored with a one-time warning.
 * @see VFXParticlesWebGPU - the WebGPU twin, which supports softness and lit particles but ignores `ShadingHooks`.
 *
 * @remarks
 * Position, easing, collision, billboarding and sprite-sheet UVs are computed in the vertex shader from the
 * per-instance attributes and the time uniform. `ShadingHooks` snippets are spliced into both shaders. Uniforms are
 * refreshed from the settings every update; the material is rebuilt only when the base class says so.
 *
 * @module
 */

import * as THREE from 'three';

import { logger } from '../../utils/Logger.js';
import { COLOR_RAMP_GLSL, packColorRamp } from '../colorRamp.js';
import { PLANE_COLLISION_GLSL, VFX_EXTRA_PLANE_ATLAS_WIDTH, vfxCollisionGpuEnabled } from '../planeCollision.js';
import { AppearanceMode, easeFunctionList, RenderModeEnum } from '../types.js';

import { glslEasings } from './VFXGLSLEasings.js';
import { VFXParticlesShared } from './VFXParticlesShared.js';
import { SPRITE_SHEET_GLSL, spriteSheetFlipYUniform } from './VFXSpriteSheet.js';

type VFXShaderUniforms = {
  alphaMap: { value: THREE.Texture | null };
  uAppearanceMode: { value: number };
  uEasingFunction: { value: number };
  uFadeAlpha: { value: THREE.Vector2 };
  uFadeSize: { value: THREE.Vector2 };
  uGravity: { value: THREE.Vector3 };
  uCollisionMode: { value: number };
  uCollisionRestitution: { value: number };
  uCollisionRestitutionVariance: { value: number };
  uCollisionFriction: { value: number };
  uCollisionKill: { value: number };
  uCollisionMaxBounces: { value: number };
  uExtraCollisionPlanes: { value: THREE.Texture | null };
  uExtraCollisionAtlasSize: { value: THREE.Vector2 };
  uIntensity: { value: number };
  uOpacity: { value: number };
  uStretchScale: { value: number };
  uTime: { value: number };
  uSpriteGrid: { value: THREE.Vector2 };
  uSpriteMode: { value: number };
  uSpriteCycles: { value: number };
  uSpriteFps: { value: number };
  uSpriteRandomStart: { value: number };
  uSpriteFlipY: { value: number };
  uSpriteStartFrame: { value: number };
  uSpriteEndFrame: { value: number };
  uColorRampCount: { value: number };
  uColorRampTimes: { value: number[] };
  uColorRampColors: { value: THREE.Vector3[] };
};

function buildDefines(renderMode: string, alphaMap?: THREE.Texture, premultipliedAlpha?: boolean): Record<string, number> {
  const defines: Record<string, number> = {
    BILLBOARD_MODE: renderMode === RenderModeEnum.Billboard ? 1 : 0,
    Z_BILLBOARD_MODE: renderMode === RenderModeEnum.ZBillboard ? 1 : 0,
    MESH_MODE: renderMode === RenderModeEnum.Mesh ? 1 : 0,
    STRETCH_BILLBOARD_MODE: renderMode === RenderModeEnum.StretchBillboard ? 1 : 0,
    PREMULTIPLIED_ALPHA: premultipliedAlpha ? 1 : 0,
  };

  if (alphaMap) {
    defines.USE_ALPHAMAP = 1;
  }

  return defines;
}

export class VFXParticlesWebGL extends VFXParticlesShared<THREE.ShaderMaterial> {
  private warnedSoftness = false;
  private warnedLit = false;

  /** Classic WebGL has no viewport depth copy or lit node path: log once per pool. */
  private warnUnsupportedFeatures(): void {
    if (this.settings.softness > 0 && !this.warnedSoftness) {
      this.warnedSoftness = true;
      logger.warn(`[VFX] "${this.name}": soft particles need the WebGPURenderer; softness is ignored on the classic WebGL renderer.`);
    }
    if (this.settings.unlit === false && !this.warnedLit) {
      this.warnedLit = true;
      logger.warn(`[VFX] "${this.name}": lit particles (unlit: false) need the WebGPURenderer; drawing unlit on the classic WebGL renderer.`);
    }
  }

  protected override createMaterial(): THREE.ShaderMaterial {
    this.warnUnsupportedFeatures();
    const packedRamp = packColorRamp(this.settings.colorRamp);
    const material = new THREE.ShaderMaterial({
      defines: buildDefines(this.settings.renderMode, this.alphaMap, this.settings.premultipliedAlpha),
      fog: this.settings.fog,
      fragmentShader: /* glsl */`
uniform float uIntensity;
uniform float uOpacity;
uniform vec2 uFadeAlpha;
uniform sampler2D alphaMap;
uniform int uAppearanceMode;
uniform int uColorRampCount;
uniform float uColorRampTimes[8];
uniform vec3 uColorRampColors[8];

${this.settings.shadingHooks.customUniforms ?? ''}

#include <fog_pars_fragment>

varying vec3 vColor;
varying vec3 vColorEnd;
varying float vProgress;
varying vec2 vUv;

${this.settings.shadingHooks.customVaryings ?? ''}

${COLOR_RAMP_GLSL}

${this.settings.shadingHooks.fragmentBeforeMain ?? ''}

void main() {
  if (vProgress < 0.0 || vProgress > 1.0) {
    discard;
  }

  vec3 rampColor = vfxSampleColorRamp(
    vProgress,
    uColorRampCount,
    uColorRampTimes,
    uColorRampColors,
    vColor,
    vColorEnd
  );
  vec3 finalColor = rampColor * uIntensity;
  float alpha = smoothstep(0.0, uFadeAlpha.x, vProgress) * smoothstep(1.01, uFadeAlpha.y, vProgress) * uOpacity;

#ifdef USE_ALPHAMAP
  vec4 texSample = texture2D(alphaMap, vUv);
  finalColor = finalColor * texSample.rgb;
  alpha = texSample.a * alpha;
#else
  if (uAppearanceMode == ${AppearanceMode.Circular}) {
    if (distance(vUv, vec2(0.5, 0.5)) > 0.5) {
      discard;
    }
  }
#endif

  ${this.settings.shadingHooks.fragmentBeforeOutput ?? ''}
  gl_FragColor = vec4(finalColor, alpha);
  #include <fog_fragment>
#ifdef PREMULTIPLIED_ALPHA
  gl_FragColor.rgb *= gl_FragColor.a;
#endif
}
`,
      uniforms: THREE.UniformsUtils.merge([
        {
          alphaMap: { value: this.alphaMap ?? null },
          uAppearanceMode: { value: this.settings.appearance },
          uEasingFunction: { value: easeFunctionList.indexOf(this.settings.easeFunction) },
          uFadeAlpha: { value: new THREE.Vector2(...this.settings.fadeAlpha) },
          uFadeSize: { value: new THREE.Vector2(...this.settings.fadeSize) },
          uGravity: { value: new THREE.Vector3(...this.settings.gravity) },
          uCollisionMode: { value: vfxCollisionGpuEnabled(this.settings.collision) ? 1 : 0 },
          uCollisionRestitution: { value: this.settings.collision.restitution },
          uCollisionRestitutionVariance: { value: this.settings.collision.restitutionVariance },
          uCollisionFriction: { value: this.settings.collision.friction },
          uCollisionKill: { value: this.settings.collision.killOnCollide ? 1 : 0 },
          uCollisionMaxBounces: { value: this.settings.collision.maxBounces },
          uExtraCollisionPlanes: { value: this.extraCollisionTexture },
          uExtraCollisionAtlasSize: {
            value: new THREE.Vector2(VFX_EXTRA_PLANE_ATLAS_WIDTH, Math.max(1, this.settings.nbParticles)),
          },
          uIntensity: { value: this.settings.intensity },
          uOpacity: { value: this.settings.opacity },
          uStretchScale: { value: this.settings.stretchScale },
          uTime: { value: 0 },
          uSpriteGrid: { value: new THREE.Vector2(this.settings.spriteSheetColumns, this.settings.spriteSheetRows) },
          uSpriteMode: { value: this.settings.spriteSheetMode },
          uSpriteCycles: { value: this.settings.spriteSheetCycles },
          uSpriteFps: { value: this.settings.spriteSheetFps },
          uSpriteRandomStart: { value: this.settings.spriteSheetRandomStart ? 1 : 0 },
          uSpriteFlipY: { value: spriteSheetFlipYUniform(this.alphaMap) },
          uSpriteStartFrame: { value: this.settings.spriteSheetStartFrame },
          uSpriteEndFrame: { value: this.settings.spriteSheetEndFrame },
          uColorRampCount: { value: packedRamp.count },
          uColorRampTimes: { value: packedRamp.times.slice() },
          uColorRampColors: { value: packedRamp.colors.map((c) => c.clone()) },
        } satisfies VFXShaderUniforms,
        THREE.UniformsLib.fog,
      ]),
      vertexShader: /* glsl */`
${glslEasings}
${SPRITE_SHEET_GLSL}
${PLANE_COLLISION_GLSL}

vec3 rotateXYZ(vec3 point, vec3 rotation) {
  float cx = cos(rotation.x);
  float sx = sin(rotation.x);
  float cy = cos(rotation.y);
  float sy = sin(rotation.y);
  float cz = cos(rotation.z);
  float sz = sin(rotation.z);

  vec3 rotatedY = vec3(
    point.x,
    point.y * cx - point.z * sx,
    point.y * sx + point.z * cx
  );
  vec3 rotatedZ = vec3(
    rotatedY.x * cy + rotatedY.z * sy,
    rotatedY.y,
    -rotatedY.x * sy + rotatedY.z * cy
  );

  return vec3(
    rotatedZ.x * cz - rotatedZ.y * sz,
    rotatedZ.x * sz + rotatedZ.y * cz,
    rotatedZ.z
  );
}

vec3 safeNormalize(vec3 value, vec3 fallbackValue) {
  float len = length(value);
  if (len < 0.00001) {
    return fallbackValue;
  }
  return value / len;
}

uniform float uTime;
uniform vec2 uFadeSize;
uniform vec3 uGravity;
uniform float uCollisionMode;
uniform float uCollisionRestitution;
uniform float uCollisionRestitutionVariance;
uniform float uCollisionFriction;
uniform float uCollisionKill;
uniform float uCollisionMaxBounces;
uniform float uStretchScale;
uniform int uEasingFunction;
uniform vec2 uSpriteGrid;
uniform int uSpriteMode;
uniform float uSpriteCycles;
uniform float uSpriteFps;
uniform float uSpriteRandomStart;
uniform float uSpriteFlipY;
uniform float uSpriteStartFrame;
uniform float uSpriteEndFrame;

${this.settings.shadingHooks.customUniforms ?? ''}

#include <fog_pars_vertex>

varying vec2 vUv;
varying vec3 vColor;
varying vec3 vColorEnd;
varying float vProgress;

${this.settings.shadingHooks.customVaryings ?? ''}

attribute float instanceSpeed;
attribute vec3 instanceColor;
attribute vec3 instanceColorEnd;
attribute vec3 instanceDirection;
attribute vec2 instanceLifetime;
attribute vec3 instancePosition;
attribute vec3 instanceRotation;
attribute vec3 instanceRotationSpeed;
attribute vec4 instanceCollisionPlane;
attribute float instanceExtraPlaneCount;
attribute vec3 instanceScale;

${this.settings.shadingHooks.vertexBeforeMain ?? ''}

void main() {
  float startTime = instanceLifetime.x;
  float duration = instanceLifetime.y;
  float age = instanceSpeed < 0.0
    ? duration - (uTime - startTime)
    : uTime - startTime;

  float rawProgress = age / duration;
  float clampedProgress = clamp(rawProgress, 0.0, 1.0);
  bool invalid = rawProgress < 0.0 || rawProgress >= 1.0;
  float easedProgress = applyEasing(clampedProgress, uEasingFunction);
  vProgress = invalid ? rawProgress : easedProgress;

  if (invalid) {
    gl_Position = vec4(9999.0, 9999.0, 9999.0, 1.0);
    return;
  }

  float scaleFade = smoothstep(0.0, uFadeSize.x, vProgress) * smoothstep(1.01, uFadeSize.y, vProgress);
  vec3 normalizedDirection = length(instanceDirection) > 0.0 ? normalize(instanceDirection) : vec3(0.0);
  vec3 launchVelocity = normalizedDirection * instanceSpeed;
  vec3 worldBase;
  vec3 worldVelocity;
  // The analytic solver integrates physical time, so travel drops the easing curve
  // while collision is on. Easing still drives the fade/size curves through vProgress.
  if (uCollisionMode > 0.5) {
    float collisionDead = 0.0;
    worldBase = instancePosition;
    worldVelocity = launchVelocity;
    // Per-particle bounce jitter; offset the sprite seed so frames and bounces decorrelate.
    float bounceRandom = vfxHash11(instanceLifetime.x + instancePosition.x + 7.31);
    float collisionRestitution = max(
      0.0,
      uCollisionRestitution * (1.0 - uCollisionRestitutionVariance * bounceRandom)
    );
    vfxCollidePlane(
      instancePosition,
      launchVelocity,
      uGravity,
      age,
      instanceCollisionPlane.xyz,
      instanceCollisionPlane.w,
      collisionRestitution,
      uCollisionFriction,
      uCollisionKill,
      uCollisionMaxBounces,
      instanceExtraPlaneCount,
      gl_InstanceID,
      worldBase,
      worldVelocity,
      collisionDead
    );
    if (collisionDead > 0.5) {
      vProgress = -1.0;
      gl_Position = vec4(9999.0, 9999.0, 9999.0, 1.0);
      return;
    }
  } else {
    vec3 gravityForce = 0.5 * uGravity * (age * age);
    float easedAge = vProgress * duration;
    vec3 offset = normalizedDirection * easedAge * instanceSpeed + gravityForce;
    worldBase = instancePosition + offset;
    worldVelocity = launchVelocity + uGravity * age;
  }
  vec3 dynRotation = instanceRotation + instanceRotationSpeed * age;
  vec3 worldPos;

#if BILLBOARD_MODE || Z_BILLBOARD_MODE
#if Z_BILLBOARD_MODE
  vec3 localY = vec3(0.0, 1.0, 0.0);
  vec3 toCamera = cameraPosition - worldBase;
  vec3 localZ = safeNormalize(vec3(toCamera.x, 0.0, toCamera.z), vec3(0.0, 0.0, 1.0));
  vec3 localX = safeNormalize(cross(localY, localZ), vec3(1.0, 0.0, 0.0));
#else
  vec3 localZ = safeNormalize(cameraPosition - worldBase, vec3(0.0, 0.0, 1.0));
  vec3 localX = safeNormalize(cross(vec3(0.0, 1.0, 0.0), localZ), vec3(1.0, 0.0, 0.0));
  vec3 localY = cross(localZ, localX);
#endif

  float spin = dynRotation.z;
  float c = cos(spin);
  float s = sin(spin);
  vec2 scaled = vec2(
    position.x * instanceScale.x * scaleFade,
    position.y * instanceScale.y * scaleFade
  );
  vec2 spun = vec2(
    c * scaled.x - s * scaled.y,
    s * scaled.x + c * scaled.y
  );

  worldPos = worldBase + localX * spun.x + localY * spun.y;
#elif STRETCH_BILLBOARD_MODE
  float currentSpeed = length(worldVelocity);
  vec3 eyeVector = safeNormalize(cameraPosition - worldBase, vec3(0.0, 0.0, 1.0));
  vec3 tangent = safeNormalize(worldVelocity, vec3(0.0, 1.0, 0.0));
  vec3 projectedTangent = tangent - dot(tangent, eyeVector) * eyeVector;
  vec3 particlePlaneUp = length(projectedTangent) < 0.001
    ? tangent
    : normalize(projectedTangent);
  vec3 particlePlaneRight = safeNormalize(cross(particlePlaneUp, eyeVector), vec3(1.0, 0.0, 0.0));

  float width = instanceScale.x * scaleFade;
  float lengthScale = instanceScale.y * scaleFade * (1.0 + currentSpeed * uStretchScale);
  float spin = dynRotation.z;
  float c = cos(spin);
  float s = sin(spin);
  vec2 localSpun = vec2(
    c * position.x - s * position.y,
    s * position.x + c * position.y
  );

  worldPos = worldBase +
    particlePlaneRight * localSpun.x * width +
    particlePlaneUp * localSpun.y * lengthScale;
#else
  vec3 localScaled = vec3(
    position.x * instanceScale.x * scaleFade,
    position.y * instanceScale.y * scaleFade,
    position.z * instanceScale.z * scaleFade
  );
  vec3 rotated = rotateXYZ(localScaled, dynRotation);
  worldPos = worldBase + rotated;
#endif

  ${this.settings.shadingHooks.vertexBeforeOutput ?? ''}

  vec4 mvPosition = viewMatrix * vec4( worldPos, 1.0 );
  #include <fog_vertex>

  gl_Position = projectionMatrix * mvPosition;
  vUv = vfxSpriteSheetUv(
    uv,
    uSpriteGrid,
    uSpriteMode,
    uSpriteCycles,
    uSpriteFps,
    vProgress,
    age,
    uSpriteRandomStart,
    uSpriteFlipY,
    instanceLifetime.x + instancePosition.x,
    uSpriteStartFrame,
    uSpriteEndFrame
  );
  vColor = instanceColor;
  vColorEnd = instanceColorEnd;
}
`,
    });

    return material;
  }

  protected override updateMaterialUniforms(elapsedTime: number): void {
    const uniforms = this.material.uniforms as VFXShaderUniforms;
    uniforms.uTime.value = elapsedTime;
    uniforms.uIntensity.value = this.settings.intensity;
    uniforms.uOpacity.value = this.settings.opacity;
    uniforms.uStretchScale.value = this.settings.stretchScale;
    uniforms.uFadeSize.value.set(...this.settings.fadeSize);
    uniforms.uFadeAlpha.value.set(...this.settings.fadeAlpha);
    uniforms.uGravity.value.set(...this.settings.gravity);
    uniforms.uCollisionMode.value = vfxCollisionGpuEnabled(this.settings.collision) ? 1 : 0;
    uniforms.uCollisionRestitution.value = this.settings.collision.restitution;
    uniforms.uCollisionRestitutionVariance.value = this.settings.collision.restitutionVariance;
    uniforms.uCollisionFriction.value = this.settings.collision.friction;
    uniforms.uCollisionKill.value = this.settings.collision.killOnCollide ? 1 : 0;
    uniforms.uCollisionMaxBounces.value = this.settings.collision.maxBounces;
    uniforms.uExtraCollisionPlanes.value = this.extraCollisionTexture;
    uniforms.uExtraCollisionAtlasSize.value.set(
      VFX_EXTRA_PLANE_ATLAS_WIDTH,
      Math.max(1, this.settings.nbParticles)
    );
    uniforms.uAppearanceMode.value = this.settings.appearance;
    uniforms.uEasingFunction.value = easeFunctionList.indexOf(this.settings.easeFunction);
    uniforms.uSpriteGrid.value.set(this.settings.spriteSheetColumns, this.settings.spriteSheetRows);
    uniforms.uSpriteMode.value = this.settings.spriteSheetMode;
    uniforms.uSpriteCycles.value = this.settings.spriteSheetCycles;
    uniforms.uSpriteFps.value = this.settings.spriteSheetFps;
    uniforms.uSpriteRandomStart.value = this.settings.spriteSheetRandomStart ? 1 : 0;
    uniforms.uSpriteFlipY.value = spriteSheetFlipYUniform(this.alphaMap);
    uniforms.uSpriteStartFrame.value = this.settings.spriteSheetStartFrame;
    uniforms.uSpriteEndFrame.value = this.settings.spriteSheetEndFrame;
    const packedRamp = packColorRamp(this.settings.colorRamp);
    uniforms.uColorRampCount.value = packedRamp.count;
    for (let i = 0; i < packedRamp.times.length; i++) {
      uniforms.uColorRampTimes.value[i] = packedRamp.times[i];
      uniforms.uColorRampColors.value[i].copy(packedRamp.colors[i]);
    }
  }
}
