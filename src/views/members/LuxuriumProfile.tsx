"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import type { Member } from "@/data/members";
import { useMotionValue, useSpring, useTransform } from "framer-motion";

type Scene = "menu" | "aristocracy" | "stadium";

const GALLERY = [
  "/images/members/lux/char-01.jpg",
  "/images/members/lux/char-02.jpg",
  "/images/members/lux/char-03.jpg",
  "/images/members/lux/char-04.jpg",
  "/images/members/lux/char-05.jpg",
  "/images/members/lux/char-06.jpg",
] as const;

const FALLBACK_AVATAR = "/images/members/lux/char-01.jpg";

function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(max, n));
}

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => setReduced(mq.matches);
    onChange();
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, []);
  return reduced;
}

type LanyardState = {
  avatarUrl: string | null;
  display: string | null;
};

function useLanyardAvatar(userId?: string, fallback?: string): LanyardState {
  const [state, setState] = useState<LanyardState>({ avatarUrl: null, display: null });
  useEffect(() => {
    let alive = true;
    const id = (userId || "").trim();
    if (!id) return;
    const run = async () => {
      try {
        const res = await fetch(`https://api.lanyard.rest/v1/users/${encodeURIComponent(id)}`, { cache: "no-store" });
        if (!res.ok) return;
        const json = (await res.json()) as {
          success?: boolean;
          data?: { discord_user?: { id: string; avatar?: string | null; username?: string; global_name?: string | null; discriminator?: string } };
        };
        const u = json?.data?.discord_user;
        if (!alive || !json?.success || !u) return;
        const display = u.global_name || u.username || null;
        if (u.avatar) {
          const ext = u.avatar.startsWith("a_") ? "gif" : "png";
          const url = `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.${ext}?size=256`;
          setState({ avatarUrl: url, display });
        } else {
          const idNum = parseInt(u.id.slice(-6), 36) % 6;
          const idx = u.discriminator === "0" ? Math.abs(idNum) : Number(u.discriminator || "0") % 5;
          setState({ avatarUrl: `https://cdn.discordapp.com/embed/avatars/${idx}.png`, display });
        }
      } catch {
        // ignore, fallback handled by render
      }
    };
    run();
    const t = window.setInterval(run, 30000);
    return () => {
      alive = false;
      window.clearInterval(t);
    };
  }, [userId, fallback]);
  return state;
}

type AudioController = {
  ready: boolean;
  playing: boolean;
  mode: "file" | "synth" | "none";
  level: number;
  start: () => Promise<void>;
  stop: () => void;
};

