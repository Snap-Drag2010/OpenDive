import { useEffect, useRef } from 'react';

export type OrbState = 'idle' | 'listening' | 'thinking' | 'speaking' | 'muted';

interface VoiceOrbProps {
  state: OrbState;
  amplitude: number; // 0..1
  size?: number;
}

/**
 * Serene Skydive sky-cerulean audio orb rendered smoothly on HTML5 Canvas.
 * Responds organically to live microphone input, thinking cadence, and TTS output amplitude.
 */
export function VoiceOrb({ state, amplitude, size = 280 }: VoiceOrbProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef(state);
  const ampRef = useRef(amplitude);

  stateRef.current = state;
  ampRef.current = amplitude;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    ctx.scale(dpr, dpr);

    let rafId = 0;
    let smoothAmp = 0;
    let t = 0;

    const drawBlob = (
      cx: number,
      cy: number,
      baseR: number,
      wobble: number,
      phase: number,
      color: string
    ) => {
      const points = 64;
      ctx.beginPath();
      for (let i = 0; i <= points; i++) {
        const angle = (i / points) * Math.PI * 2;
        const n1 = Math.sin(angle * 3 + t * 1.4 + phase) * wobble;
        const n2 = Math.cos(angle * 5 - t * 1.9 + phase * 1.7) * (wobble * 0.55);
        const r = baseR + n1 + n2;
        const x = cx + Math.cos(angle) * r;
        const y = cy + Math.sin(angle) * r;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
    };

    const render = () => {
      const st = stateRef.current;
      const targetAmp = Math.max(0, Math.min(1, ampRef.current));
      smoothAmp += (targetAmp - smoothAmp) * 0.16;

      const speed =
        st === 'thinking' ? 0.042 : st === 'speaking' ? 0.036 : st === 'listening' ? 0.025 : 0.012;
      t += speed;

      ctx.clearRect(0, 0, size, size);
      const cx = size / 2;
      const cy = size / 2;
      const baseRadius = size * 0.31;

      const breath = Math.sin(t * 2) * (st === 'thinking' ? 5 : 3);
      const energy =
        st === 'speaking'
          ? smoothAmp * 26 + 6
          : st === 'listening'
            ? smoothAmp * 22 + 3
            : st === 'thinking'
              ? 8
              : 2;

      // Soft ambient horizon halo
      const halo = ctx.createRadialGradient(cx, cy, baseRadius * 0.4, cx, cy, size * 0.49);
      if (st === 'muted') {
        halo.addColorStop(0, 'rgba(148, 163, 184, 0.20)');
        halo.addColorStop(1, 'rgba(148, 163, 184, 0)');
      } else {
        halo.addColorStop(0, 'rgba(56, 189, 248, 0.30)');
        halo.addColorStop(0.65, 'rgba(2, 132, 199, 0.10)');
        halo.addColorStop(1, 'rgba(2, 132, 199, 0)');
      }
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(cx, cy, size * 0.49, 0, Math.PI * 2);
      ctx.fill();

      // Core circular clip for smooth sky clouds
      ctx.save();
      const sphereR = baseRadius + breath + smoothAmp * 14;
      const wobble = st === 'muted' ? 1.5 : 3 + energy * 0.35;

      // Outer organic depth layer
      if (st === 'muted') {
        drawBlob(cx, cy, sphereR + 4, wobble, 0.3, 'rgba(148, 163, 184, 0.32)');
      } else {
        drawBlob(cx, cy, sphereR + 5, wobble, 0.3, 'rgba(56, 189, 248, 0.25)');
      }

      // Main sphere gradient
      const mainGrad = ctx.createLinearGradient(
        cx - sphereR * 0.7,
        cy - sphereR,
        cx + sphereR * 0.8,
        cy + sphereR
      );
      if (st === 'muted') {
        mainGrad.addColorStop(0, '#CBD5E1');
        mainGrad.addColorStop(0.55, '#94A3B8');
        mainGrad.addColorStop(1, '#475569');
      } else {
        mainGrad.addColorStop(0, '#E0F2FE');
        mainGrad.addColorStop(0.32, '#7DD3FC');
        mainGrad.addColorStop(0.68, '#0EA5E9');
        mainGrad.addColorStop(1, '#0369A1');
      }

      drawBlob(cx, cy, sphereR, wobble * 0.8, 0, mainGrad as unknown as string);

      // Clip interior cloud drift layers
      ctx.beginPath();
      ctx.arc(cx, cy, sphereR * 0.96, 0, Math.PI * 2);
      ctx.clip();

      if (st !== 'muted') {
        const shiftX = Math.cos(t * 0.9) * (sphereR * 0.22);
        const shiftY = Math.sin(t * 1.1) * (sphereR * 0.18);
        const cloud1 = ctx.createRadialGradient(
          cx - sphereR * 0.3 + shiftX,
          cy - sphereR * 0.32 + shiftY,
          4,
          cx - sphereR * 0.1,
          cy - sphereR * 0.1,
          sphereR * 0.9
        );
        cloud1.addColorStop(0, 'rgba(255, 255, 255, 0.82)');
        cloud1.addColorStop(0.5, 'rgba(224, 242, 254, 0.28)');
        cloud1.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.fillStyle = cloud1;
        ctx.fillRect(0, 0, size, size);

        const cloud2 = ctx.createRadialGradient(
          cx + sphereR * 0.35 - shiftX * 0.8,
          cy + sphereR * 0.3 - shiftY * 0.6,
          6,
          cx + sphereR * 0.2,
          cy + sphereR * 0.25,
          sphereR * 0.85
        );
        cloud2.addColorStop(0, 'rgba(7, 89, 133, 0.58)');
        cloud2.addColorStop(1, 'rgba(7, 89, 133, 0)');
        ctx.fillStyle = cloud2;
        ctx.fillRect(0, 0, size, size);
      }

      // Soft top sheen
      const sheen = ctx.createLinearGradient(cx, cy - sphereR, cx, cy);
      sheen.addColorStop(0, 'rgba(255, 255, 255, 0.42)');
      sheen.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = sheen;
      ctx.beginPath();
      ctx.ellipse(cx, cy - sphereR * 0.42, sphereR * 0.72, sphereR * 0.32, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();

      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [size]);

  return (
    <canvas
      ref={canvasRef}
      style={{ width: size, height: size }}
      className="select-none pointer-events-none"
      aria-hidden="true"
    />
  );
}
