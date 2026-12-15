"use client";

import { useEffect, useRef, useState } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

gsap.registerPlugin(ScrollTrigger);

export interface ScrollHalftonePlateProps {
  src: string;
  alt: string;
  aspectClass?: string;
  tone?: "paper" | "periwinkle";
  interactiveTilt?: boolean;
  className?: string;
  imgClassName?: string;
}

const VERT_SRC = `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

const FRAG_SRC = `#version 300 es
precision highp float;

in vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uRes;
uniform vec2 uTexSize;
uniform float uProgress;
uniform float uToneMode; // 0.0 = paper (#F2F3F5), 1.0 = periwinkle (#9482FF)
uniform vec2 uHoverOffset;

out vec4 outColor;

vec2 coverUv(vec2 uv, vec2 res, vec2 texSize) {
  float resAspect = res.x / max(res.y, 1.0);
  float texAspect = texSize.x / max(texSize.y, 1.0);
  vec2 scale = vec2(1.0);
  if (resAspect > texAspect) {
    scale.y = texAspect / resAspect;
  } else {
    scale.x = resAspect / texAspect;
  }
  return (uv - 0.5) * scale + 0.5;
}

float screenPass(vec2 px, float pitch, float angle, vec2 shiftPx, vec2 res, vec2 texSize, float contrastBoost) {
  float c = cos(angle);
  float s = sin(angle);
  mat2 rot = mat2(c, -s, s, c);
  vec2 center = res * 0.5;
  vec2 q = rot * (px - center) / pitch;
  vec2 cell = floor(q) + 0.5;
  vec2 f = q - cell;
  vec2 cellPx = transpose(rot) * (cell * pitch) + center + shiftPx;
  vec2 uv = coverUv(vec2(cellPx.x / max(res.x, 1.0), 1.0 - cellPx.y / max(res.y, 1.0)), res, texSize);
  vec3 texCol = texture(uTex, clamp(uv, 0.0, 1.0)).rgb;
  float lum = dot(texCol, vec3(0.299, 0.587, 0.114));
  // Daylight ink density: darker image regions produce larger dots
  float inkAmt = clamp((1.0 - lum) * contrastBoost, 0.0, 1.0);
  float r = min(0.72, 0.68 * sqrt(inkAmt));
  float aa = 0.85 / max(pitch, 1.0);
  return r < 0.03 ? 0.0 : 1.0 - smoothstep(r - aa, r + aa, length(f));
}

