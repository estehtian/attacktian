/**
 * WebGPU backend of the particle pool, built from TSL nodes on a node material; created by `VFXParticlesCore` when the
 * renderer is the WebGPU one.
 *
 * @gotcha `ShadingHooks` GLSL snippets are ignored here; only the WebGL backend runs them.
 * @see VFXParticlesWebGL - the WebGL twin; it cannot do soft or lit particles.
 *
 * @remarks
 * Unlit pools use a basic node material with a custom vertex and output node: fog (from the scene the mesh is in,
 * refreshed each update), premultiplied alpha and the soft fade are done by hand. Lit pools (unlit false) use a
 * Lambert node material with a rounded camera-facing normal and a wrap term so sprites read as soft volume; they
 * receive lights but not shadows. Soft particles read the shared viewport depth copy. Collision uniforms exist only
 * while plane collision is enabled; toggling it rebuilds the material. Transparent materials must not set an MRT
 * node: the scene-pass normal output is written by the pipeline.
 *
 * @module
 */

import * as THREE from 'three';
import {
  attribute,
  cameraFar,
  cameraNear,
  cameraPosition,
  cameraProjectionMatrix,
  cameraViewMatrix,
  clamp,
  cross,
  distance,
  exp,
  float,
  instanceIndex,
  int,
  ivec2,
  mix,
  normalize,
  perspectiveDepthToViewZ,
  positionGeometry,
  positionView,
  screenUV,
  select,
  smoothstep,
  texture,
  textureLoad,
  uniform,
  uv,
  varying,
  vec2,
  vec3,
  vec4,
  viewportDepthTexture,
} from 'three/tsl';
import { MeshBasicNodeMaterial, MeshLambertNodeMaterial, type Node, type TextureNode } from 'three/webgpu';

import { packColorRamp, tslSampleColorRamp } from '../colorRamp.js';
import { applyEasing } from '../easings.js';
import { tslCollidePlane, VFX_COLLISION_MAX_EXTRA_PLANES, VFX_EXTRA_PLANE_TEXELS, vfxCollisionGpuEnabled } from '../planeCollision.js';
import { AppearanceMode, easeFunctionList, RenderModeEnum } from '../types.js';

import { VFXParticlesShared } from './VFXParticlesShared.js';
import { spriteSheetFlipYUniform, spriteSheetUv, tslHash11 } from './VFXSpriteSheet.js';

function rotateXYZ(point: Node<'vec3'>, rotation: Node<'vec3'>): Node<'vec3'> {
  const cx = rotation.x.cos();
  const sx = rotation.x.sin();
  const cy = rotation.y.cos();
  const sy = rotation.y.sin();
  const cz = rotation.z.cos();
  const sz = rotation.z.sin();

  const rotatedX = point;
  const rotatedY = vec3(
    rotatedX.x,
    rotatedX.y.mul(cx).sub(rotatedX.z.mul(sx)),
    rotatedX.y.mul(sx).add(rotatedX.z.mul(cx))
  );
  const rotatedZ = vec3(
    rotatedY.x.mul(cy).add(rotatedY.z.mul(sy)),
    rotatedY.y,
    rotatedY.x.negate().mul(sy).add(rotatedY.z.mul(cy))
  );

  return vec3(
    rotatedZ.x.mul(cz).sub(rotatedZ.y.mul(sz)),
    rotatedZ.x.mul(sz).add(rotatedZ.y.mul(cz)),
    rotatedZ.z
  );
}

type VFXNodeMaterial = MeshBasicNodeMaterial | MeshLambertNodeMaterial;

/**
 * Makes `material` skip three's instancing step when it builds positions. Particles are placed in world space from
 * their own attributes and the mesh's instance matrices stay identity, so the step only adds the instance matrix as
 * four more vertex inputs, which with the particle attributes passes WebGL2's limit of 16 and fails to link.
 * Exported for tests.
 * @internal
 */
