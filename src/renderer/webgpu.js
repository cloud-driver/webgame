// Shader-Grade WebGPU Renderer:
// - 2048x2048 Real-time PCF Sun Shadow Map Pass
// - Dynamic Point Lights Uniform Buffer (Torches, Glowstone, Handheld Torch, Explosions)
// - Procedural Sky, Opaque/Transparent Voxels, 3D Particles, Mobs, Highlight, and First-Person Hand
import {
  SKY_SHADER,
  VOXEL_SHADER,
  WATER_SHADER,
  HIGHLIGHT_SHADER,
  VIEWMODEL_SHADER,
  ENTITY_SHADER,
  SHADOW_VOXEL_SHADER,
  SHADOW_ENTITY_SHADER,
} from './shaders.js';
import { FLOATS_PER_VERTEX } from '../world/mesher.js';
import { ENTITY_FLOATS_PER_VERTEX } from '../world/mobs.js';
import { LIGHT_UNIFORM_BYTES } from './lights.js';
import { extractFrustumPlanes, isBoxInFrustum } from '../math/mat4.js';

const UNIFORM_FLOATS = 68; // 272 bytes (3x mat4 + 5x vec4)
const UNIFORM_BYTES = UNIFORM_FLOATS * 4;
const HAND_UNIFORM_FLOATS = 20; // 80 bytes (mat4 + vec4)
const HAND_UNIFORM_BYTES = HAND_UNIFORM_FLOATS * 4;
const SHADOW_MAP_SIZE = 2048;

function createHighlightCubeLines() {
  const e = 0.004;
  const a = -e;
  const b = 1 + e;
  return new Float32Array([
    a, a, a,  b, a, a,   b, a, a,  b, a, b,   b, a, b,  a, a, b,   a, a, b,  a, a, a,
    a, b, a,  b, b, a,   b, b, a,  b, b, b,   b, b, b,  a, b, b,   a, b, b,  a, b, a,
    a, a, a,  a, b, a,   b, a, a,  b, b, a,   b, a, b,  b, b, b,   a, a, b,  a, b, b,
  ]);
}

export class WebGPURenderer {
  constructor(canvas, options = {}) {
    this.canvas = canvas;
    this.maxDpr = options.maxDpr ?? 2;
    this.device = null;
    this.context = null;
    this.format = null;
    this.depthTexture = null;
    this.depthView = null;
    this.adapterInfo = 'WebGPU';
    this.uniformData = new Float32Array(UNIFORM_FLOATS);
    this.handUniformData = new Float32Array(HAND_UNIFORM_FLOATS);
    this.handBuffer = null;
    this.handBufferCapacity = 0;
    this.handVertexCount = 0;
    this.deviceLost = false;
    this.onDeviceLost = options.onDeviceLost || null;
    this._cachedClientW = canvas.clientWidth || window.innerWidth;
    this._cachedClientH = canvas.clientHeight || window.innerHeight;
    if (typeof ResizeObserver !== 'undefined') {
      this._resizeObserver = new ResizeObserver((entries) => {
        for (const entry of entries) {
          this._cachedClientW = Math.max(1, Math.floor(entry.contentRect.width));
          this._cachedClientH = Math.max(1, Math.floor(entry.contentRect.height));
        }
      });
      this._resizeObserver.observe(canvas);
    }
    this.particleBuffer = null;
    this.particleBufferCapacity = 0;
    this.particleVertexCount = 0;
    this.entityBuffer = null;
    this.entityBufferCapacity = 0;
    this.entityVertexCount = 0;
    this.frustumPlanes = new Float32Array(24);
    this.visibleWaterChunks = [];
    this.visibleTransChunks = [];
    this.drawCalls = 0;
    this.triangleCount = 0;
    this.frameCounter = 0;
    this.cachedLightViewProj = new Float32Array(16);
    this.hasShadowCache = false;
  }

