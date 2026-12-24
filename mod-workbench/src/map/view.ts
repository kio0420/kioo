// WebGL2 map: the province-id bitmap is one integer texture; a small lookup texture maps
// province id → display colour, and another maps province id → (state, owner). The shader
// colours each pixel by lookup and draws country, state and province borders by comparing
// neighbours, so recolouring after an edit only re-uploads the small textures.

const VS = `#version 300 es
in vec2 a;
out vec2 vUv;
void main() { vUv = a * 0.5 + 0.5; gl_Position = vec4(a, 0.0, 1.0); }`;

const FS = `#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;
uniform usampler2D uIds;
uniform sampler2D uColor;
uniform sampler2D uKey;
uniform vec2 uView;      // canvas size in device pixels
uniform vec2 uOff;       // map coordinate at the canvas' top-left
uniform float uScale;    // device pixels per map pixel
uniform ivec2 uMap;      // map size
uniform int uLutW;
in vec2 vUv;
out vec4 o;
uint pid(ivec2 p) {
  if (p.x < 0 || p.y < 0 || p.x >= uMap.x || p.y >= uMap.y) return 0u;
  return texelFetch(uIds, p, 0).r;
}
vec4 lut(sampler2D t, uint id) { int i = int(id); return texelFetch(t, ivec2(i % uLutW, i / uLutW), 0); }
void main() {
  vec2 px = vec2(vUv.x, 1.0 - vUv.y) * uView;
  vec2 m = uOff + px / uScale;
  ivec2 c = ivec2(floor(m));
  if (c.x < 0 || c.y < 0 || c.x >= uMap.x || c.y >= uMap.y) { o = vec4(0.07, 0.09, 0.12, 1.0); return; }
  uint id = pid(c);
  vec4 col = lut(uColor, id);
  vec4 k = lut(uKey, id);
  float step = max(1.0, 1.0 / uScale);
  float border = 0.0;
  for (int i = 0; i < 4; i++) {
    vec2 d = i == 0 ? vec2(step, 0.0) : i == 1 ? vec2(-step, 0.0) : i == 2 ? vec2(0.0, step) : vec2(0.0, -step);
    uint nid = pid(ivec2(floor(m + d)));
    if (nid == id) continue;
    vec4 nk = lut(uKey, nid);
    if (nk.ba != k.ba) border = max(border, 1.0);                 // owner changes: country border
    else if (nk.rg != k.rg) border = max(border, 0.6);            // state border
    else if (uScale > 1.5) border = max(border, 0.25);            // province border when zoomed in
  }
  vec3 line = border >= 1.0 ? vec3(0.05) : vec3(0.1);
  o = vec4(mix(col.rgb, line, border * 0.85), 1.0);
}`;

export interface MapData { width: number; height: number; ids: Uint16Array }

export class MapView {
  readonly canvas = document.createElement('canvas');
  private gl: WebGL2RenderingContext;
  private prog!: WebGLProgram;
  private lutW = 4096;
  private colorTex!: WebGLTexture;
  private keyTex!: WebGLTexture;
  private lutH = 1;
  scale = 1;
  off = [0, 0];
  onPick: (province: number, ev: MouseEvent) => void = () => {};
  onHover: (province: number) => void = () => {};
  private raf = 0;

  constructor(readonly data: MapData, maxId: number) {
    this.canvas.className = 'map-canvas';
    const gl = this.canvas.getContext('webgl2', { antialias: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error('這個瀏覽器不支援 WebGL2，地圖無法顯示');
    this.gl = gl;
    this.lutH = Math.ceil((maxId + 1) / this.lutW);
    this.init();
    this.bind();
    new ResizeObserver(() => this.draw()).observe(this.canvas);
  }

  private init(): void {
    const gl = this.gl;
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('著色器錯誤：' + gl.getShaderInfoLog(s));
      return s;
    };
    const p = gl.createProgram()!;
    gl.attachShader(p, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('著色器錯誤：' + gl.getProgramInfoLog(p));
    this.prog = p;
    gl.useProgram(p);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(p, 'a');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    const max = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
    if (this.data.width > max || this.data.height > max) throw new Error(`地圖 ${this.data.width}×${this.data.height} 超過這台電腦顯示卡的上限 ${max}`);
    const ids = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, ids);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16UI, this.data.width, this.data.height, 0, gl.RED_INTEGER, gl.UNSIGNED_SHORT, this.data.ids);
    this.nearest();
    const mk = (unit: number) => {
      const t = gl.createTexture()!;
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, this.lutW, this.lutH, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      this.nearest();
      return t;
    };
    this.colorTex = mk(1);
    this.keyTex = mk(2);
    gl.uniform1i(gl.getUniformLocation(p, 'uIds'), 0);
    gl.uniform1i(gl.getUniformLocation(p, 'uColor'), 1);
    gl.uniform1i(gl.getUniformLocation(p, 'uKey'), 2);
    gl.uniform2i(gl.getUniformLocation(p, 'uMap'), this.data.width, this.data.height);
    gl.uniform1i(gl.getUniformLocation(p, 'uLutW'), this.lutW);
  }

