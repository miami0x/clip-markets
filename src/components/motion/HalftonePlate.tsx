"use client";

import { useEffect, useRef } from "react";

interface HalftonePlateProps {
  stepIndex?: number;
  className?: string;
}

const VERT_SRC = `#version 300 es
in vec2 aPos;
void main() {
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

const FRAG_SRC = `#version 300 es
precision highp float;

uniform vec2 uRes;
uniform float uTime;
uniform float uStep;

out vec4 outColor;

float screenGrid(vec2 p, float pitch, float angle, float density) {
  float c = cos(angle);
  float s = sin(angle);
  mat2 rot = mat2(c, -s, s, c);
  vec2 q = rot * (p - uRes * 0.5) / pitch;
  vec2 cell = floor(q) + 0.5;
  vec2 f = q - cell;
  float r = clamp(density * 0.44, 0.0, 0.44);
  float aa = 0.85 / max(pitch, 1.0);
  return 1.0 - smoothstep(r - aa, r + aa, length(f));
}

void main() {
  vec2 uv = gl_FragCoord.xy / max(uRes, vec2(1.0));
  vec2 p = gl_FragCoord.xy;

  // Daylight paper base (#F2F3F5)
  vec3 paper = vec3(0.949, 0.953, 0.961);
  vec3 periwinkle = vec3(0.580, 0.510, 1.000); // #9482FF
  vec3 ink = vec3(0.067, 0.075, 0.094);        // #111318
  vec3 lime = vec3(0.722, 0.973, 0.231);       // #B8F83B

  float phase = uStep * 0.65;
  vec2 centerA = vec2(0.28 + 0.14 * sin(phase + uTime * 0.22), 0.72 - 0.12 * cos(phase));
  vec2 centerB = vec2(0.78 - 0.12 * cos(phase * 1.1), 0.26 + 0.12 * sin(phase + uTime * 0.18));

  float fieldA = smoothstep(0.92, 0.05, length(uv - centerA));
  float fieldB = smoothstep(0.85, 0.08, length(uv - centerB));
  float wave = 0.5 + 0.5 * sin((uv.x * 4.2 + uv.y * 3.1 + phase) * 2.2);

  float dPeri = screenGrid(p + vec2(3.0, -2.0), 11.0, 0.52 + uStep * 0.08, fieldA * 0.72 + wave * 0.16);
  float dInk  = screenGrid(p, 11.0, 0.785, fieldB * 0.34);
  float dLime = screenGrid(p - vec2(4.0, 3.0), 13.0, 0.26, smoothstep(0.58, 0.95, fieldA * fieldB * 2.2) * 0.78);

  vec3 col = paper;
  col = mix(col, periwinkle, dPeri * 0.26);
  col = mix(col, ink, dInk * 0.14);
  col = mix(col, lime, dLime * 0.38);

  outColor = vec4(col, 1.0);
}
`;

export function HalftonePlate({
  stepIndex = 0,
  className = "",
}: HalftonePlateProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stepRef = useRef(stepIndex);

  useEffect(() => {
    stepRef.current = stepIndex;
  }, [stepIndex]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;

    let gl: WebGL2RenderingContext | null = null;
    try {
      gl = canvas.getContext("webgl2", {
        alpha: false,
        antialias: false,
        preserveDrawingBuffer: false,
      });
    } catch {
      gl = null;
    }

    if (!gl) {
      // Crisp 2D Canvas daylight risograph fallback
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const render2d = () => {
        const rect = canvas.getBoundingClientRect();
        const w = Math.max(1, Math.round(rect.width * dpr));
        const h = Math.max(1, Math.round(rect.height * dpr));
        canvas.width = w;
        canvas.height = h;

        ctx.fillStyle = "#F2F3F5";
        ctx.fillRect(0, 0, w, h);

        const pitch = 12 * dpr;
        for (let y = pitch / 2; y < h; y += pitch) {
          for (let x = pitch / 2; x < w; x += pitch) {
            const nx = x / w;
            const ny = y / h;
            const d1 = Math.hypot(nx - 0.3, ny - 0.3);
            const rPeri = Math.max(0, (0.8 - d1) * 2.8 * dpr);
            if (rPeri > 0.5) {
              ctx.fillStyle = "rgba(148, 130, 255, 0.24)";
              ctx.beginPath();
              ctx.arc(x + 2 * dpr, y - 1 * dpr, rPeri, 0, Math.PI * 2);
              ctx.fill();
            }
            const d2 = Math.hypot(nx - 0.78, ny - 0.74);
            const rInk = Math.max(0, (0.7 - d2) * 1.8 * dpr);
            if (rInk > 0.4) {
              ctx.fillStyle = "rgba(17, 19, 24, 0.14)";
              ctx.beginPath();
              ctx.arc(x, y, rInk, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }
      };

      render2d();
      const ro = new ResizeObserver(render2d);
      ro.observe(canvas);
      return () => ro.disconnect();
    }

    const compile = (type: number, source: string) => {
      const sh = gl!.createShader(type);
      if (!sh) return null;
      gl!.shaderSource(sh, source);
      gl!.compileShader(sh);
      if (!gl!.getShaderParameter(sh, gl!.COMPILE_STATUS)) {
        gl!.deleteShader(sh);
        return null;
      }
      return sh;
    };

    const vs = compile(gl.VERTEX_SHADER, VERT_SRC);
    const fs = compile(gl.FRAGMENT_SHADER, FRAG_SRC);
    if (!vs || !fs) return;

    const prog = gl.createProgram();
    if (!prog) return;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      gl.deleteProgram(prog);
      return;
    }

    gl.useProgram(prog);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
      gl.STATIC_DRAW
    );

    const loc = gl.getAttribLocation(prog, "aPos");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    const uRes = gl.getUniformLocation(prog, "uRes");
    const uTime = gl.getUniformLocation(prog, "uTime");
    const uStep = gl.getUniformLocation(prog, "uStep");

    let smoothStep = stepRef.current;
    let rafId = 0;
    let alive = true;
    let visible = false;
    const t0 = performance.now();

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(1, Math.round(rect.width * dpr));
      const h = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      gl!.viewport(0, 0, w, h);
    };

    const renderFrame = (now: number) => {
      if (!alive || !gl) return;
      smoothStep += (stepRef.current - smoothStep) * 0.1;
      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.uniform1f(uTime, reduced ? 0 : (now - t0) / 1000);
      gl.uniform1f(uStep, smoothStep);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };

    const draw = (now: number) => {
      rafId = 0;
      renderFrame(now);
      if (!reduced && visible && alive) {
        rafId = requestAnimationFrame(draw);
      }
    };

    resize();
    renderFrame(performance.now());

    const io = new IntersectionObserver(
      ([entry]) => {
        visible = !!entry?.isIntersecting;
        if (visible && !reduced && !rafId) {
          rafId = requestAnimationFrame(draw);
        }
      },
      { threshold: 0.05 }
    );
    io.observe(canvas);

    const ro = new ResizeObserver(() => {
      resize();
      renderFrame(performance.now());
    });
    ro.observe(canvas);

    return () => {
      alive = false;
      cancelAnimationFrame(rafId);
      io.disconnect();
      ro.disconnect();
      gl?.deleteBuffer(buf);
      gl?.deleteProgram(prog);
      gl?.deleteShader(vs);
      gl?.deleteShader(fs);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`w-full h-full block pointer-events-none ${className}`}
    />
  );
}
