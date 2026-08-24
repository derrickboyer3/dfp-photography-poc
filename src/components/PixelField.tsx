import { useEffect, useRef } from 'react'

/**
 * Halftone interference field.
 *
 * Same family as the z3bo.com hero but a different technique throughout. That
 * one builds a cloudy fBm field and threshholds it against an ordered Bayer
 * matrix — a dither. This one builds a *smooth* field from interfering plane
 * waves and radial ripples, then renders it as two rotated halftone screens
 * whose dot radius grows with the field, the way a photogravure plate holds
 * more ink where the image is darker.
 *
 * Variable dot area rather than a threshold matrix, and screens set at
 * different angles and pitches, so the two grids beat against each other and
 * throw a slow moire as they drift. Apt for a photographer: this is how
 * photographs were actually printed.
 *
 * Tones come from CSS tokens so the palette stays in one place.
 */

const VERT = `
attribute vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`

const FRAG = `
precision highp float;

uniform vec2  uRes;
uniform float uTime;
uniform vec2  uMouse;
uniform float uMouseOn;
uniform float uPixel;
uniform vec3  uC0;
uniform vec3  uC1;
uniform vec3  uC2;

vec2 rot(vec2 p, float a) {
  float s = sin(a);
  float c = cos(a);
  return mat2(c, -s, s, c) * p;
}

/**
 * Two plane waves crossed with two radial ripples. Smooth and directional,
 * where fBm would be cloudy — the halftone needs a continuous tone to sample,
 * not noise, or the dots read as static.
 */
float field(vec2 p, float t) {
  float v = 0.0;
  v += sin(p.x * 6.1 + p.y * 3.4 + t * 0.42);
  v += sin(p.x * -3.7 + p.y * 7.2 - t * 0.31);
  v += sin(length(p - vec2(0.15, -0.10)) * 8.6 - t * 0.55);
  v += sin(length(p + vec2(0.40, 0.25)) * 5.3 + t * 0.37);
  return v * 0.125 + 0.5;
}

/**
 * One rotated halftone screen. The offset floor is what lets a dot vanish
 * completely — without it, zero tone still leaves a half-lit speck in every
 * cell and the whole field grimes over.
 */
float screen(vec2 frag, float angle, float size, float amt) {
  vec2 c = fract(rot(frag, angle) / size) - 0.5;
  float r = amt * 0.82 - 0.08;
  return 1.0 - smoothstep(r - 0.07, r + 0.03, length(c));
}

void main() {
  vec2 uv = gl_FragCoord.xy / uRes.y;
  vec2 p = uv - vec2(uRes.x / uRes.y * 0.5, 0.5);

  // Four summed sines almost never reach their own extremes, so the raw field
  // sits in a narrow band around mid-tone and every dot comes out the same
  // size. Stretching the middle back out is what gives the plate real
  // highlights and shadows.
  float f = smoothstep(0.30, 0.70, field(p, uTime));

  // The cursor behaves like light falling on the plate: dots open up under it.
  float d = distance(uv, uMouse / uRes.y);
  f += uMouseOn * 0.42 * exp(-d * d * 22.0);
  f = clamp(f, 0.0, 1.0);

  // The screens counter-rotate a few degrees over minutes, which walks the
  // moire slowly across the page instead of leaving a static plaid.
  float drift = sin(uTime * 0.05) * 0.035;
  float coarse = screen(gl_FragCoord.xy, 0.20 + drift, uPixel * 2.5, f);
  float fine = screen(gl_FragCoord.xy, 1.13 - drift, uPixel * 1.45, f * f);

  vec3 col = uC0;
  col = mix(col, uC1, coarse);
  col = mix(col, uC2, fine);

  gl_FragColor = vec4(col, 1.0);
}
`

function compile(gl: WebGLRenderingContext, type: number, src: string) {
  const sh = gl.createShader(type)
  if (!sh) return null
  gl.shaderSource(sh, src)
  gl.compileShader(sh)
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    console.warn('[PixelField]', gl.getShaderInfoLog(sh))
    gl.deleteShader(sh)
    return null
  }
  return sh
}

function readToken(name: string, fallback: [number, number, number]): [number, number, number] {
  const raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  const m = /^#?([0-9a-f]{6})$/i.exec(raw)
  if (!m) return fallback
  const int = parseInt(m[1], 16)
  return [((int >> 16) & 255) / 255, ((int >> 8) & 255) / 255, (int & 255) / 255]
}