  private nearest(): void {
    const gl = this.gl;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  /** colors / keys: RGBA per province id (length lutW*lutH*4). */
  setLookup(colors: Uint8Array, keys: Uint8Array): void {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.colorTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, this.lutW, this.lutH, gl.RGBA, gl.UNSIGNED_BYTE, colors);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.keyTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, this.lutW, this.lutH, gl.RGBA, gl.UNSIGNED_BYTE, keys);
    this.draw();
  }

  lookupSize(): number { return this.lutW * this.lutH * 4; }

  fit(): void {
    const r = this.canvas.getBoundingClientRect();
    const dpr = devicePixelRatio || 1;
    const w = Math.max(1, r.width * dpr), h = Math.max(1, r.height * dpr);
    this.scale = Math.min(w / this.data.width, h / this.data.height);
    this.off = [-(w / this.scale - this.data.width) / 2, -(h / this.scale - this.data.height) / 2];
    this.draw();
  }

  /** Centre the view on a map pixel. */
  center(x: number, y: number, minScale = 0): void {
    const dpr = devicePixelRatio || 1;
    const r = this.canvas.getBoundingClientRect();
    if (minScale) this.scale = Math.max(this.scale, minScale);
    this.off = [x - (r.width * dpr) / this.scale / 2, y - (r.height * dpr) / this.scale / 2];
    this.draw();
  }

  draw(): void {
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(() => {
      const gl = this.gl;
      const dpr = devicePixelRatio || 1;
      const r = this.canvas.getBoundingClientRect();
      const w = Math.max(1, Math.round(r.width * dpr)), h = Math.max(1, Math.round(r.height * dpr));
      if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
      gl.viewport(0, 0, w, h);
      gl.useProgram(this.prog);
      gl.uniform2f(gl.getUniformLocation(this.prog, 'uView'), w, h);
      gl.uniform2f(gl.getUniformLocation(this.prog, 'uOff'), this.off[0]!, this.off[1]!);
      gl.uniform1f(gl.getUniformLocation(this.prog, 'uScale'), this.scale);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    });
  }

  /** Province id under a client position. */
  pick(clientX: number, clientY: number): number {
    const r = this.canvas.getBoundingClientRect();
    const dpr = devicePixelRatio || 1;
    const x = Math.floor(this.off[0]! + ((clientX - r.left) * dpr) / this.scale);
    const y = Math.floor(this.off[1]! + ((clientY - r.top) * dpr) / this.scale);
    if (x < 0 || y < 0 || x >= this.data.width || y >= this.data.height) return 0;
    return this.data.ids[y * this.data.width + x]!;
  }

  private bind(): void {
    const c = this.canvas;
    let drag: { x: number; y: number; ox: number; oy: number; moved: boolean } | null = null;
    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId);
      drag = { x: e.clientX, y: e.clientY, ox: this.off[0]!, oy: this.off[1]!, moved: false };
    });
    c.addEventListener('pointermove', (e) => {
      if (drag) {
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true;
        if (drag.moved) {
          const dpr = devicePixelRatio || 1;
          this.off = [drag.ox - (dx * dpr) / this.scale, drag.oy - (dy * dpr) / this.scale];
          this.draw();
        }
      } else this.onHover(this.pick(e.clientX, e.clientY));
    });
    c.addEventListener('pointerup', (e) => {
      if (drag && !drag.moved && e.button === 0) this.onPick(this.pick(e.clientX, e.clientY), e);
      drag = null;
    });
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = c.getBoundingClientRect();
      const dpr = devicePixelRatio || 1;
      const mx = (e.clientX - r.left) * dpr, my = (e.clientY - r.top) * dpr;
      const before = [this.off[0]! + mx / this.scale, this.off[1]! + my / this.scale];
      this.scale = Math.min(64, Math.max(0.05, this.scale * Math.exp(-e.deltaY * 0.0015)));
      this.off = [before[0]! - mx / this.scale, before[1]! - my / this.scale];
      this.draw();
    }, { passive: false });
  }

  zoom(f: number): void {
    const r = this.canvas.getBoundingClientRect();
    const dpr = devicePixelRatio || 1;
    const cx = this.off[0]! + (r.width * dpr) / 2 / this.scale, cy = this.off[1]! + (r.height * dpr) / 2 / this.scale;
    this.scale = Math.min(64, Math.max(0.05, this.scale * f));
    this.center(cx, cy);
  }
}