export function withoutInstanceMatrix<M extends VFXNodeMaterial>(material: M): M {
  const setupPosition = Object.getPrototypeOf(material).setupPosition as M['setupPosition'];
  material.setupPosition = function (this: M, builder) {
    const object = builder.object as { isInstancedMesh?: boolean };
    const isInstancedMesh = object.isInstancedMesh;
    object.isInstancedMesh = false;
    try {
      return setupPosition.call(this, builder);
    } finally {
      object.isInstancedMesh = isInstancedMesh;
    }
  };
  return material;
}

/** Share of a lit particle's albedo added unlit (approximate wrap lighting). */
const LIT_PARTICLE_WRAP = 0.22;

/**
 * Soft-particle fade: 0 where the sprite touches the opaque scene behind it, 1 once it is
 * `softness` metres in front. Reads the shared viewport depth copy (as water does).
 */
function softParticleFade(particleEye: Node<'float'>, softness: Node<'float'>): Node<'float'> {
  const depth = viewportDepthTexture() as unknown as TextureNode;
  const sceneEye = perspectiveDepthToViewZ(depth.sample(screenUV).x, cameraNear, cameraFar).negate();
  return clamp(sceneEye.sub(particleEye).div(softness.max(1e-4)), 0.0, 1.0) as Node<'float'>;
}

export class VFXParticlesWebGPU extends VFXParticlesShared<VFXNodeMaterial> {
  private uniformNodes?: Record<string, { value: unknown }>;
  private packedRamp: ReturnType<typeof packColorRamp> | null = null;
  private packedRampSource: unknown = null;
  private rampTimeNodes?: Array<{ value: number }>;
  private rampColorNodes?: Array<{ value: THREE.Vector3 }>;

  private hasUniformNodes(): boolean {
    const uniformNodes = this.uniformNodes;
    return Boolean(
      uniformNodes?.uTime &&
      uniformNodes?.uIntensity &&
      uniformNodes?.uStretchScale &&
      uniformNodes?.uFadeSize &&
      uniformNodes?.uFadeAlpha &&
      uniformNodes?.uGravity &&
      uniformNodes?.uAppearanceMode &&
      uniformNodes?.uEasingFunction &&
      uniformNodes?.uSpriteGrid &&
      uniformNodes?.uSpriteMode &&
      uniformNodes?.uSpriteCycles &&
      uniformNodes?.uSpriteFps &&
      uniformNodes?.uSpriteRandomStart &&
      uniformNodes?.uSpriteFlipY &&
      uniformNodes?.uSpriteStartFrame &&
      uniformNodes?.uSpriteEndFrame &&
      uniformNodes?.uColorRampCount &&
      uniformNodes?.uOpacity &&
      uniformNodes?.uSoftness
    );
  }