  async init(atlasCanvas) {
    if (!navigator.gpu) {
      throw new Error('此瀏覽器不支援 WebGPU，請使用最新版 Chrome、Edge 或 Safari。');
    }

    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) {
      throw new Error('無法取得 WebGPU 顯示卡介面 (GPUAdapter)。');
    }

    if (adapter.info) {
      const info = adapter.info;
      this.adapterInfo = [info.vendor, info.architecture || info.description].filter(Boolean).join(' ') || 'WebGPU';
    }

    this.device = await adapter.requestDevice();
    this.device.addEventListener('uncapturederror', (ev) => {
      console.error('[WebGPU Uncaptured Error]', ev.error?.message || ev.error);
    });
    this.device.lost.then((info) => {
      this.deviceLost = true;
      console.error('[WebGPU Device Lost]', info?.message || info?.reason || 'unknown');
      this.onDeviceLost?.(info);
    });
    this.context = this.canvas.getContext('webgpu');
    this.format = navigator.gpu.getPreferredCanvasFormat();

    this.context.configure({
      device: this.device,
      format: this.format,
      alphaMode: 'opaque',
    });

    // Uniform buffers
    this.uniformBuffer = this.device.createBuffer({
      size: UNIFORM_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.lightUniformBuffer = this.device.createBuffer({
      size: LIGHT_UNIFORM_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });

    // 2048x2048 Real-time Shadow Map texture + comparison sampler
    this.shadowTexture = this.device.createTexture({
      size: [SHADOW_MAP_SIZE, SHADOW_MAP_SIZE, 1],
      format: 'depth32float',
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
    this.shadowView = this.shadowTexture.createView();
    this.shadowSampler = this.device.createSampler({
      compare: 'less',
      magFilter: 'linear',
      minFilter: 'linear',
    });

    // Procedural texture atlas
    this.atlasTexture = this.device.createTexture({
      size: [atlasCanvas.width, atlasCanvas.height, 1],
      format: 'rgba8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
    });
    this.device.queue.copyExternalImageToTexture(
      { source: atlasCanvas },
      { texture: this.atlasTexture },
      [atlasCanvas.width, atlasCanvas.height]
    );
    this.atlasSampler = this.device.createSampler({
      magFilter: 'nearest',
      minFilter: 'nearest',
      addressModeU: 'clamp-to-edge',
      addressModeV: 'clamp-to-edge',
    });

    // Bind group layouts & bind groups
    const uniformOnlyLayout = this.device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
      ],
    });
    this.uniformBindGroup = this.device.createBindGroup({
      layout: uniformOnlyLayout,
      entries: [{ binding: 0, resource: { buffer: this.uniformBuffer } }],
    });

    const voxelLayout = this.device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
        { binding: 3, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 4, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'depth' } },
        { binding: 5, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'comparison' } },
      ],
    });
    this.voxelBindGroup = this.device.createBindGroup({
      layout: voxelLayout,
      entries: [
        { binding: 0, resource: { buffer: this.uniformBuffer } },
        { binding: 1, resource: this.atlasTexture.createView() },
        { binding: 2, resource: this.atlasSampler },
        { binding: 3, resource: { buffer: this.lightUniformBuffer } },
        { binding: 4, resource: this.shadowView },
        { binding: 5, resource: this.shadowSampler },
      ],
    });

    const entityLayout = this.device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'depth' } },
        { binding: 3, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'comparison' } },
      ],
    });
    this.entityBindGroup = this.device.createBindGroup({
      layout: entityLayout,
      entries: [
        { binding: 0, resource: { buffer: this.uniformBuffer } },
        { binding: 1, resource: { buffer: this.lightUniformBuffer } },
        { binding: 2, resource: this.shadowView },
        { binding: 3, resource: this.shadowSampler },
      ],
    });

    const handLayout = this.device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
      ],
    });
    this.handUniformBuffer = this.device.createBuffer({
      size: HAND_UNIFORM_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.handBindGroup = this.device.createBindGroup({
      layout: handLayout,
      entries: [
        { binding: 0, resource: { buffer: this.handUniformBuffer } },
        { binding: 1, resource: this.atlasTexture.createView() },
        { binding: 2, resource: this.atlasSampler },
      ],
    });

    // Vertex layouts
    const voxelVertexLayout = {
      arrayStride: FLOATS_PER_VERTEX * 4,
      attributes: [
        { shaderLocation: 0, offset: 0, format: 'float32x3' },  // pos
        { shaderLocation: 1, offset: 12, format: 'float32x3' }, // normal
        { shaderLocation: 2, offset: 24, format: 'float32x2' }, // uv
        { shaderLocation: 3, offset: 32, format: 'float32' },   // ao
        { shaderLocation: 4, offset: 36, format: 'float32' },   // flags
      ],
    };
    const entityVertexLayout = {
      arrayStride: ENTITY_FLOATS_PER_VERTEX * 4,
      attributes: [
        { shaderLocation: 0, offset: 0, format: 'float32x3' },  // pos
        { shaderLocation: 1, offset: 12, format: 'float32x3' }, // normal
        { shaderLocation: 2, offset: 24, format: 'float32x3' }, // color
      ],
    };

    // Shader modules
    const skyModule = this.device.createShaderModule({ code: SKY_SHADER });
    const voxelModule = this.device.createShaderModule({ code: VOXEL_SHADER });
    const waterModule = this.device.createShaderModule({ code: WATER_SHADER });
    const highlightModule = this.device.createShaderModule({ code: HIGHLIGHT_SHADER });
    const viewmodelModule = this.device.createShaderModule({ code: VIEWMODEL_SHADER });
    const entityModule = this.device.createShaderModule({ code: ENTITY_SHADER });
    const shadowVoxelModule = this.device.createShaderModule({ code: SHADOW_VOXEL_SHADER });
    const shadowEntityModule = this.device.createShaderModule({ code: SHADOW_ENTITY_SHADER });

    // 0. Shadow map pipelines (depth-only)
    this.shadowVoxelPipeline = this.device.createRenderPipeline({
      layout: this.device.createPipelineLayout({ bindGroupLayouts: [uniformOnlyLayout] }),
      vertex: { module: shadowVoxelModule, entryPoint: 'vs_main', buffers: [voxelVertexLayout] },
      primitive: { topology: 'triangle-list', cullMode: 'back', frontFace: 'ccw' },
      depthStencil: {
        format: 'depth32float',
        depthWriteEnabled: true,
        depthCompare: 'less',
        depthBias: 2,
        depthBiasSlopeScale: 2.0,
      },
    });
    this.shadowEntityPipeline = this.device.createRenderPipeline({
      layout: this.device.createPipelineLayout({ bindGroupLayouts: [uniformOnlyLayout] }),
      vertex: { module: shadowEntityModule, entryPoint: 'vs_main', buffers: [entityVertexLayout] },
      primitive: { topology: 'triangle-list', cullMode: 'back', frontFace: 'ccw' },
      depthStencil: {
        format: 'depth32float',
        depthWriteEnabled: true,
        depthCompare: 'less',
        depthBias: 2,
        depthBiasSlopeScale: 2.0,
      },
    });

    // 1. Sky pipeline
    this.skyPipeline = this.device.createRenderPipeline({
      layout: this.device.createPipelineLayout({ bindGroupLayouts: [uniformOnlyLayout] }),
      vertex: { module: skyModule, entryPoint: 'vs_main' },
      fragment: { module: skyModule, entryPoint: 'fs_main', targets: [{ format: this.format }] },
      primitive: { topology: 'triangle-list' },
      depthStencil: { format: 'depth24plus', depthWriteEnabled: false, depthCompare: 'always' },
    });

    // 2. Opaque voxel pipeline
    this.opaquePipeline = this.device.createRenderPipeline({
      layout: this.device.createPipelineLayout({ bindGroupLayouts: [voxelLayout] }),
      vertex: { module: voxelModule, entryPoint: 'vs_main', buffers: [voxelVertexLayout] },
      fragment: { module: voxelModule, entryPoint: 'fs_main', targets: [{ format: this.format }] },
      primitive: { topology: 'triangle-list', cullMode: 'back', frontFace: 'ccw' },
      depthStencil: { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less' },
    });

    // 3a. Dedicated Water pipeline (depthWriteEnabled: false + back-to-front so underwater glass & waterfall lakes render cleanly!)
    this.waterPipeline = this.device.createRenderPipeline({
      layout: this.device.createPipelineLayout({ bindGroupLayouts: [voxelLayout] }),
      vertex: { module: waterModule, entryPoint: 'vs_main', buffers: [voxelVertexLayout] },
      fragment: {
        module: waterModule,
        entryPoint: 'fs_main',
        targets: [{
          format: this.format,
          blend: {
            color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' },
            alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
          },
        }],
      },
      primitive: { topology: 'triangle-list', cullMode: 'back', frontFace: 'ccw' },
      depthStencil: { format: 'depth24plus', depthWriteEnabled: false, depthCompare: 'less' },
    });

    // 3b. Transparent voxel pipeline (glass)
    this.transparentPipeline = this.device.createRenderPipeline({
      layout: this.device.createPipelineLayout({ bindGroupLayouts: [voxelLayout] }),
      vertex: { module: voxelModule, entryPoint: 'vs_main', buffers: [voxelVertexLayout] },
      fragment: {
        module: voxelModule,
        entryPoint: 'fs_main',
        targets: [{
          format: this.format,
          blend: {
            color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' },
            alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
          },
        }],
      },
      primitive: { topology: 'triangle-list', cullMode: 'back', frontFace: 'ccw' },
      depthStencil: { format: 'depth24plus', depthWriteEnabled: false, depthCompare: 'less' },
    });

    // 4. Block selection wireframe pipeline
    const lines = createHighlightCubeLines();
    this.highlightVertexCount = lines.length / 3;
    this.highlightBuffer = this.device.createBuffer({
      size: lines.byteLength,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });
    this.device.queue.writeBuffer(this.highlightBuffer, 0, lines);

    this.highlightPipeline = this.device.createRenderPipeline({
      layout: this.device.createPipelineLayout({ bindGroupLayouts: [uniformOnlyLayout] }),
      vertex: {
        module: highlightModule,
        entryPoint: 'vs_main',
        buffers: [{ arrayStride: 12, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] }],
      },
      fragment: {
        module: highlightModule,
        entryPoint: 'fs_main',
        targets: [{
          format: this.format,
          blend: {
            color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' },
            alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
          },
        }],
      },
      primitive: { topology: 'line-list' },
      depthStencil: { format: 'depth24plus', depthWriteEnabled: false, depthCompare: 'less-equal' },
    });

    // 5. First-person right hand viewmodel pipeline
    this.handPipeline = this.device.createRenderPipeline({
      layout: this.device.createPipelineLayout({ bindGroupLayouts: [handLayout] }),
      vertex: { module: viewmodelModule, entryPoint: 'vs_main', buffers: [voxelVertexLayout] },
      fragment: {
        module: viewmodelModule,
        entryPoint: 'fs_main',
        targets: [{
          format: this.format,
          blend: {
            color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' },
            alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
          },
        }],
      },
      primitive: { topology: 'triangle-list', cullMode: 'back', frontFace: 'ccw' },
      depthStencil: { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less' },
    });

    // 6. Colored-voxel entity pipeline (mobs + primed TNT)
    this.entityPipeline = this.device.createRenderPipeline({
      layout: this.device.createPipelineLayout({ bindGroupLayouts: [entityLayout] }),
      vertex: { module: entityModule, entryPoint: 'vs_main', buffers: [entityVertexLayout] },
      fragment: { module: entityModule, entryPoint: 'fs_main', targets: [{ format: this.format }] },
      primitive: { topology: 'triangle-list', cullMode: 'back', frontFace: 'ccw' },
      depthStencil: { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less' },
    });

    this.resize();
  }

  uploadHandMesh(vertexData) {
    if (this.deviceLost) return;
    this.handVertexCount = vertexData.length / FLOATS_PER_VERTEX;
    if (this.handVertexCount === 0) return;
    if (vertexData.byteLength > this.handBufferCapacity) {
      if (this.handBuffer) this.handBuffer.destroy();
      this.handBufferCapacity = Math.max(32768, this.handBufferCapacity * 2, vertexData.byteLength);
      this.handBuffer = this.device.createBuffer({
        size: this.handBufferCapacity,
        usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
      });
    }
    this.device.queue.writeBuffer(this.handBuffer, 0, vertexData);
  }

  uploadParticles(vertexData) {
    if (this.deviceLost) return;
    this.particleVertexCount = vertexData.length / FLOATS_PER_VERTEX;
    if (this.particleVertexCount === 0) return;
    if (vertexData.byteLength > this.particleBufferCapacity) {
      if (this.particleBuffer) this.particleBuffer.destroy();
      this.particleBufferCapacity = Math.max(65536, this.particleBufferCapacity * 2, vertexData.byteLength);
      this.particleBuffer = this.device.createBuffer({
        size: this.particleBufferCapacity,
        usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
      });
    }
    this.device.queue.writeBuffer(this.particleBuffer, 0, vertexData);
  }

  uploadEntities(vertexData) {
    if (this.deviceLost) return;
    this.entityVertexCount = vertexData.length / ENTITY_FLOATS_PER_VERTEX;
    if (this.entityVertexCount === 0) return;
    if (vertexData.byteLength > this.entityBufferCapacity) {
      if (this.entityBuffer) this.entityBuffer.destroy();
      this.entityBufferCapacity = Math.max(65536, this.entityBufferCapacity * 2, vertexData.byteLength);
      this.entityBuffer = this.device.createBuffer({
        size: this.entityBufferCapacity,
        usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
      });
    }
    this.device.queue.writeBuffer(this.entityBuffer, 0, vertexData);
  }

  uploadLights(lightBufferData) {
    if (this.deviceLost) return;
    this.device.queue.writeBuffer(this.lightUniformBuffer, 0, lightBufferData);
  }

  getAspect() {
    return Math.max(1, this._cachedClientW) / Math.max(1, this._cachedClientH);
  }

  resize() {
    if (this.deviceLost) return;
    const dpr = Math.min(window.devicePixelRatio || 1, this.maxDpr);
    const maxDim = this.device?.limits?.maxTextureDimension2D || 8192;
    const cw = this._cachedClientW || this.canvas.clientWidth || 1;
    const ch = this._cachedClientH || this.canvas.clientHeight || 1;
    const width = Math.max(1, Math.min(maxDim, Math.floor(cw * dpr)));
    const height = Math.max(1, Math.min(maxDim, Math.floor(ch * dpr)));
    if (this.canvas.width === width && this.canvas.height === height && this.depthTexture) {
      return;
    }
    this.canvas.width = width;
    this.canvas.height = height;

    if (this.depthTexture) this.depthTexture.destroy();
    this.depthTexture = this.device.createTexture({
      size: [width, height, 1],
      format: 'depth24plus',
      usage: GPUTextureUsage.RENDER_ATTACHMENT,
    });
    this.depthView = this.depthTexture.createView();
  }

  uploadChunkMesh(chunk, meshData) {
    this.destroyChunkBuffers(chunk);

    if (meshData.opaque.length > 0) {
      const buf = this.device.createBuffer({
        size: meshData.opaque.byteLength,
        usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
      });
      this.device.queue.writeBuffer(buf, 0, meshData.opaque);
      chunk.gpuOpaque = {
        buffer: buf,
        vertexCount: meshData.opaque.length / FLOATS_PER_VERTEX,
      };
    }

    if (meshData.water && meshData.water.length > 0) {
      const buf = this.device.createBuffer({
        size: meshData.water.byteLength,
        usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
      });
      this.device.queue.writeBuffer(buf, 0, meshData.water);
      chunk.gpuWater = {
        buffer: buf,
        vertexCount: meshData.water.length / FLOATS_PER_VERTEX,
      };
    }

    if (meshData.transparent.length > 0) {
      const buf = this.device.createBuffer({
        size: meshData.transparent.byteLength,
        usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
      });
      this.device.queue.writeBuffer(buf, 0, meshData.transparent);
      chunk.gpuTransparent = {
        buffer: buf,
        vertexCount: meshData.transparent.length / FLOATS_PER_VERTEX,
      };
    }
  }

  destroyChunkBuffers(chunk) {
    if (chunk.gpuOpaque) {
      chunk.gpuOpaque.buffer.destroy();
      chunk.gpuOpaque = null;
    }
    if (chunk.gpuWater) {
      chunk.gpuWater.buffer.destroy();
      chunk.gpuWater = null;
    }
    if (chunk.gpuTransparent) {
      chunk.gpuTransparent.buffer.destroy();
      chunk.gpuTransparent = null;
    }
  }

  /**
   * Releases heavy GPU buffers (chunk meshes, depth buffer, particle & entity buffers)
   * while the tab is hidden to free VRAM & RAM; marks chunks dirty for seamless rebuild on return.
   */
  releaseTransientResources(chunks) {
    if (chunks) {
      for (const chunk of chunks) {
        this.destroyChunkBuffers(chunk);
        chunk.dirty = true;
      }
    }
    if (this.particleBuffer) {
      this.particleBuffer.destroy();
      this.particleBuffer = null;
      this.particleBufferCapacity = 0;
      this.particleVertexCount = 0;
    }
    if (this.entityBuffer) {
      this.entityBuffer.destroy();
      this.entityBuffer = null;
      this.entityBufferCapacity = 0;
      this.entityVertexCount = 0;
    }
    if (this.depthTexture) {
      this.depthTexture.destroy();
      this.depthTexture = null;
    this.depthView = null;
    }
  }

  render(state) {
    if (this.deviceLost) return;
    this.resize();

    this.frameCounter++;
    const renderShadow = state.sunDir[1] > 0.04 && (!this.hasShadowCache || (this.frameCounter & 1) === 1);
    if (renderShadow) {
      this.cachedLightViewProj.set(state.lightViewProj);
      this.hasShadowCache = true;
    }

    // Pack main uniforms (272 bytes)
    const u = this.uniformData;
    u.set(state.viewProj, 0);
    u.set(state.invViewProj, 16);
    u.set(this.hasShadowCache ? this.cachedLightViewProj : state.lightViewProj, 32);

    u[48] = state.cameraPos[0];
    u[49] = state.cameraPos[1];
    u[50] = state.cameraPos[2];
    u[51] = state.time;

    u[52] = state.sunDir[0];
    u[53] = state.sunDir[1];
    u[54] = state.sunDir[2];
    u[55] = state.dayFactor;

    u[56] = state.skyZenith[0];
    u[57] = state.skyZenith[1];
    u[58] = state.skyZenith[2];
    u[59] = state.fogStart;

    u[60] = state.skyHorizon[0];
    u[61] = state.skyHorizon[1];
    u[62] = state.skyHorizon[2];
    u[63] = state.fogEnd;

    if (state.targetBlock) {
      u[64] = state.targetBlock[0];
      u[65] = state.targetBlock[1];
      u[66] = state.targetBlock[2];
    } else {
      u[64] = 0; u[65] = -1000; u[66] = 0;
    }
    u[67] = state.underwater ? 1.0 : 0.0;

    this.device.queue.writeBuffer(this.uniformBuffer, 0, u);

    const encoder = this.device.createCommandEncoder();
    this.drawCalls = 0;
    this.triangleCount = 0;

    // 0. Real-time Sun Shadow Map Pass (update every 2nd frame -> 30-60Hz silky shadows, 50% less shadow GPU work!)
    if (renderShadow) {
      const shadowPass = encoder.beginRenderPass({
        colorAttachments: [],
        depthStencilAttachment: {
          view: this.shadowView,
          depthClearValue: 1.0,
          depthLoadOp: 'clear',
          depthStoreOp: 'store',
        },
      });
      const pcx = state.cameraPos[0] / 16;
      const pcz = state.cameraPos[2] / 16;

      shadowPass.setPipeline(this.shadowVoxelPipeline);
      shadowPass.setBindGroup(0, this.uniformBindGroup);
      for (const chunk of state.chunks) {
        if (!chunk.gpuOpaque) continue;
        const dx = chunk.cx + 0.5 - pcx;
        const dz = chunk.cz + 0.5 - pcz;
        if (dx * dx + dz * dz > 14.5) continue; // Exact match to 52-block shadow ortho frustum
        shadowPass.setVertexBuffer(0, chunk.gpuOpaque.buffer);
        shadowPass.draw(chunk.gpuOpaque.vertexCount);
        this.drawCalls++;
      }

      if (this.entityBuffer && this.entityVertexCount > 0) {
        shadowPass.setPipeline(this.shadowEntityPipeline);
        shadowPass.setBindGroup(0, this.uniformBindGroup);
        shadowPass.setVertexBuffer(0, this.entityBuffer);
        shadowPass.draw(this.entityVertexCount);
        this.drawCalls++;
      }

      shadowPass.end();
    }

    // 1. Main Scene Pass
    const colorView = this.context.getCurrentTexture().createView();
    const pass = encoder.beginRenderPass({
      colorAttachments: [{
        view: colorView,
        clearValue: { r: state.skyHorizon[0], g: state.skyHorizon[1], b: state.skyHorizon[2], a: 1 },
        loadOp: 'clear',
        storeOp: 'store',
      }],
      depthStencilAttachment: {
        view: this.depthView,
        depthClearValue: 1.0,
        depthLoadOp: 'clear',
        depthStoreOp: 'store',
      },
    });

    // Sky
    pass.setPipeline(this.skyPipeline);
    pass.setBindGroup(0, this.uniformBindGroup);
    pass.draw(3);
    this.drawCalls++;

    // Extract 6 view-frustum planes for zero-compromise chunk culling
    extractFrustumPlanes(this.frustumPlanes, state.viewProj);
    const planes = this.frustumPlanes;
    const waterChunks = this.visibleWaterChunks;
    waterChunks.length = 0;
    const transChunks = this.visibleTransChunks;
    transChunks.length = 0;

    // Opaque chunks (frustum-culled!) + 3D particles
    pass.setPipeline(this.opaquePipeline);
    pass.setBindGroup(0, this.voxelBindGroup);
    for (const chunk of state.chunks) {
      const minX = chunk.cx * 16;
      const minZ = chunk.cz * 16;
      const maxY = (chunk.maxY || 63) + 1.5;
      if (!isBoxInFrustum(planes, minX, 0, minZ, minX + 16, maxY, minZ + 16)) {
        continue;
      }
      if (chunk.gpuWater) {
        waterChunks.push(chunk);
      }
      if (chunk.gpuTransparent) {
        transChunks.push(chunk);
      }
      if (!chunk.gpuOpaque) continue;
      pass.setVertexBuffer(0, chunk.gpuOpaque.buffer);
      pass.draw(chunk.gpuOpaque.vertexCount);
      this.drawCalls++;
      this.triangleCount += chunk.gpuOpaque.vertexCount / 3;
    }
    if (this.particleBuffer && this.particleVertexCount > 0) {
      pass.setVertexBuffer(0, this.particleBuffer);
      pass.draw(this.particleVertexCount);
      this.drawCalls++;
      this.triangleCount += this.particleVertexCount / 3;
    }

    // 3D Mobs, Boats, Dropped Items & Primed TNT
    if (this.entityBuffer && this.entityVertexCount > 0) {
      pass.setPipeline(this.entityPipeline);
      pass.setBindGroup(0, this.entityBindGroup);
      pass.setVertexBuffer(0, this.entityBuffer);
      pass.draw(this.entityVertexCount);
      this.drawCalls++;
      this.triangleCount += this.entityVertexCount / 3;
    }

    // Dedicated Water pass (sorted back-to-front using precomputed _camDist2 -> zero redundant math in comparator!)
    if (waterChunks.length > 0) {
      const camCx = state.cameraPos[0] / 16;
      const camCz = state.cameraPos[2] / 16;
      for (let i = 0; i < waterChunks.length; i++) {
        const ch = waterChunks[i];
        const dx = ch.cx + 0.5 - camCx;
        const dz = ch.cz + 0.5 - camCz;
        ch._camDist2 = dx * dx + dz * dz;
      }
      waterChunks.sort((a, b) => b._camDist2 - a._camDist2);

      pass.setPipeline(this.waterPipeline);
      pass.setBindGroup(0, this.voxelBindGroup);
      for (let i = 0; i < waterChunks.length; i++) {
        const chunk = waterChunks[i];
        pass.setVertexBuffer(0, chunk.gpuWater.buffer);
        pass.draw(chunk.gpuWater.vertexCount);
        this.drawCalls++;
        this.triangleCount += chunk.gpuWater.vertexCount / 3;
      }
    }

    // Transparent Glass chunks (frustum-culled & sorted back-to-front, rendered AFTER water so glass sees water!)
    if (transChunks.length > 0) {
      const camCx = state.cameraPos[0] / 16;
      const camCz = state.cameraPos[2] / 16;
      for (let i = 0; i < transChunks.length; i++) {
        const ch = transChunks[i];
        const dx = ch.cx + 0.5 - camCx;
        const dz = ch.cz + 0.5 - camCz;
        ch._camDist2 = dx * dx + dz * dz;
      }
      transChunks.sort((a, b) => b._camDist2 - a._camDist2);

      pass.setPipeline(this.transparentPipeline);
      pass.setBindGroup(0, this.voxelBindGroup);
      for (let i = 0; i < transChunks.length; i++) {
        const chunk = transChunks[i];
        pass.setVertexBuffer(0, chunk.gpuTransparent.buffer);
        pass.draw(chunk.gpuTransparent.vertexCount);
        this.drawCalls++;
        this.triangleCount += chunk.gpuTransparent.vertexCount / 3;
      }
    }

    // Target block highlight
    if (state.targetBlock) {
      pass.setPipeline(this.highlightPipeline);
      pass.setBindGroup(0, this.uniformBindGroup);
      pass.setVertexBuffer(0, this.highlightBuffer);
      pass.draw(this.highlightVertexCount);
      this.drawCalls++;
    }

    pass.end();

    // 2. First-person right hand viewmodel pass (clears depth only so hand never clips into walls)
    if (state.handMVP && this.handBuffer && this.handVertexCount > 0) {
      const hu = this.handUniformData;
      hu.set(state.handMVP, 0);
      hu[16] = state.dayFactor;
      hu[17] = state.underwater ? 1.0 : 0.0;
      hu[18] = state.time;
      hu[19] = state.heldTorchGlow || 0.0;
      this.device.queue.writeBuffer(this.handUniformBuffer, 0, hu);

      const handPass = encoder.beginRenderPass({
        colorAttachments: [{
          view: colorView,
          loadOp: 'load',
          storeOp: 'store',
        }],
        depthStencilAttachment: {
          view: this.depthView,
          depthClearValue: 1.0,
          depthLoadOp: 'clear',
          depthStoreOp: 'store',
        },
      });
      handPass.setPipeline(this.handPipeline);
      handPass.setBindGroup(0, this.handBindGroup);
      handPass.setVertexBuffer(0, this.handBuffer);
      handPass.draw(this.handVertexCount);
      handPass.end();
      this.drawCalls++;
      this.triangleCount += this.handVertexCount / 3;
    }

    this.device.queue.submit([encoder.finish()]);
  }
}