export default function PixelField({ className = '' }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return

    const gl = (canvas.getContext('webgl', {
      antialias: false,
      alpha: false,
      powerPreference: 'low-power',
    }) ?? canvas.getContext('experimental-webgl')) as WebGLRenderingContext | null
    // No WebGL: the flat page background stands in.
    if (!gl) return

    const vs = compile(gl, gl.VERTEX_SHADER, VERT)
    const fs = compile(gl, gl.FRAGMENT_SHADER, FRAG)
    if (!vs || !fs) return

    const prog = gl.createProgram()
    if (!prog) return
    gl.attachShader(prog, vs)
    gl.attachShader(prog, fs)
    gl.linkProgram(prog)
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      console.warn('[PixelField]', gl.getProgramInfoLog(prog))
      return
    }
    gl.useProgram(prog)

    // Fullscreen triangle: one fewer vertex than a quad and no seam.
    const buf = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buf)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    const aPos = gl.getAttribLocation(prog, 'aPos')
    gl.enableVertexAttribArray(aPos)
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0)

    const u = {
      res: gl.getUniformLocation(prog, 'uRes'),
      time: gl.getUniformLocation(prog, 'uTime'),
      mouse: gl.getUniformLocation(prog, 'uMouse'),
      mouseOn: gl.getUniformLocation(prog, 'uMouseOn'),
      pixel: gl.getUniformLocation(prog, 'uPixel'),
      c0: gl.getUniformLocation(prog, 'uC0'),
      c1: gl.getUniformLocation(prog, 'uC1'),
      c2: gl.getUniformLocation(prog, 'uC2'),
    }

    gl.uniform3fv(u.c0, readToken('--pix-0', [0.039, 0.039, 0.043]))
    gl.uniform3fv(u.c1, readToken('--pix-1', [0.09, 0.094, 0.11]))
    gl.uniform3fv(u.c2, readToken('--pix-2', [0.149, 0.157, 0.188]))

    // Fragment-heavy, so cap DPR well below what the display offers.
    const DPR = Math.min(window.devicePixelRatio || 1, 1.5)

    /**
     * Sizes the drawing buffer AND uploads the resolution uniforms.
     *
     * These two jobs must stay welded together. Uniforms belong to the program,
     * and the program is rebuilt every time this effect re-runs — which
     * StrictMode does on every mount in development. Skipping the upload just
     * because the canvas already happened to be the right size leaves the new
     * program with uRes = 0, which divides by zero in the shader and paints
     * the whole page black.
     */
    const sync = () => {
      const r = canvas.getBoundingClientRect()
      if (r.width < 2 || r.height < 2) return false

      const w = Math.round(r.width * DPR)
      const h = Math.round(r.height * DPR)
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w
        canvas.height = h
      }

      gl.viewport(0, 0, w, h)
      gl.uniform2f(u.res, w, h)
      // Chunkier cells on small screens keep the texture readable.
      gl.uniform1f(u.pixel, (r.width < 640 ? 3 : 4) * DPR)
      return true
    }

    let sized = sync()
    const resync = () => {
      sized = sync()
    }

    const ro = new ResizeObserver(resync)
    ro.observe(canvas)
    window.addEventListener('resize', resync)

    const target = { x: -9999, y: -9999, on: 0 }
    const eased = { x: -9999, y: -9999, on: 0 }

    const onMove = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect()
      target.x = (e.clientX - r.left) * DPR
      target.y = (r.height - (e.clientY - r.top)) * DPR
      target.on = 1
    }
    const onLeave = () => {
      target.on = 0
    }

    window.addEventListener('pointermove', onMove, { passive: true })
    window.addEventListener('pointerleave', onLeave, { passive: true })

    let frame = 0
    let elapsed = 0
    let start = performance.now()

    function loop(now: number) {
      if (gl!.isContextLost()) return

      // An unsized canvas keeps its default 300x150, so checking the buffer
      // dimensions wouldn't catch a degenerate first layout — track it directly.
      if (!sized) {
        sized = sync()
        if (!sized) {
          frame = requestAnimationFrame(loop)
          return
        }
      }

      elapsed = (now - start) / 1000

      if (eased.x < -9000) {
        eased.x = target.x
        eased.y = target.y
      }
      eased.x += (target.x - eased.x) * 0.09
      eased.y += (target.y - eased.y) * 0.09
      eased.on += (target.on - eased.on) * 0.06

      gl!.uniform1f(u.time, elapsed)
      gl!.uniform2f(u.mouse, eased.x, eased.y)
      gl!.uniform1f(u.mouseOn, eased.on)
      gl!.drawArrays(gl!.TRIANGLES, 0, 3)

      frame = requestAnimationFrame(loop)
    }

    const onVisibility = () => {
      if (document.hidden) cancelAnimationFrame(frame)
      else {
        start = performance.now() - elapsed * 1000
        frame = requestAnimationFrame(loop)
      }
    }
    document.addEventListener('visibilitychange', onVisibility)

    frame = requestAnimationFrame(loop)

    return () => {
      cancelAnimationFrame(frame)
      ro.disconnect()
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerleave', onLeave)
      window.removeEventListener('resize', resync)
      document.removeEventListener('visibilitychange', onVisibility)

      // Deliberately NOT calling WEBGL_lose_context. React reuses the same
      // canvas node when an effect re-runs, and a force-lost context cannot be
      // re-acquired on that element — the remount would get a dead context.
      gl.deleteProgram(prog)
      gl.deleteShader(vs)
      gl.deleteShader(fs)
      gl.deleteBuffer(buf)
    }
  }, [])

  return <canvas ref={ref} className={className} aria-hidden="true" />
}