  protected override createMaterial(): VFXNodeMaterial {
    const lit = this.settings.unlit === false;
    const soft = this.settings.softness > 0;

    const uTime = uniform(0);
    const uOpacity = uniform(this.settings.opacity);
    const uSoftness = uniform(Math.max(this.settings.softness, 1e-4));
    const uIntensity = uniform(this.settings.intensity);
    const uStretchScale = uniform(this.settings.stretchScale);
    const uFadeSize = uniform(new THREE.Vector2(...this.settings.fadeSize));
    const uFadeAlpha = uniform(new THREE.Vector2(...this.settings.fadeAlpha));
    const uGravity = uniform(new THREE.Vector3(...this.settings.gravity));
    const collisionEnabled = vfxCollisionGpuEnabled(this.settings.collision);
    const uCollisionRestitution = collisionEnabled ? uniform(this.settings.collision.restitution) : null;
    const uCollisionRestitutionVariance = collisionEnabled
      ? uniform(this.settings.collision.restitutionVariance)
      : null;
    const uCollisionFriction = collisionEnabled ? uniform(this.settings.collision.friction) : null;
    const uCollisionKill = collisionEnabled ? uniform(this.settings.collision.killOnCollide ? 1 : 0) : null;
    const uCollisionMaxBounces = collisionEnabled ? uniform(this.settings.collision.maxBounces) : null;
    const uAppearanceMode = uniform(this.settings.appearance);
    const uEasingFunction = uniform(easeFunctionList.indexOf(this.settings.easeFunction));
    const uSpriteGrid = uniform(new THREE.Vector2(
      this.settings.spriteSheetColumns,
      this.settings.spriteSheetRows
    ));
    const uSpriteMode = uniform(this.settings.spriteSheetMode);
    const uSpriteCycles = uniform(this.settings.spriteSheetCycles);
    const uSpriteFps = uniform(this.settings.spriteSheetFps);
    const uSpriteRandomStart = uniform(this.settings.spriteSheetRandomStart ? 1 : 0);
    const uSpriteFlipY = uniform(spriteSheetFlipYUniform(this.alphaMap));
    const uSpriteStartFrame = uniform(this.settings.spriteSheetStartFrame);
    const uSpriteEndFrame = uniform(this.settings.spriteSheetEndFrame);
    const packedRamp = packColorRamp(this.settings.colorRamp);
    const uColorRampCount = uniform(packedRamp.count);
    const uRampTimes = packedRamp.times.map((time) => uniform(time));
    const uRampColors = packedRamp.colors.map((color) => uniform(color.clone()));

    /** 0 = none, 1 = linear (THREE.Fog), 2 = exp2 (THREE.FogExp2); matches WebGL fog chunks. */
    const uFogMode = uniform(0);
    const uFogNear = uniform(0.1);
    const uFogFar = uniform(50);
    const uFogDensity = uniform(0.04);
    const uFogColor = uniform(new THREE.Vector3(0.5, 0.5, 0.5));

    this.uniformNodes = {
      uTime,
      uIntensity,
      uStretchScale,
      uFadeSize,
      uFadeAlpha,
      uGravity,
      uAppearanceMode,
      uEasingFunction,
      uSpriteGrid,
      uSpriteMode,
      uSpriteCycles,
      uSpriteFps,
      uSpriteRandomStart,
      uSpriteFlipY,
      uSpriteStartFrame,
      uSpriteEndFrame,
      uColorRampCount,
      uOpacity,
      uSoftness,
      uFogMode,
      uFogNear,
      uFogFar,
      uFogDensity,
      uFogColor,
    };
    if (
      uCollisionRestitution && uCollisionRestitutionVariance
      && uCollisionFriction && uCollisionKill && uCollisionMaxBounces
    ) {
      this.uniformNodes.uCollisionRestitution = uCollisionRestitution;
      this.uniformNodes.uCollisionRestitutionVariance = uCollisionRestitutionVariance;
      this.uniformNodes.uCollisionFriction = uCollisionFriction;
      this.uniformNodes.uCollisionKill = uCollisionKill;
      this.uniformNodes.uCollisionMaxBounces = uCollisionMaxBounces;
    }
    this.rampTimeNodes = uRampTimes;
    this.rampColorNodes = uRampColors;

    const instancePosition = vec3(attribute<'vec3'>('instancePosition', 'vec3'));
    const instanceScale = vec3(attribute<'vec3'>('instanceScale', 'vec3'));
    const instanceRotation = vec3(attribute<'vec3'>('instanceRotation', 'vec3'));
    const instanceSpeed = float(attribute<'float'>('instanceSpeed', 'float'));
    const instanceRotationSpeed = vec3(attribute<'vec3'>('instanceRotationSpeed', 'vec3'));
    const instanceDirection = vec3(attribute<'vec3'>('instanceDirection', 'vec3'));
    const instanceColor = vec3(attribute<'vec3'>('instanceColor', 'vec3'));
    const instanceColorEnd = vec3(attribute<'vec3'>('instanceColorEnd', 'vec3'));
    const instanceLifetime = vec2(attribute<'vec2'>('instanceLifetime', 'vec2'));
    const instanceCollisionPlane = vec4(attribute<'vec4'>('instanceCollisionPlane', 'vec4'));
    const instanceExtraPlaneCount = float(attribute<'float'>('instanceExtraPlaneCount', 'float'));

    const startTime = instanceLifetime.x;
    const duration = instanceLifetime.y;
    const age = select(
      instanceSpeed.lessThan(0.0),
      duration.sub(uTime.sub(startTime)),
      uTime.sub(startTime)
    );

    const rawProgress = age.div(duration);
    const clampedProgress = clamp(rawProgress, 0.0, 1.0);
    const invalid = rawProgress.lessThan(0.0).or(rawProgress.greaterThanEqual(1.0));
    const easedProgress = applyEasing(clampedProgress, uEasingFunction.toInt());
    const vProgress = varying(select(invalid, rawProgress, easedProgress), 'vProgress');

    const scaleFade = smoothstep(0.0, uFadeSize.x, vProgress).mul(
      smoothstep(1.01, uFadeSize.y, vProgress)
    );

    const normalizedDirection = select(
      instanceDirection.length().greaterThan(0.0),
      normalize(instanceDirection),
      vec3(0.0, 0.0, 0.0)
    );

    const gravityForce = vec3(uGravity).mul(0.5).mul(age.mul(age));
    const easedAge = vProgress.mul(duration);
    const launchVelocity = normalizedDirection.mul(instanceSpeed);
    const uncollidedOffset = launchVelocity.mul(easedAge).add(gravityForce);
    const uncollidedBase = instancePosition.add(uncollidedOffset);
    const uncollidedVelocity = launchVelocity.add(vec3(uGravity).mul(age));
    // The analytic solver integrates physical time, so travel drops the easing curve
    // while collision is on. Easing still drives the fade/size curves through vProgress.
    const extraPlanes = [];
    for (let extraIndex = 0; extraIndex < VFX_COLLISION_MAX_EXTRA_PLANES; extraIndex++) {
      const base = extraIndex * VFX_EXTRA_PLANE_TEXELS;
      extraPlanes.push(textureLoad(this.extraCollisionTexture, ivec2(int(base), int(instanceIndex))));
      extraPlanes.push(textureLoad(this.extraCollisionTexture, ivec2(int(base + 1), int(instanceIndex))));
      extraPlanes.push(textureLoad(this.extraCollisionTexture, ivec2(int(base + 2), int(instanceIndex))));
    }
    const collided = collisionEnabled && uCollisionRestitution
      && uCollisionRestitutionVariance && uCollisionFriction && uCollisionKill && uCollisionMaxBounces
      ? tslCollidePlane(
        instancePosition,
        launchVelocity,
        vec3(uGravity),
        age,
        vec3(instanceCollisionPlane.x, instanceCollisionPlane.y, instanceCollisionPlane.z),
        instanceCollisionPlane.w,
        // Per-particle bounce jitter; offset the sprite seed so frames and bounces decorrelate.
        float(uCollisionRestitution)
          .mul(float(1.0).sub(float(uCollisionRestitutionVariance).mul(
            tslHash11(instanceLifetime.x.add(instancePosition.x).add(7.31))
          )))
          .max(0.0),
        uCollisionFriction,
        uCollisionKill,
        uCollisionMaxBounces,
        instanceExtraPlaneCount,
        extraPlanes
      )
      : null;
    // `dead` has to reach the fragment stage as a varying. Reading the collision result
    // there instead would rebuild the whole solver from auto-varied instance attributes.
    const collisionDead = collided
      ? varying(collided.dead, 'vCollisionDead').greaterThan(0.5)
      : null;
    const worldBase = collided ? collided.position : uncollidedBase;
    const worldVelocity = collided ? collided.velocity : uncollidedVelocity;
    const dynRotation = instanceRotation.add(instanceRotationSpeed.mul(age));

    const worldPos = (() => {
      if (this.settings.renderMode === RenderModeEnum.Billboard || this.settings.renderMode === RenderModeEnum.ZBillboard) {
        const worldUp = vec3(0.0, 1.0, 0.0);
        const toCamera = cameraPosition.sub(worldBase);
        const xz = vec3(toCamera.x, float(0.0), toCamera.z);
        const localZ = this.settings.renderMode === RenderModeEnum.ZBillboard
          ? select(xz.length().lessThan(0.00001), vec3(0.0, 0.0, 1.0), normalize(xz))
          : normalize(toCamera);
        const localX = normalize(cross(worldUp, localZ));
        const localY = this.settings.renderMode === RenderModeEnum.ZBillboard
          ? worldUp
          : cross(localZ, localX);

        const spin = dynRotation.z;
        const c = spin.cos();
        const s = spin.sin();
        const scaled = vec2(
          positionGeometry.x.mul(instanceScale.x).mul(scaleFade),
          positionGeometry.y.mul(instanceScale.y).mul(scaleFade)
        );
        const spun = vec2(
          c.mul(scaled.x).sub(s.mul(scaled.y)),
          s.mul(scaled.x).add(c.mul(scaled.y))
        );

        return worldBase.add(localX.mul(spun.x)).add(localY.mul(spun.y));
      }

      if (this.settings.renderMode === RenderModeEnum.StretchBillboard) {
        const currentSpeed = worldVelocity.length();
        const eyeVector = normalize(cameraPosition.sub(worldBase));
        // At rest (the apex of a throw, a collided droplet) the velocity is zero: fall back to up,
        // as the GLSL path's safeNormalize does, instead of producing NaN vertices.
        const tangent = select(currentSpeed.lessThan(0.00001), vec3(0.0, 1.0, 0.0), normalize(worldVelocity));
        const projectedTangent = tangent.sub(tangent.dot(eyeVector).mul(eyeVector));

        const particlePlaneUp = select(
          projectedTangent.length().lessThan(0.001),
          tangent,
          normalize(projectedTangent)
        );
        const particlePlaneRight = normalize(cross(particlePlaneUp, eyeVector));

        const width = instanceScale.x.mul(scaleFade);
        const length = instanceScale.y.mul(scaleFade).mul(
          float(1.0).add(currentSpeed.mul(uStretchScale))
        );

        const spin = dynRotation.z;
        const c = spin.cos();
        const s = spin.sin();
        const localSpun = vec2(
          c.mul(positionGeometry.x).sub(s.mul(positionGeometry.y)),
          s.mul(positionGeometry.x).add(c.mul(positionGeometry.y))
        );

        return worldBase
          .add(particlePlaneRight.mul(localSpun.x).mul(width))
          .add(particlePlaneUp.mul(localSpun.y).mul(length));
      }

      const localScaled = vec3(
        positionGeometry.x.mul(instanceScale.x).mul(scaleFade),
        positionGeometry.y.mul(instanceScale.y).mul(scaleFade),
        positionGeometry.z.mul(instanceScale.z).mul(scaleFade)
      );
      const rotated = rotateXYZ(localScaled, dynRotation);
      return worldBase.add(rotated);
    })();

    const mvPosition = cameraViewMatrix.mul(vec4(worldPos, 1.0));
    const vFogDepth = varying(mvPosition.z.negate(), 'vFogDepth');
    const hidden = collisionDead ? invalid.or(collisionDead) : invalid;

    const material: VFXNodeMaterial = withoutInstanceMatrix(lit ? new MeshLambertNodeMaterial() : new MeshBasicNodeMaterial());
    if (lit) {
      // Lit sprites go through the regular transform so the lighting nodes see the real position.
      // The mesh is identity and its instance matrices are skipped, so local space is world space. Dead
      // particles collapse to a zero-area point.
      material.positionNode = select(hidden, vec3(0.0, 0.0, 0.0), worldPos);
    } else {
      material.vertexNode = select(
        hidden,
        vec4(9999.0, 9999.0, 9999.0, 1.0),
        cameraProjectionMatrix.mul(mvPosition)
      );
    }

    const vUv = varying(spriteSheetUv(
      uv(),
      vec2(uSpriteGrid),
      uSpriteMode,
      uSpriteCycles,
      uSpriteFps,
      vProgress,
      age,
      uSpriteRandomStart,
      uSpriteFlipY,
      instanceLifetime.x.add(instancePosition.x),
      uSpriteStartFrame,
      uSpriteEndFrame
    ), 'vUv');
    const vColor = varying(instanceColor, 'vColor');
    const vColorEnd = varying(instanceColorEnd, 'vColorEnd');

    const rampColor = tslSampleColorRamp(
      vProgress,
      uColorRampCount,
      uRampTimes,
      uRampColors.map((node) => vec3(node)),
      vColor,
      vColorEnd
    );
    const baseColor = rampColor.mul(uIntensity);
    const alphaBase = smoothstep(0.0, uFadeAlpha.x, vProgress).mul(
      smoothstep(1.01, uFadeAlpha.y, vProgress)
    );
    const expired = vProgress.lessThan(0.0).or(vProgress.greaterThan(1.0));
    const aliveMask = select(
      collisionDead ? expired.or(collisionDead) : expired,
      float(0.0),
      float(1.0)
    );

    let finalColor = baseColor;
    let alpha = alphaBase.mul(aliveMask).mul(uOpacity);
    if (this.alphaMap) {
      const texSample = texture(this.alphaMap, vUv);
      finalColor = finalColor.mul(texSample.rgb);
      alpha = texSample.a.mul(alpha);
    } else {
      const circleMask = select(
        uAppearanceMode.toInt().equal(int(AppearanceMode.Circular)),
        select(distance(vUv, vec2(0.5, 0.5)).greaterThan(0.5), float(0.0), float(1.0)),
        float(1.0)
      );
      alpha = alpha.mul(circleMask);
    }

    if (soft) {
      alpha = alpha.mul(softParticleFade(lit ? positionView.z.negate() : vFogDepth, uSoftness));
    }

    if (lit) {
      // Rounded camera-facing normal (view space): sprites shade like small spheres, so a light
      // to one side brightens that side of every puff. Receives lights, never shadows.
      const quadUv = uv().sub(0.5).mul(1.6);
      material.normalNode = normalize(vec3(quadUv.x, quadUv.y, 1.0));
      material.colorNode = vec4(finalColor, 1.0);
      // Wrap term: a share of the albedo is always lit, so sprites facing away from every light
      // still read as soft volume instead of black cut-outs.
      // NodeMaterial.setupLighting reads emissiveNode on every lit node material; the types only declare it on
      // standard.
      (material as MeshLambertNodeMaterial & { emissiveNode: Node | null }).emissiveNode = finalColor.mul(LIT_PARTICLE_WRAP);
      material.opacityNode = alpha;
      material.fog = this.settings.fog;
      return material;
    }

    const fogDepth = vFogDepth;
    const linearFog = smoothstep(uFogNear, uFogFar, fogDepth);
    const exp2Fog = float(1.0).sub(
      exp(uFogDensity.mul(uFogDensity).mul(fogDepth).mul(fogDepth).negate())
    );
    const fogFactor = select(uFogMode.equal(2), exp2Fog, linearFog);
    const fogFactorApplied = select(
      uFogMode.equal(0).or(float(this.settings.fog ? 1 : 0).equal(0)),
      float(0.0),
      fogFactor
    );
    const foggedRgb = mix(finalColor, vec3(uFogColor.x, uFogColor.y, uFogColor.z), fogFactorApplied);
    const outRgb = this.settings.premultipliedAlpha ? foggedRgb.mul(alpha) : foggedRgb;

    // Use outputNode (not fragmentNode) so NodeMaterial can merge renderer MRT outputs
    // when post-processing enables additional targets (normal, metalrough, emissive, etc.).
    material.outputNode = vec4(outRgb, alpha);
    // Match WebGL ShaderMaterial path: fog is applied in our outputNode; disable NodeMaterial fog pass.
    material.fog = false;
    // AO validity for transparent materials (including particles) is written by the scene-pass
    // normal MRT in WebGPUPipeline — particles must not set material.mrtNode.

    return material;
  }

