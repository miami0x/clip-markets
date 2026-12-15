"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import gsap from "gsap";
import type { OptionSide } from "@/lib/protocol/types";
import { VoxelEmblemSvg } from "@/components/home/VoxelEmblemSvg";

interface VoxelStageProps {
  symbol: string;
  side: OptionSide;
  stageNumber: string;
}

interface VoxelBlockSpec {
  pos: [number, number, number];
  size: [number, number, number];
  color: number;
}

function getVoxelBlocks(symbol: string, side: OptionSide): VoxelBlockSpec[] {
  const sym = symbol.toUpperCase();
  const polarityHex = side === "call" ? 0xb8f83b : 0xd93838;

  if (sym === "NVDA") {
    // GPU heatsink cluster with green PCB, gold fins, and bright core
    return [
      { pos: [0, -0.75, 0], size: [2.6, 0.35, 2.2], color: 0x0e9f6e },
      { pos: [-0.75, -0.1, 0], size: [0.32, 0.95, 1.8], color: 0x1e242e },
      { pos: [-0.25, -0.05, 0], size: [0.32, 1.05, 1.8], color: 0xf5c438 },
      { pos: [0.25, -0.05, 0], size: [0.32, 1.05, 1.8], color: 0x1e242e },
      { pos: [0.75, -0.1, 0], size: [0.32, 0.95, 1.8], color: 0xf5c438 },
      { pos: [0, 0.65, 0], size: [1.1, 0.42, 1.1], color: 0x18b87e },
      { pos: [0, 1.02, 0], size: [0.55, 0.32, 0.55], color: polarityHex },
      { pos: [1.15, 0.72, -0.75], size: [0.38, 0.38, 0.38], color: polarityHex },
    ];
  }

  if (sym === "TSLA") {
    // Stepped crimson-silver aerodynamic prism wing
    return [
      { pos: [0, -0.82, 0], size: [2.5, 0.32, 2.0], color: 0xe5e7eb },
      { pos: [0, -0.32, 0], size: [2.1, 0.65, 1.4], color: 0xd93838 },
      { pos: [0, 0.28, -0.15], size: [1.5, 0.58, 0.95], color: 0xb91c1c },
      { pos: [0, 0.78, -0.25], size: [0.85, 0.45, 0.6], color: 0xf8fafc },
      { pos: [-1.05, 0.15, 0.55], size: [0.42, 0.85, 0.42], color: 0x94a3b8 },
      { pos: [1.05, 0.15, 0.55], size: [0.42, 0.85, 0.42], color: 0x94a3b8 },
      { pos: [0, 1.2, -0.25], size: [0.38, 0.38, 0.38], color: polarityHex },
    ];
  }

  if (sym === "MSTR") {
    // Amber-navy treasury vault cube with stacked bullion bars
    return [
      { pos: [0, -0.35, 0], size: [2.2, 1.45, 2.2], color: 0x1e293b },
      { pos: [0, 0.48, 0], size: [1.6, 0.3, 1.6], color: 0x334155 },
      { pos: [-0.36, 0.82, -0.3], size: [0.62, 0.42, 1.1], color: 0xfbbf24 },
      { pos: [0.36, 0.82, 0.1], size: [0.62, 0.42, 1.1], color: 0xf59e0b },
      { pos: [0, 1.18, -0.1], size: [0.75, 0.32, 0.75], color: polarityHex },
      { pos: [1.18, -0.2, 0.3], size: [0.22, 0.62, 0.62], color: 0xf59e0b },
    ];
  }

  if (sym === "COIN") {
    // Stacked cyan-cobalt token coin tiers
    return [
      { pos: [0, -0.82, 0], size: [2.35, 0.42, 2.35], color: 0x1d4ed8 },
      { pos: [0, -0.24, 0], size: [2.05, 0.44, 2.05], color: 0x0ea5e9 },
      { pos: [0, 0.34, 0], size: [1.75, 0.44, 1.75], color: 0x38bdf8 },
      { pos: [-0.45, 0.85, -0.45], size: [0.55, 0.45, 0.55], color: 0xffffff },
      { pos: [0.45, 0.85, 0.45], size: [0.55, 0.45, 0.55], color: polarityHex },
    ];
  }

  if (sym === "SPY") {
    // Ascending 3-tower blue-slate index monolith
    return [
      { pos: [0, -0.95, 0], size: [2.6, 0.25, 1.8], color: 0x111318 },
      { pos: [-0.82, -0.35, 0.2], size: [0.68, 0.95, 0.95], color: 0x64748b },
      { pos: [0, -0.05, 0], size: [0.72, 1.55, 0.95], color: 0x3b82f6 },
      { pos: [0.82, 0.32, -0.2], size: [0.74, 2.25, 0.95], color: 0x60a5fa },
      { pos: [0.82, 1.62, -0.2], size: [0.42, 0.35, 0.42], color: polarityHex },
    ];
  }

  if (sym === "AAPL") {
    // Machined silver-graphite core cube
    return [
      { pos: [0, -0.2, 0], size: [2.05, 1.7, 2.05], color: 0xe2e8f0 },
      { pos: [0, 0.78, 0], size: [1.35, 0.3, 1.35], color: 0x475569 },
      { pos: [0, 1.12, 0], size: [0.55, 0.38, 0.55], color: polarityHex },
      { pos: [1.08, -0.15, 0], size: [0.22, 0.85, 0.85], color: 0x1e293b },
    ];
  }

  if (sym === "GOOGL") {
    // 4-block chroma cube
    return [
      { pos: [-0.58, -0.45, -0.58], size: [1.05, 1.05, 1.05], color: 0x4285f4 },
      { pos: [0.58, -0.45, -0.58], size: [1.05, 1.05, 1.05], color: 0x34a853 },
      { pos: [-0.58, -0.45, 0.58], size: [1.05, 1.05, 1.05], color: 0xfbbc05 },
      { pos: [0.58, -0.45, 0.58], size: [1.05, 1.05, 1.05], color: 0xea4335 },
      { pos: [0, 0.58, 0], size: [1.15, 0.92, 1.15], color: 0xffffff },
      { pos: [0, 1.25, 0], size: [0.44, 0.4, 0.44], color: polarityHex },
    ];
  }

  // AMD or fallback chiplet die
  return [
    { pos: [0, -0.7, 0], size: [2.5, 0.38, 2.5], color: 0x18181b },
    { pos: [-0.52, -0.12, -0.35], size: [0.85, 0.75, 0.85], color: 0xdc2626 },
    { pos: [0.52, -0.12, 0.35], size: [0.85, 0.75, 0.85], color: 0xdc2626 },
    { pos: [0, 0.52, 0], size: [1.1, 0.55, 1.1], color: 0x3f3f46 },
    { pos: [0, 1.0, 0], size: [0.46, 0.42, 0.46], color: polarityHex },
  ];
}