function useAudioReactive(url: string): AudioController {
  const ctxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const gainRef = useRef<GainNode | null>(null);
  const sourceRef = useRef<AudioBufferSourceNode | OscillatorNode | MediaElementAudioSourceNode | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const [ready, setReady] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [mode, setMode] = useState<"file" | "synth" | "none">("none");
  const [level, setLevel] = useState(0);

  const stop = useCallback(() => {
    if (rafRef.current) { cancelAnimationFrame(rafRef.current); rafRef.current = null; }
    try { (sourceRef.current as any)?.stop?.(); } catch {}
    try { (sourceRef.current as any)?.disconnect?.(); } catch {}
    sourceRef.current = null;
    if (audioElRef.current) { audioElRef.current.pause(); audioElRef.current.src = ""; audioElRef.current = null; }
    if (gainRef.current) { try { gainRef.current.disconnect(); } catch {} gainRef.current = null; }
    if (analyserRef.current) { try { analyserRef.current.disconnect(); } catch {} analyserRef.current = null; }
    if (ctxRef.current) { const c = ctxRef.current; ctxRef.current = null; void c.close().catch(() => {}); }
    setPlaying(false);
    setMode("none");
    setLevel(0);
  }, []);

  useEffect(() => () => stop(), [stop]);

  const startLoop = useCallback(() => {
    const analyser = analyserRef.current;
    if (!analyser) return;
    const data = new Uint8Array(analyser.frequencyBinCount);
    const tick = () => {
      analyser.getByteFrequencyData(data);
      const n = Math.min(24, data.length);
      let sum = 0;
      for (let i = 0; i < n; i++) sum += data[i];
      const v = sum / (n * 255);
      setLevel((prev) => prev + (v - prev) * 0.18);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  }, []);

  const start = useCallback(async () => {
    if (playing) return;
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) { setReady(true); setMode("none"); return; }
    const ctx = new Ctx();
    ctxRef.current = ctx;
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.82;
    analyserRef.current = analyser;
    const gain = ctx.createGain();
    gain.gain.value = 0.55;
    gainRef.current = gain;
    analyser.connect(gain);
    gain.connect(ctx.destination);

    let fileOk = false;
    try {
      const res = await fetch(url, { method: "HEAD", cache: "no-store" });
      fileOk = res.ok;
    } catch { fileOk = false; }

    if (fileOk) {
      const audio = new Audio(url);
      audio.loop = true;
      audio.preload = "auto";
      audio.crossOrigin = "anonymous";
      audioElRef.current = audio;
      const src = ctx.createMediaElementSource(audio);
      sourceRef.current = src;
      src.connect(analyser);
      await audio.play();
      setMode("file");
      setPlaying(true);
      setReady(true);
      startLoop();
      return;
    }

    const oscA = ctx.createOscillator();
    const oscB = ctx.createOscillator();
    oscA.type = "sawtooth"; oscB.type = "triangle";
    oscA.frequency.value = 110;
    oscB.frequency.value = 138.59;
    const padGain = ctx.createGain();
    padGain.gain.value = 0.12;
    const lfo = ctx.createOscillator();
    lfo.type = "sine"; lfo.frequency.value = 0.18;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 0.06;
    lfo.connect(lfoGain);
    lfoGain.connect(padGain.gain);
    oscA.connect(padGain); oscB.connect(padGain);
    padGain.connect(analyser);
    oscA.start(); oscB.start(); lfo.start();
    sourceRef.current = oscA;
    (oscA as any).__extra = [oscB, lfo, padGain, lfoGain];
    setMode("synth");
    setPlaying(true);
    setReady(true);
    startLoop();
  }, [playing, startLoop, url]);

  const stopWrapped = useCallback(() => {
    const s = sourceRef.current as any;
    if (s?.__extra) {
      for (const n of s.__extra as AudioNode[]) { try { (n as any).stop?.(); } catch {} try { n.disconnect(); } catch {} }
    }
    stop();
  }, [stop]);

  return { ready, playing, mode, level, start, stop: stopWrapped };
}

const menuVariants = {
  initial: { opacity: 0, scale: 0.95 },
  animate: { opacity: 1, scale: 1 },
  exit: { opacity: 0, scale: 1.05 },
};

const sceneVariants = {
  initial: { opacity: 0, x: 30 },
  in: { opacity: 1, x: 0 },
  out: { opacity: 0, x: -30 },
};

