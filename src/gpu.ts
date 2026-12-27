/**
 * Barvy videa na grafickém čipu. Dělá totéž co `applyLook`, jen bez čtení pixelů
 * zpátky do procesoru – u videa by se to jinak dělalo třicetkrát za sekundu.
 */
import { colorPlan, type Look } from './adjust';

const VERT = `#version 300 es
in vec2 p; out vec2 uv;
void main() { uv = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }`;
const FRAG = `#version 300 es
precision highp float;
uniform sampler2D img; uniform sampler2D lut;
uniform float k, fs, ps; uniform mat3 mx; uniform bool useF, useA;
in vec2 uv; out vec4 o;
vec3 curve(vec3 c, float row) {
  vec3 q = (floor(clamp(c, 0.0, 1.0) * 255.0 + 0.5) + 0.5) / 256.0;
  return vec3(texture(lut, vec2(q.r, row)).r, texture(lut, vec2(q.g, row)).g, texture(lut, vec2(q.b, row)).b);
}
vec3 sat(vec3 c, float s) { float v = dot(c, vec3(0.299, 0.587, 0.114)); return v + (c - v) * s; }
void main() {
  vec3 c = texture(img, uv).rgb;
  if (useF) { vec3 x = curve(c, 0.25); x += mx * x; c = mix(c, sat(x, fs), k); }
  if (useA) c = sat(curve(c, 0.75), ps);
  o = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

export class Tinter {
  readonly canvas = document.createElement('canvas');
  private key = '';
  private constructor(private gl: WebGL2RenderingContext, private prog: WebGLProgram, private img: WebGLTexture, private lut: WebGLTexture) {}

  /** `null`, když to telefon neumí; barvy pak spočítá procesor. */
  static create(): Tinter | null {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2', { alpha: false, antialias: false, preserveDrawingBuffer: true, premultipliedAlpha: false });
    if (!gl) return null;
    const prog = gl.createProgram()!;
    for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      gl.attachShader(prog, s);
    }
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { console.warn(gl.getProgramInfoLog(prog)); return null; }
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const at = gl.getAttribLocation(prog, 'p');
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
    const texture = (unit: number, filter: number) => {
      const t = gl.createTexture()!;
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, t);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      return t;
    };
    const t = new Tinter(gl, prog, texture(0, gl.LINEAR), texture(1, gl.NEAREST));
    Object.assign(t, { canvas: probe });
    gl.uniform1i(gl.getUniformLocation(prog, 'img'), 0);
    gl.uniform1i(gl.getUniformLocation(prog, 'lut'), 1);
    return t;
  }

  /** Vrátí upravený obraz, nebo `null`, když iOS grafický kontext mezitím zrušil. */
  tint(src: TexImageSource, w: number, h: number, look: Look, key: string): HTMLCanvasElement | null {
    const { gl, canvas } = this;
    if (gl.isContextLost()) return null;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; gl.viewport(0, 0, w, h); }
    if (key !== this.key) { this.setLook(look); this.key = key; }
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.img);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return canvas;
  }

  private setLook(look: Look): void {
    const { gl, prog } = this, p = colorPlan(look), u = (n: string) => gl.getUniformLocation(prog, n);
    const table = new Uint8Array(256 * 2 * 4);
    [p.F, p.A].forEach((c, row) => { if (c) for (let i = 0; i < 256; i++) table.set([c[0][i], c[1][i], c[2][i], 255], (row * 256 + i) * 4); });
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.lut);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 2, 0, gl.RGBA, gl.UNSIGNED_BYTE, table);
    gl.uniform1f(u('k'), p.k);
    gl.uniform1f(u('fs'), p.fs);
    gl.uniform1f(u('ps'), p.as);
    gl.uniformMatrix3fv(u('mx'), true, p.mix ?? [0, 0, 0, 0, 0, 0, 0, 0, 0]);
    gl.uniform1i(u('useF'), p.F ? 1 : 0);
    gl.uniform1i(u('useA'), p.A ? 1 : 0);
  }

  close(): void {
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
    this.canvas.width = this.canvas.height = 0;
  }
}