function disposeGroup(group: THREE.Group) {
  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.LineSegments) {
      obj.geometry.dispose();
      if (Array.isArray(obj.material)) {
        obj.material.forEach((m) => m.dispose());
      } else {
        obj.material.dispose();
      }
    }
  });
  group.clear();
}

function populateVoxelGroup(group: THREE.Group, symbol: string, side: OptionSide) {
  disposeGroup(group);
  const blocks = getVoxelBlocks(symbol, side);

  for (const spec of blocks) {
    const geom = new THREE.BoxGeometry(spec.size[0], spec.size[1], spec.size[2]);
    const mat = new THREE.MeshStandardMaterial({
      color: spec.color,
      roughness: 0.42,
      metalness: 0.08,
      flatShading: true,
    });
    const mesh = new THREE.Mesh(geom, mat);
    mesh.position.set(spec.pos[0], spec.pos[1], spec.pos[2]);

    const edgesGeom = new THREE.EdgesGeometry(geom);
    const edgesMat = new THREE.LineBasicMaterial({ color: 0x111318 });
    const outline = new THREE.LineSegments(edgesGeom, edgesMat);
    mesh.add(outline);

    group.add(mesh);
  }
}

export function VoxelStage({ symbol, side, stageNumber }: VoxelStageProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const groupRef = useRef<THREE.Group | null>(null);
  const numRef = useRef<HTMLDivElement | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);

  // Initialize Three.js orthographic scene once
  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        alpha: true,
        antialias: true,
        powerPreference: "high-performance",
      });
    } catch {
      const timer = setTimeout(() => setWebglFailed(true), 0);
      return () => clearTimeout(timer);
    }

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    renderer.setPixelRatio(dpr);
    renderer.setClearColor(0x000000, 0);

    const scene = new THREE.Scene();

    // Isometric orthographic camera
    const frustumSize = 4.9;
    const camera = new THREE.OrthographicCamera(
      -frustumSize / 2,
      frustumSize / 2,
      frustumSize / 2,
      -frustumSize / 2,
      0.1,
      100
    );
    camera.position.set(6, 5.4, 6);
    camera.lookAt(0, 0.05, 0);

    // Bright daylight studio lighting for flat-shaded voxels
    const ambient = new THREE.AmbientLight(0xffffff, 1.35);
    scene.add(ambient);

    const keyLight = new THREE.DirectionalLight(0xffffff, 1.4);
    keyLight.position.set(5, 9, 6);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xb8f83b, 0.55);
    rimLight.position.set(-6, 3, -5);
    scene.add(rimLight);

    const fillLight = new THREE.DirectionalLight(0xe0e7ff, 0.65);
    fillLight.position.set(-4, -3, 5);
    scene.add(fillLight);

    // Subtle crisp white isometric base plinth wireframe
    const baseGeom = new THREE.BoxGeometry(3.4, 0.08, 3.4);
    const baseEdges = new THREE.EdgesGeometry(baseGeom);
    const baseLine = new THREE.LineSegments(
      baseEdges,
      new THREE.LineBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.55,
      })
    );
    baseLine.position.set(0, -1.25, 0);
    scene.add(baseLine);
    baseGeom.dispose();

    const voxelGroup = new THREE.Group();
    scene.add(voxelGroup);
    groupRef.current = voxelGroup;
    populateVoxelGroup(voxelGroup, symbol, side);

    const resize = () => {
      const rect = wrap.getBoundingClientRect();
      const w = Math.max(1, rect.width);
      const h = Math.max(1, rect.height);
      const aspect = w / h;
      camera.left = (-frustumSize * aspect) / 2;
      camera.right = (frustumSize * aspect) / 2;
      camera.top = frustumSize / 2;
      camera.bottom = -frustumSize / 2;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);

    // Pointer-tracking smooth tilt
    const targetRot = { x: 0, y: 0 };
    const currentRot = { x: 0, y: 0 };

    const onPointerMove = (e: PointerEvent) => {
      const rect = wrap.getBoundingClientRect();
      const nx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      const ny = ((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1;
      targetRot.y = Math.max(-1, Math.min(1, nx)) * 0.42;
      targetRot.x = Math.max(-1, Math.min(1, ny)) * 0.22;
    };

    const onPointerLeave = () => {
      targetRot.x = 0;
      targetRot.y = 0;
    };

    wrap.addEventListener("pointermove", onPointerMove);
    wrap.addEventListener("pointerleave", onPointerLeave);

    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    let rafId = 0;
    const t0 = performance.now();

    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate);
      const elapsed = (now - t0) / 1000;
      currentRot.x += (targetRot.x - currentRot.x) * 0.08;
      currentRot.y += (targetRot.y - currentRot.y) * 0.08;

      if (!reduced) {
        voxelGroup.position.y = Math.sin(elapsed * 1.8) * 0.1;
        voxelGroup.rotation.y = currentRot.y + Math.sin(elapsed * 0.65) * 0.18;
        voxelGroup.rotation.x = currentRot.x;
        baseLine.rotation.y = voxelGroup.rotation.y * 0.35;
      }

      renderer.render(scene, camera);
    };

    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      wrap.removeEventListener("pointermove", onPointerMove);
      wrap.removeEventListener("pointerleave", onPointerLeave);
      disposeGroup(voxelGroup);
      baseLine.geometry.dispose();
      (baseLine.material as THREE.Material).dispose();
      renderer.dispose();
      groupRef.current = null;
    };
    // Initial scene setup only; symbol/side updates are handled in the swap effect below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // GSAP pop & spin transition when switching active slip card
  useEffect(() => {
    const group = groupRef.current;
    if (group) {
      populateVoxelGroup(group, symbol, side);
      const reduced = window.matchMedia(
        "(prefers-reduced-motion: reduce)"
      ).matches;
      if (!reduced) {
        gsap.killTweensOf(group.scale);
        gsap.killTweensOf(group.rotation);
        gsap.fromTo(
          group.scale,
          { x: 0.72, y: 0.72, z: 0.72 },
          { x: 1, y: 1, z: 1, duration: 0.52, ease: "back.out(1.7)" }
        );
        gsap.fromTo(
          group.rotation,
          { y: -0.65 },
          { y: 0, duration: 0.6, ease: "power3.out" }
        );
      }
    }

    if (numRef.current) {
      const reduced = window.matchMedia(
        "(prefers-reduced-motion: reduce)"
      ).matches;
      if (!reduced) {
        gsap.fromTo(
          numRef.current,
          { y: 10, opacity: 0.35 },
          { y: 0, opacity: 1, duration: 0.35, ease: "power2.out" }
        );
      }
    }
  }, [symbol, side, stageNumber]);

  return (
    <div
      ref={wrapRef}
      className="relative w-full h-[250px] sm:h-[290px] lg:h-[325px] flex items-center justify-center select-none"
    >
      {/* Giant crisp white Silkscreen stage numeral anchored top-left */}
      <div
        ref={numRef}
        className="pointer-events-none absolute top-0 left-0 font-pixel text-[54px] sm:text-[68px] leading-none text-[#FFFFFF] tracking-tight"
      >
        {stageNumber}
      </div>

      {/* Subtle corner reticle ticks */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-1 right-0 font-mono text-[10px] uppercase tracking-[0.14em] text-[#FFFFFF]/80"
      >
        ISO // 4663
      </span>

      {webglFailed ? (
        <div className="w-[220px] h-[180px]">
          <VoxelEmblemSvg symbol={symbol} side={side} />
        </div>
      ) : (
        <canvas
          ref={canvasRef}
          aria-label={`Interactive 3D isometric voxel sculpture for ${symbol} ${side} option slip`}
          className="w-full h-full block cursor-grab active:cursor-grabbing"
        />
      )}
    </div>
  );
}