export function LuxProfile({ member }: { member: Member }) {
  const [scene, setScene] = useState<Scene>("menu");
  const [showStars, setShowStars] = useState(false);
  const audio = useAudioReactive("/audio/lux/theme.mp3");
  const lanyard = useLanyardAvatar(member.integrations?.lanyardUserId, FALLBACK_AVATAR);

  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const springX = useSpring(x, { damping: 25, stiffness: 120 });
  const springY = useSpring(y, { damping: 25, stiffness: 120 });

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      const vx = ((e.clientX / window.innerWidth) - 0.5) * 40;
      const vy = ((e.clientY / window.innerHeight) - 0.5) * 40;
      x.set(vx);
      y.set(vy);
    };
    const handleTouch = (e: TouchEvent) => {
      if (e.touches.length === 1) {
        const t = e.touches[0];
        const vx = ((t.clientX / window.innerWidth) - 0.5) * 40;
        const vy = ((t.clientY / window.innerHeight) - 0.5) * 40;
        x.set(vx);
        y.set(vy);
      }
    };
    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("touchmove", handleTouch, { passive: true });
    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("touchmove", handleTouch);
    };
  }, [x, y]);

  const handleEnter = async () => {
    setShowStars(true);
    await audio.start();
    setTimeout(() => setScene("aristocracy"), 800);
  };
  const handleBack = () => setScene("menu");
  const handleStadium = () => setScene("stadium");

  const reduced = usePrefersReducedMotion();
  const parallaxStyle = reduced ? {} : {
    transform: `translate3d(${springX}px, ${springY}px, 0)`,
  };

  // Easter egg: reveal Lux star when scrolled to top
  const [showLuxStar, setShowLuxStar] = useState(false);
  const prevScroll = useRef(0);
  useEffect(() => {
    const onScroll = () => {
      const s = window.scrollY;
      if (prevScroll.current === 0 && s === 0) setShowLuxStar(true);
      prevScroll.current = s;
    };
    window.addEventListener("scroll", onScroll);
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <div style={{ perspective: 1200 }}>
      <AnimatePresence>
        {scene === "menu" && (
          <motion.div
            key="menu"
            variants={menuVariants}
            initial="initial"
            animate="animate"
            exit="exit"
            transition={{ duration: 0.8, ease: "easeOut" }}
            className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-[#07050d]"
            style={parallaxStyle}
          >
            <div className="absolute inset-0" style={{
              background: `radial-gradient(ellipse 70% 50% at 50% 45%, rgba(168,85,247,0.22), transparent 60%),
                radial-gradient(ellipse 40% 30% at 50% 80%, rgba(232,121,249,0.12), transparent 70%)`,
            }} />
            <Sparkles density={28} color="#a855f7" level={audio.level} />
            <div className="pointer-events-none absolute top-0 h-[70vh] w-[45vw] max-w-[520px] opacity-25"
              style={{ background: "conic-gradient(from 180deg at 50% 0%, transparent 0deg, rgba(192,132,252,0.35) 20deg, transparent 40deg, transparent 320deg, rgba(232,121,249,0.25) 340deg, transparent 360deg)", filter: "blur(10px)" }} />

            <motion.div className="relative z-10 flex flex-col items-center" style={{ scale: 1 + audio.level * 0.03 }}>
              <p className="mb-6 font-mono text-[11px] tracking-[0.55em] text-purple-300/70">GLL // AURA SIGNAL</p>
              <div className="relative mb-8 flex items-center justify-center"
                style={{ width: 260, height: 260, filter: `drop-shadow(0 0 ${clamp(audio.level * 18, 0, 12)}px rgba(168,85,247,0.75))` }}
              >
                <div className="absolute inset-0 rounded-full"
                  style={{ background: "radial-gradient(circle at 50% 50%, rgba(192,132,252,0.35), rgba(168,85,247,0.08) 45%, transparent 70%)", filter: "blur(8px)" }} />
                <svg viewBox="0 0 220 220" className="relative h-full w-full" aria-label="Luxurium emblem">
                  <defs>
                    <radialGradient id="luxCore2" cx="50%" cy="45%" r="50%">
                      <stop offset="0%" stopColor="#f5d0fe" stopOpacity="0.95" />
                      <stop offset="35%" stopColor="#c084fc" stopOpacity="0.9" />
                      <stop offset="100%" stopColor="#7c3aed" stopOpacity="0.2" />
                    </radialGradient>
                    <linearGradient id="luxRing2" x1="0%" y1="0%" x2="100%" y2="100%">
                      <stop offset="0%" stopColor="#e879f9" />
                      <stop offset="100%" stopColor="#a855f7" />
                    </linearGradient>
                    <filter id="luxGlow2" x="-30%" y="-30%" width="160%" height="160%">
                      <feGaussianBlur stdDeviation="4" result="blur" />
                      <feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge>
                    </filter>
                  </defs>
                  <g filter="url(#luxGlow2)">
                    <circle cx="110" cy="110" r="82" fill="none" stroke="url(#luxRing2)" strokeWidth="1.2" opacity="0.9" />
                    <circle cx="110" cy="110" r="64" fill="none" stroke="#c084fc" strokeWidth="0.8" opacity="0.6" />
                    <polygon points="110,20 166,54 166,144 110,188 54,144 54,54" fill="none" stroke="url(#luxRing2)" strokeWidth="1.4" />
                    <polygon points="110,40 145,60 145,126 110,150 75,126 75,60" fill="rgba(168,85,247,0.08)" stroke="#e879f9" strokeWidth="1" opacity="0.95" />
                    <polygon points="110,60 130,70 130,118 110,130 90,118 90,70" fill="url(#luxCore2)" stroke="#f5d0fe" strokeWidth="0.8" />
                    <circle cx="110" cy="110" r="8" fill="#f5f3ff" />
                    {[0, 60, 120, 180, 240, 300].map((a) => {
                      const r = (a * Math.PI) / 180;
                      const x1 = 110 + Math.cos(r) * 42; const y1 = 110 + Math.sin(r) * 42;
                      const x2 = 110 + Math.cos(r) * 72; const y2 = 110 + Math.sin(r) * 72;
                      return <line key={a} x1={x1} y1={y1} x2={x2} y2={y2} stroke="#e879f9" strokeWidth="1" opacity="0.7" />;
                    })}
                  </g>
                </svg>
                <div className="absolute inset-0 rounded-full animate-spin [animation-duration:18s]" style={{ border: "1px solid rgba(232,121,249,0.18)" }} />
              </div>

              <h1 className="mb-2 text-center font-serif text-5xl tracking-[0.12em] text-[#f5f3ff] sm:text-6xl"
                style={{ textShadow: "0 0 28px rgba(168,85,247,0.75), 0 0 60px rgba(232,121,249,0.35)" }}>
                LUXURIUM
              </h1>
              <p className="mb-10 font-mono text-xs tracking-[0.4em] text-purple-200/60">VIOLET CROWN // AURA SOVEREIGN</p>

              <div className="flex flex-col items-center gap-4 sm:flex-row">
                <button onClick={handleEnter}
                  className="group relative overflow-hidden rounded-full border px-10 py-3 font-mono text-xs tracking-[0.35em] text-[#f5f3ff] transition-all duration-300 hover:scale-[1.03]"
                  style={{ borderColor: "rgba(168,85,247,0.55)", background: "linear-gradient(135deg, rgba(168,85,247,0.28), rgba(232,121,249,0.12))", boxShadow: "0 0 24px rgba(168,85,247,0.35), inset 0 0 20px rgba(192,132,252,0.12)" }}
                >
                  <span className="relative z-10">{audio.playing ? "ENTER" : "ENTER / PLAY"}</span>
                  <span className="pointer-events-none absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/20 to-transparent transition-transform duration-700 group-hover:translate-x-full" />
                </button>
              </div>

              <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
                <button onClick={handleStadium}
                  className="rounded-full border border-fuchsia-400/30 bg-fuchsia-500/5 px-5 py-2 font-mono text-[10px] tracking-[0.28em] text-fuchsia-100/80 transition hover:bg-fuchsia-500/15 hover:text-fuchsia-50"
                >
                  SCENE II · STADIUM / LUX
                </button>
              </div>

              <p className="mt-6 max-w-md text-center font-mono text-[10px] leading-relaxed tracking-[0.18em] text-purple-300/40">
                {audio.mode === "file" ? "AUDIO: FILE LOOP" : audio.mode === "synth" ? "AUDIO: SYNTH PLACEHOLDER" : "AUDIO READY ON ENTRY"} · SCREEN REACTS TO BASS
              </p>
            </motion.div>

            {showLuxStar && (
              <motion.div
                initial={{ opacity: 0, scale: 0.5, y: 30 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                transition={{ delay: 0.3, duration: 1.2 }}
                className="absolute bottom-16 left-1/2 -translate-x-1/2 flex flex-col items-center"
              >
                <div className="relative mb-2 flex items-center justify-center rounded-full bg-gradient-to-br from-purple-600/30 to-indigo-800/40 p-1"
                  style={{ boxShadow: "0 0 30px rgba(168,85,247,0.6), 0 0 60px rgba(232,121,249,0.3)" }}
                >
                  <div className="absolute inset-0 rounded-full animate-pulse" style={{ background: "radial-gradient(circle, rgba(168,85,247,0.4), transparent 60%)" }} />
                  <svg viewBox="0 0 100 100" className="h-12 w-12" style={{ filter: "drop-shadow(0 0 8px rgba(168,85,247,0.8))" }}>
                    <circle cx="50" cy="50" r="20" fill="url(#luxCore2)" />
                    <circle cx="50" cy="50" r="8" fill="#f5f3ff" />
                    {[0, 72, 144, 216, 288].map((deg, i) => {
                      const a = deg * Math.PI / 180;
                      return <line key={i} x1="50" y1="50" x2={50 + Math.cos(a) * 28} y2={50 + Math.sin(a) * 28} stroke="#e879f9" strokeWidth="1.5" opacity="0.8" />;
                    })}
                  </svg>
                </div>
                <p className="font-mono text-[10px] text-purple-200/80">LUX</p>
              </motion.div>
            )}
          </motion.div>
        )}

        {scene === "aristocracy" && (
          <AristocracyScene onBack={handleBack} audio={audio} sceneChange={setScene} />
        )}

        {scene === "stadium" && (
          <StadiumScene onBack={handleBack} audio={audio} lanyard={lanyard} gallery={GALLERY} sceneChange={setScene} />
        )}
      </AnimatePresence>
    </div>
  );
}

function Sparkles({ density = 26, color = "#c084fc", level = 0 }: { density?: number; color?: string; level?: number }) {
  const dots = useMemo(
    () => Array.from({ length: density }, (_, i) => ({
      id: i,
      left: `${(i * 37) % 100}%`,
      top: `${(i * 53) % 100}%`,
      size: 1.5 + (i % 3) * 0.8,
      delay: (i % 10) * 0.35,
      dur: 2.8 + (i % 5) * 0.6,
      opacity: 0.18 + level * 0.25 + (i % 5) * 0.1,
    })),
    [density, level]
  );
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      {dots.map((d) => (
        <span
          key={d.id}
          className="absolute rounded-full"
          style={{
            left: d.left, top: d.top, width: d.size, height: d.size,
            background: color,
            boxShadow: `0 0 12px ${color}, 0 0 24px ${color}`,
            opacity: d.opacity,
            animation: `luxTwinkle ${d.dur}s ease-in-out ${d.delay}s infinite`,
          }}
        />
      ))}
    </div>
  );
}

function AristocracyScene({ onBack, audio, sceneChange }: {
  onBack: () => void;
  audio: AudioController;
  sceneChange: (s: Scene) => void;
}) {
  const [particles, setParticles] = useState<Array<{ x: number; y: number; vx: number; vy: number; l: number; color: string }>>([]);
  const [showLightning, setShowLightning] = useState(false);
  const clickRef = useRef<HTMLDivElement>(null);
  const treeGroup = useRef<SVGSVGElement>(null);

  useEffect(() => {
    type Particle = { x: number; y: number; vx: number; vy: number; l: number; color: string };
    const handleClick = (e: MouseEvent) => {
      if (!clickRef.current) return;
      const rect = clickRef.current.getBoundingClientRect();
      const cx = (e.clientX - rect.left) / rect.width;
      const cy = (e.clientY - rect.top) / rect.height;
      const newParticles: Particle[] = [];
      for (let i = 0; i < 35; i++) {
        newParticles.push({
          x: cx * 100 + (Math.random() - 0.5) * 20,
          y: cy * 100 + (Math.random() - 0.5) * 20,
          vx: (Math.random() - 0.5) * 12 + (Math.random() - 0.5) * 6,
          vy: -Math.random() * 30 - 10,
          l: 10 + Math.random() * 20,
          color: Math.random() > 0.7 ? "#e879f9" : Math.random() > 0.5 ? "#a855f7" : "#c084fc",
        });
      }
      setParticles(newParticles);
      setShowLightning(true);
      setTimeout(() => setShowLightning(false), 800);
      setTimeout(() => setParticles([]), 2000);
    };

    const handleMouseEnter = () => {
      if (!clickRef.current) return;
      clickRef.current.addEventListener("click", handleClick);
    };

    const handleMouseLeave = () => {
      if (!clickRef.current) return;
      clickRef.current.removeEventListener("click", handleClick);
    };

    const root = clickRef.current?.parentElement;
    root?.addEventListener("mouseenter", handleMouseEnter);
    root?.addEventListener("mouseleave", handleMouseLeave);
    return () => {
      root?.removeEventListener("mouseenter", handleMouseEnter);
      root?.removeEventListener("mouseleave", handleMouseLeave);
    };
  }, [setParticles]);

  return (
    <motion.div
      className="relative flex min-h-screen w-full flex-col items-center justify-center overflow-hidden bg-[#07050d]"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 1, ease: "easeOut" }}
    >
      <div className="absolute inset-0" style={{
        background: "radial-gradient(ellipse 80% 60% at 50% 40%, rgba(168,85,247,0.15), transparent 65%), radial-gradient(ellipse 50% 40% at 50% 30%, rgba(232,121,249,0.1), transparent 75%)",
      }} />
      <Sparkles density={20} color="#a855f7" level={audio.level} />

      {/* dark tree silhouette with purple sphere */}
      <svg viewBox="0 0 400 300" className="relative mb-12 h-[300px] w-[400px]" aria-label="Aristocracy tree">
        <defs>
          <radialGradient id="sphereGlow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#f5d0fe" stopOpacity="0.95" />
            <stop offset="40%" stopColor="#c084fc" stopOpacity="0.8" />
            <stop offset="100%" stopColor="#7c3aed" stopOpacity="0.2" />
          </radialGradient>
          <filter id="glowFx">
            <feGaussianBlur stdDeviation="3" result="blur" />
            <feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge>
          </filter>
          <filter id="lightning">
            <feGaussianBlur stdDeviation="1" result="blur" />
            <feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge>
          </filter>
        </defs>
        <g filter="url(#glowFx)">
          {/* stylized dark tree */}
          <path d="M200 250 C180 220, 160 180, 150 140 C140 100, 180 80, 200 90 C220 80, 260 100, 250 140 C240 180, 220 220, 200 250 Z" fill="#110d1a" stroke="#2d1b3a" strokeWidth="1.5" />
          <circle cx="200" cy="150" r="35" fill="url(#sphereGlow)" stroke="#a855f7" strokeWidth="1.5" />
        </g>
        {/* lightning arcs */}
        {showLightning && (
          <g key="lightning" opacity="0.8">
            {[0, 72, 144, 216, 288].map((deg, i) => {
              const a = (deg * Math.PI) / 180;
              return (
                <path
                  key={i}
                  d={`M200 120 L${200 + Math.cos(a) * 45} ${100 + Math.sin(a) * 45} L${200 + Math.cos(a) * 80} ${80 + Math.sin(a) * 80}`}
                  stroke="#e879f9"
                  strokeWidth="1.8"
                  fill="none"
                  className="animate-pulse"
                  style={{ animationDuration: 0.8 + i * 0.1 + "s" }}
                />
              );
            })}
          </g>
        )}
      </svg>

      <div ref={clickRef} className="relative cursor-pointer">
        <h1
          className="font-display text-6xl font-bold tracking-[0.12em] text-[#f5f3ff] sm:text-7xl"
          style={{
            textShadow: "0 0 24px rgba(168,85,247,0.8), 0 0 48px rgba(232,121,249,0.5), 0 0 8px rgba(110, 20, 150, 0.6)",
            background: "linear-gradient(90deg, #a855f7, #e879f9, #c084fc)",
            WebkitBackgroundClip: "text",
            WebkitTextFillColor: "transparent",
          }}
        >
          ARISTOCRACY
        </h1>
        <div className="absolute -inset-4 rounded-2xl bg-gradient-to-r from-purple-600/20 via-fuchsia-500/20 to-indigo-600/20 opacity-50 blur-xl" />
      </div>

      <div className="mt-8 flex gap-4">
        <button onClick={onBack} className="rounded-full border border-purple-400/40 bg-purple-500/10 px-6 py-2 font-mono text-sm text-purple-200/80 transition hover:bg-purple-500/20 hover:text-purple-100">
          BACK
        </button>
        <button onClick={() => sceneChange("stadium")} className="rounded-full border border-fuchsia-400/40 bg-fuchsia-500/10 px-6 py-2 font-mono text-sm text-fuchsia-200/80 transition hover:bg-fuchsia-500/20 hover:text-fuchsia-100">
          SCENE II · STADIUM
        </button>
      </div>

      {/* particle canvas */}
      <ParticlesCanvas particles={particles} />
    </motion.div>
  );
}