  protected override updateMaterialUniforms(elapsedTime: number): void {
    if (!this.hasUniformNodes()) {
      this.recreateMaterial();
    }

    if (!this.hasUniformNodes()) {
      return;
    }

    const uniformNodes = this.uniformNodes;
    if (!uniformNodes) {
      return;
    }

    uniformNodes.uTime.value = elapsedTime;
    uniformNodes.uOpacity.value = this.settings.opacity;
    uniformNodes.uSoftness.value = Math.max(this.settings.softness, 1e-4);
    uniformNodes.uIntensity.value = this.settings.intensity;
    uniformNodes.uStretchScale.value = this.settings.stretchScale;
    // Vector uniforms are updated in place: nothing is allocated per frame.
    (uniformNodes.uFadeSize.value as THREE.Vector2).set(...this.settings.fadeSize);
    (uniformNodes.uFadeAlpha.value as THREE.Vector2).set(...this.settings.fadeAlpha);
    (uniformNodes.uGravity.value as THREE.Vector3).set(...this.settings.gravity);
    if (uniformNodes.uCollisionRestitution) {
      uniformNodes.uCollisionRestitution.value = this.settings.collision.restitution;
    }
    if (uniformNodes.uCollisionRestitutionVariance) {
      uniformNodes.uCollisionRestitutionVariance.value = this.settings.collision.restitutionVariance;
    }
    if (uniformNodes.uCollisionFriction) {
      uniformNodes.uCollisionFriction.value = this.settings.collision.friction;
    }
    if (uniformNodes.uCollisionKill) {
      uniformNodes.uCollisionKill.value = this.settings.collision.killOnCollide ? 1 : 0;
    }
    if (uniformNodes.uCollisionMaxBounces) {
      uniformNodes.uCollisionMaxBounces.value = this.settings.collision.maxBounces;
    }
    uniformNodes.uAppearanceMode.value = this.settings.appearance;
    uniformNodes.uEasingFunction.value = easeFunctionList.indexOf(this.settings.easeFunction);
    (uniformNodes.uSpriteGrid.value as THREE.Vector2).set(
      this.settings.spriteSheetColumns,
      this.settings.spriteSheetRows
    );
    uniformNodes.uSpriteMode.value = this.settings.spriteSheetMode;
    uniformNodes.uSpriteCycles.value = this.settings.spriteSheetCycles;
    uniformNodes.uSpriteFps.value = this.settings.spriteSheetFps;
    uniformNodes.uSpriteRandomStart.value = this.settings.spriteSheetRandomStart ? 1 : 0;
    uniformNodes.uSpriteFlipY.value = spriteSheetFlipYUniform(this.alphaMap);
    uniformNodes.uSpriteStartFrame.value = this.settings.spriteSheetStartFrame;
    uniformNodes.uSpriteEndFrame.value = this.settings.spriteSheetEndFrame;
    // Repack only when the ramp object changes (packing allocates).
    if (this.packedRampSource !== this.settings.colorRamp || !this.packedRamp) {
      this.packedRamp = packColorRamp(this.settings.colorRamp);
      this.packedRampSource = this.settings.colorRamp;
    }
    const packedRamp = this.packedRamp;
    uniformNodes.uColorRampCount.value = packedRamp.count;
    const rampTimes = this.rampTimeNodes;
    const rampColors = this.rampColorNodes;
    if (rampTimes && rampColors) {
      for (let i = 0; i < packedRamp.times.length; i++) {
        rampTimes[i].value = packedRamp.times[i];
        rampColors[i].value = packedRamp.colors[i];
      }
    }

    const fogUniforms = uniformNodes as typeof uniformNodes & {
      uFogMode: { value: number };
      uFogNear: { value: number };
      uFogFar: { value: number };
      uFogDensity: { value: number };
      uFogColor: { value: THREE.Vector3 };
    };
    const sceneFog = this.getMeshScene()?.fog ?? null;
    if (!sceneFog) {
      fogUniforms.uFogMode.value = 0;
    } else if (sceneFog instanceof THREE.FogExp2) {
      fogUniforms.uFogMode.value = 2;
      fogUniforms.uFogDensity.value = sceneFog.density;
      fogUniforms.uFogColor.value.set(sceneFog.color.r, sceneFog.color.g, sceneFog.color.b);
    } else if (sceneFog instanceof THREE.Fog) {
      fogUniforms.uFogMode.value = 1;
      fogUniforms.uFogNear.value = sceneFog.near;
      fogUniforms.uFogFar.value = sceneFog.far;
      fogUniforms.uFogColor.value.set(sceneFog.color.r, sceneFog.color.g, sceneFog.color.b);
    } else {
      fogUniforms.uFogMode.value = 0;
    }
    if (!this.settings.fog) {
      fogUniforms.uFogMode.value = 0;
    }
  }
}