void main() {
  vec2 uvImg = coverUv(vec2(vUv.x, 1.0 - vUv.y), uRes, uTexSize);
  vec3 realCol = texture(uTex, clamp(uvImg, 0.0, 1.0)).rgb;

  float p = clamp(uProgress, 0.0, 1.0);
  float eased = 1.0 - pow(1.0 - p, 3.0);

  // Coarse halftone pitch tightens cleanly as element scrolls into register
  float pitch = mix(13.5, 3.8, eased);
  float misPx = mix(15.0, 0.0, eased);
  vec2 shift = vec2(misPx, -misPx * 0.62) + uHoverOffset * (1.0 - eased * 0.65);

  vec2 px = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);

  vec3 paperCol = mix(vec3(0.949, 0.953, 0.961), vec3(0.580, 0.510, 1.000), uToneMode);
  vec3 inkCharcoal = vec3(0.067, 0.075, 0.094);
  vec3 inkPeri = vec3(0.580, 0.510, 1.000);
  vec3 inkLime = vec3(0.722, 0.973, 0.231);

  float dPeri = screenPass(px, pitch, 0.26, shift, uRes, uTexSize, 1.15);
  float dLime = screenPass(px, pitch * 1.08, 1.05, -shift * 0.8, uRes, uTexSize, 0.9);
  float dInk  = screenPass(px, pitch, 0.785, vec2(0.0), uRes, uTexSize, 1.1);

  vec3 screened = paperCol;
  screened = mix(screened, inkPeri, dPeri * (0.48 * (1.0 - uToneMode * 0.5)));
  screened = mix(screened, inkLime, dLime * 0.34);
  screened = mix(screened, inkCharcoal, dInk * 0.72);

  // Crossfade seamlessly into full-resolution raster voxel plate
  float photoMix = smoothstep(0.52, 0.99, p);
  vec3 finalCol = mix(screened, realCol, photoMix);

  outColor = vec4(finalCol, 1.0);
}
`;

export function ScrollHalftonePlate({
  src,
  alt,
  aspectClass = "aspect-[16/9]",
  tone = "paper",
  interactiveTilt = false,
  className = "",
  imgClassName = "",
}: ScrollHalftonePlateProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const innerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const progressRef = useRef<number>(1);
  const hoverRef = useRef<[number, number]>([0, 0]);

  const [isNear, setIsNear] = useState(false);
  const [resolved, setResolved] = useState(true);
  const [webglFailed, setWebglFailed] = useState(false);
  const [cssProgress, setCssProgress] = useState(1);

  // Track viewport proximity (250px margin) so at most <= 2 WebGL contexts exist page-wide
  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;

    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    if (reduced) {
      progressRef.current = 1;
      const t = setTimeout(() => {
        setResolved(true);
        setCssProgress(1);
      }, 0);
      return () => clearTimeout(t);
    }

    const io = new IntersectionObserver(
      ([entry]) => {
        setIsNear(!!entry?.isIntersecting);
      },
      { rootMargin: "250px 0px 250px 0px", threshold: 0 }
    );
    io.observe(wrap);

    // Evaluate initial scroll position cleanly
    const rect = wrap.getBoundingClientRect();
    const vh = window.innerHeight || 900;
    const initialDone = rect.top <= vh * 0.55;
    if (!initialDone) {
      progressRef.current = 0;
      const t = setTimeout(() => {
        setResolved(false);
        setCssProgress(0);
      }, 0);

      const ctx = gsap.context(() => {
        ScrollTrigger.create({
          trigger: wrap,
          start: "top 92%",
          end: "center 52%",
          scrub: true,
          onUpdate: (self) => {
            const p = Math.max(0, Math.min(1, self.progress));
            progressRef.current = p;
            if (p >= 0.99) {
              setResolved(true);
              setCssProgress(1);
            } else {
              setResolved(false);
              setCssProgress(p);
            }
          },
        });
      }, wrap);

      return () => {
        clearTimeout(t);
        io.disconnect();
        ctx.revert();
      };
    }

    return () => {
      io.disconnect();
    };
  }, []);

  const shouldMountGl = isNear && !resolved && !webglFailed;

  // Mount WebGL2 halftone canvas ONLY when near viewport AND mid-reveal (progress < 0.99)
  useEffect(() => {
    if (!shouldMountGl) return;
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;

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
      const t = setTimeout(() => setWebglFailed(true), 0);
      return () => clearTimeout(t);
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
    if (!vs || !fs) {
      const t = setTimeout(() => setWebglFailed(true), 0);
      return () => clearTimeout(t);
    }

    const prog = gl.createProgram();
    if (!prog) return;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      gl.deleteProgram(prog);
      const t = setTimeout(() => setWebglFailed(true), 0);
      return () => clearTimeout(t);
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

    const uTex = gl.getUniformLocation(prog, "uTex");
    const uRes = gl.getUniformLocation(prog, "uRes");
    const uTexSize = gl.getUniformLocation(prog, "uTexSize");
    const uProgress = gl.getUniformLocation(prog, "uProgress");
    const uToneMode = gl.getUniformLocation(prog, "uToneMode");
    const uHoverOffset = gl.getUniformLocation(prog, "uHoverOffset");

    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    let alive = true;
    let imgReady = false;
    let texW = 1;
    let texH = 1;
    let rafId = 0;
    const dpr = Math.min(2, window.devicePixelRatio || 1);

    const resize = () => {
      if (!gl || !alive) return;
      const rect = wrap.getBoundingClientRect();
      const w = Math.max(1, Math.round(rect.width * dpr));
      const h = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      gl.viewport(0, 0, w, h);
    };

    const draw = () => {
      if (!alive || !gl) return;
      if (imgReady) {
        gl.uniform1i(uTex, 0);
        gl.uniform2f(uRes, canvas.width, canvas.height);
        gl.uniform2f(uTexSize, texW, texH);
        gl.uniform1f(uProgress, progressRef.current);
        gl.uniform1f(uToneMode, tone === "periwinkle" ? 1.0 : 0.0);
        gl.uniform2f(uHoverOffset, hoverRef.current[0], hoverRef.current[1]);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
      rafId = requestAnimationFrame(draw);
    };

    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      if (!alive || !gl) return;
      texW = img.naturalWidth || 1;
      texH = img.naturalHeight || 1;
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      imgReady = true;
      resize();
    };
    img.src = src;

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);
    rafId = requestAnimationFrame(draw);

    return () => {
      alive = false;
      cancelAnimationFrame(rafId);
      ro.disconnect();
      if (gl) {
        gl.deleteTexture(tex);
        gl.deleteBuffer(buf);
        gl.deleteProgram(prog);
        gl.deleteShader(vs);
        gl.deleteShader(fs);
        gl.getExtension("WEBGL_lose_context")?.loseContext();
      }
    };
  }, [shouldMountGl, src, tone]);

  // Subtle architectural pointer tilt on desktop
  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!interactiveTilt) return;
    const el = innerRef.current;
    const wrap = wrapRef.current;
    if (!el || !wrap) return;
    const rect = wrap.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    const ny = ((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1;
    hoverRef.current = [nx * 6, ny * 4];
    gsap.to(el, {
      rotateY: nx * 2.4,
      rotateX: -ny * 2.0,
      duration: 0.4,
      ease: "power2.out",
      overwrite: "auto",
    });
  };

  const handlePointerLeave = () => {
    hoverRef.current = [0, 0];
    if (!interactiveTilt || !innerRef.current) return;
    gsap.to(innerRef.current, {
      rotateY: 0,
      rotateX: 0,
      duration: 0.55,
      ease: "power3.out",
      overwrite: "auto",
    });
  };

  const bgClass = tone === "periwinkle" ? "bg-[#9482FF]" : "bg-[#F2F3F5]";

  return (
    <div
      ref={wrapRef}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      style={{ perspective: "1000px" }}
      className={`relative w-full overflow-hidden ${aspectClass} ${bgClass} ${className}`}
    >
      <div
        ref={innerRef}
        className="relative w-full h-full will-change-transform"
      >
        {/* Native razor-sharp raster plate (eager + sync decode so full-page captures and fast scrolls never see blank frames) */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={src}
          alt={alt}
          loading="eager"
          decoding="sync"
          style={
            webglFailed && !resolved
              ? {
                  filter: `contrast(${1 + (1 - cssProgress) * 0.35}) saturate(${
                    0.5 + cssProgress * 0.5
                  })`,
                  clipPath: `inset(${(1 - cssProgress) * 6}% 0 0 0)`,
                }
              : undefined
          }
          className={`w-full h-full object-cover block ${imgClassName}`}
        />

        {/* Scroll-scrubbed WebGL2 daylight halftone reveal overlay (unmounts cleanly once progress >= 0.99 or offscreen) */}
        {shouldMountGl && (
          <canvas
            ref={canvasRef}
            aria-hidden="true"
            className="absolute inset-0 w-full h-full block pointer-events-none"
          />
        )}
      </div>
    </div>
  );
}