function ParticlesCanvas({ particles }: { particles: Array<{ x: number; y: number; vx: number; vy: number; l: number; color: string }> }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const animRef = useRef<number>(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const render = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      for (const p of particles) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.l / 2, 0, Math.PI * 2);
        ctx.fillStyle = p.color;
        ctx.globalAlpha = 0.7;
        ctx.fill();
      }
      animRef.current = requestAnimationFrame(render);
    };

    canvas.width = 600;
    canvas.height = 400;
    render();

    return () => {
      if (animRef.current) cancelAnimationFrame(animRef.current);
    };
  }, [particles]);

  return <canvas ref={canvasRef} className="pointer-events-none absolute top-0 left-[-100px] h-[300px] w-[600px]" />;
}

function StadiumScene({ onBack, audio, lanyard, gallery, sceneChange }: {
  onBack: () => void;
  audio: AudioController;
  lanyard: LanyardState;
  gallery: readonly string[];
  sceneChange: (s: Scene) => void;
}) {
  const [ready, setReady] = useState(false);
  const spotlights = useMemo(() => Array.from({ length: 4 }, (_, i) => i), []);

  useEffect(() => {
    setReady(true);
  }, []);

  const avatarDisplay = lanyard.avatarUrl || FALLBACK_AVATAR;

  return (
    <motion.div
      className="relative flex min-h-screen w-full flex-col items-center justify-center overflow-hidden bg-[#07050d]"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 1, ease: "easeOut" }}
    >
      <div className="absolute inset-0" style={{
        background: `
          radial-gradient(ellipse 120% 100% at 50% 10%, transparent 40%, #07050d 60%),
          radial-gradient(ellipse 80% 60% at 30% 100%, rgba(168,85,247,0.08), transparent 50%),
          radial-gradient(ellipse 80% 60% at 70% 100%, rgba(232,121,249,0.08), transparent 50%)
        `,
      }} />
      <Sparkles density={24} color="#a855f7" level={audio.level} />

      {/* stadium spotlights */}
      {spotlights.map((i) => (
        <div
          key={i}
          className="absolute"
          style={{
            top: "15%",
            left: `${15 + i * 70}%`,
            width: "8px",
            height: "60vh",
            background: `linear-gradient(to bottom, rgba(168,85,247,0.4), rgba(232,121,249,0.15), transparent)`,
            filter: "blur(8px)",
            transform: `rotate(${(i * 45) + 15}deg)`,
          }}
        />
      ))}

      {/* animated audience silhouettes on sides */}
      <div className="absolute bottom-8 left-4 right-4 flex justify-between overflow-hidden pointer-events-none">
        {[...Array(6)].map((_, i) => (
          <div
            key={i}
            className="h-8 w-4 rounded-t-sm bg-purple-900/40"
            style={{
              animationDelay: `${i * 0.2}s`,
              animation: "pulse 1.2s ease-in-out infinite",
            }}
          />
        ))}
      </div>

      <div className="relative mb-12 flex w-[90%] flex-col items-center justify-center">
        {/* floating screens */}
        <div className="absolute top-1/2 flex w-full justify-center">
          <div className="relative flex flex-col items-center">
            {[0, 1, 2].map((i) => (
              <motion.div
                key={i}
                className="absolute"
                initial={{ opacity: 0, scale: 0.8, rotate: i % 2 ? 2 : -2 }}
                animate={{ opacity: 1, scale: 1, rotate: 0 }}
                transition={{ delay: 0.2 + i * 0.15, duration: 0.8 }}
                style={{
                  width: "140px",
                  height: "100px",
                  left: `${-220 + i * 140}px`,
                  top: "0",
                }}
              >
                <div className="relative h-full w-full rounded-xl overflow-hidden shadow-[0_0_30px_rgba(168,85,247,0.6)]"
                  style={{
                    border: "1px solid rgba(168,85,247,0.3)",
                    background: "linear-gradient(135deg, rgba(10,5,13,0.9), rgba(25,10,20,0.7))",
                    boxShadow: "0 0 20px rgba(168,85,247,0.3), inset 0 0 15px rgba(232,121,249,0.2)",
                  }}
                >
                  <img src={avatarDisplay} alt="Luxurium Discord PFP" className="h-full w-full object-cover transition-all duration-300 hover:scale-105"
                    style={{ filter: "drop-shadow(0 0 8px rgba(168,85,247,0.6))", border: "2px solid rgba(168,85,247,0.4)" }}
                  />
                  <div className="absolute inset-0 rounded-xl" style={{
                    border: "1px solid rgba(232,121,249,0.4)",
                    boxShadow: "0 0 12px rgba(168,85,247,0.3)",
                    animation: "luxPulse 3s ease-in-out infinite",
                  }} />
                </div>
              </motion.div>
            ))}
          </div>
        </div>

        {/* central screen displays */}
        <motion.div className="relative" initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 1 }}>
          <h1 className="font-display text-5xl font-bold tracking-[0.12em] text-[#f5f3ff] sm:text-6xl"
            style={{
              textShadow: "0 0 30px rgba(168,85,247,0.8), 0 0 60px rgba(232,121,249,0.5)",
              background: "linear-gradient(90deg, #a855f7, #e879f9, #c084fc)",
              WebkitBackgroundClip: "text",
              WebkitTextFillColor: "transparent",
            }}
          >
            LUX
          </h1>
        </motion.div>
      </div>

      {/* background gallery arches */}
      <div className="absolute inset-0 -z-10">
        {[...Array(3)].map((_, row) => {
          const angle = row * 120;
          return gallery.map((img, i) => {
            const idx = row * gallery.length + i;
            const rot = angle + i * 30;
            return (
              <motion.div
                key={idx}
                className="absolute"
                initial={{ opacity: 0, scale: 0.8 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ delay: idx * 0.08 }}
                style={{
                  width: "200px",
                  height: "140px",
                  left: "50%",
                  top: "50%",
                  transform: `translate(-50%, -50%) rotate(${rot}deg) translate3d(${Math.cos(rot * Math.PI / 180) * 180}px, ${Math.sin(rot * Math.PI / 180) * -120}px, 0)`,
                }}
              >
                <div className="relative h-full w-full overflow-hidden rounded-2xl shadow-[0_0_40px_rgba(168,85,247,0.4)]"
                  style={{
                    border: "1px solid rgba(168,85,247,0.25)",
                    background: "rgba(10,5,13,0.8)",
                    backdropFilter: "blur(8px)",
                  }}
                >
                  <img src={img} alt={`Lux ${idx + 1}`} className="h-full w-full object-cover transition-all duration-300 hover:scale-105"
                    style={{ filter: "brightness(0.7) saturate(0.8)" }}
                  />
                  <div className="absolute inset-0 rounded-2xl border border-purple-500/20" style={{
                    boxShadow: "0 0 20px rgba(168,85,247,0.3), inset 0 0 10px rgba(232,121,249,0.2)",
                    animation: "luxPulse 2.5s ease-in-out infinite",
                  }} />
                </div>
              </motion.div>
            );
          });
        })}
      </div>

      <div className="mt-12 flex gap-4">
        <button onClick={onBack} className="rounded-full border border-purple-400/40 bg-purple-500/10 px-6 py-2 font-mono text-sm text-purple-200/80 transition hover:bg-purple-500/20 hover:text-purple-100">
          BACK
        </button>
        <button onClick={() => sceneChange("aristocracy")} className="rounded-full border border-indigo-400/40 bg-indigo-500/10 px-6 py-2 font-mono text-sm text-indigo-200/80 transition hover:bg-indigo-500/20 hover:text-indigo-100">
          SCENE I · ARISTOCRACY
        </button>
      </div>
    </motion.div>
  );
}