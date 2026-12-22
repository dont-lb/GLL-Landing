"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import {
  OrbitControls,
  Environment,
  ContactShadows,
  Float,
  Sparkles,
  Text,
  CameraControls,
  useTexture,
} from "@react-three/drei";
import { AnimatePresence, motion } from "framer-motion";
import type { Member } from "@/data/members";
import { EffectComposer, Bloom, Vignette, ChromaticAberration, DepthOfField } from "@react-three/postprocessing";
import * as THREE from "three";

type SceneType = "menu" | "aristocracy" | "stadium";

const MUSIC_PATH = "/audio/lux/theme.mp3";

const GALLERY_IMAGES = [
  "/images/members/lux/char-01.jpg",
  "/images/members/lux/char-02.jpg",
  "/images/members/lux/char-03.jpg",
  "/images/members/lux/char-04.jpg",
  "/images/members/lux/char-05.jpg",
  "/images/members/lux/char-06.jpg",
] as const;

// Palette: Strictly Purple/Violet
const COLORS = {
  deepVioletBlack: "#07050d",
  darkPurple: "#1a0d2a",
  violetMidnight: "#1e293b",
  lavenderPurple: "#a855f7",
  electricPurple: "#8b5cf6",
  magentaLila: "#e879f9",
  luminousLavender: "#c084fc",
  icyVioletWhite: "#f5f3ff",
  neonViolet: "#d8b4fe",
  softViolet: "#ddd6fe",
};

export function LuxProfile({ member }: { member: Member }) {
  const [scene, setScene] = useState<SceneType>("menu");
  const [audio, setAudio] = useState<HTMLAudioElement | null>(null);
  const [audioReady, setAudioReady] = useState(false);
  const [audioLevel, setAudioLevel] = useState(0);
  const [beatTrigger, setBeatTrigger] = useState(0);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const rafRef = useRef<number>();
  const lastBeatTimeRef = useRef<number>(0);

  const menuEnter = useCallback(() => {
    setScene("aristocracy");
  }, []);

  const menuGoToStadium = useCallback(() => {
    setScene("stadium");
  }, []);

  const goBack = useCallback(() => {
    if (scene === "aristocracy") setScene("menu");
    else if (scene === "stadium") setScene("aristocracy");
  }, [scene]);

  // Audio setup
  useEffect(() => {
    const setupAudio = async () => {
      try {
        const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
        audioContextRef.current = ctx;

        const analyser = ctx.createAnalyser();
        analyser.fftSize = 512;
        analyser.smoothingTimeConstant = 0.85;
        analyserRef.current = analyser;

        const gainNode = ctx.createGain();
        gainNode.gain.value = 0.3;

        analyser.connect(gainNode);
        gainNode.connect(ctx.destination);

        // Check if audio file exists
        const fetchAudio = async () => {
          try {
            const response = await fetch(MUSIC_PATH, { method: "HEAD" });
            if (!response.ok) return false;
          } catch {
            return false;
          }

          const audioEl = new Audio(MUSIC_PATH);
          audioEl.loop = true;
          audioEl.volume = 0.4;
          audioEl.crossOrigin = "anonymous";

          const source = ctx.createMediaElementSource(audioEl);
          source.connect(analyser);

          await audioEl.play();
          setAudio(audioEl);
          setAudioReady(true);
          return true;
        };

        const hasAudio = await fetchAudio();
        if (!hasAudio) {
          setAudioReady(true);
        }
      } catch {
        setAudioReady(true);
      }
    };

    setupAudio();

    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (audioContextRef.current) {
        audioContextRef.current.close();
      }
    };
  }, []);

  // Audio analysis loop - enhanced beat detection
  useEffect(() => {
    if (!audioReady || !analyserRef.current) return;

    const data = new Uint8Array(analyserRef.current.frequencyBinCount);
    let lastAmplitude = 0;

    const tick = () => {
      if (analyserRef.current) {
        analyserRef.current.getByteFrequencyData(data);

        // Bass frequencies (0-12) for low-end energy
        const bassSum = data.slice(0, 12).reduce((a, b) => a + b, 0) / 12;
        const amplitude = bassSum / 128;
        setAudioLevel((prev) => prev + (amplitude - prev) * 0.15);

        // Beat detection - trigger on strong bass peaks
        const threshold = 0.4;
        if (amplitude > threshold && lastAmplitude <= threshold && Date.now() - lastBeatTimeRef.current > 300) {
          setBeatTrigger((t) => t + 1);
          lastBeatTimeRef.current = Date.now();
        }
        lastAmplitude = amplitude;
      }
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [audioReady]);

  // Lanyard integration with WebSocket support
  const lanyardData = useLanyardData(member.integrations?.lanyardUserId, member.displayName);

  return (
    <div style={{ perspective: 1500, minHeight: "100vh", background: COLORS.deepVioletBlack, overflow: "hidden" }}>
      <AnimatePresence mode="wait">
        {scene === "menu" && (
          <MenuScene
            key="menu"
            audioLevel={audioLevel}
            beatTrigger={beatTrigger}
            onEnter={menuEnter}
          />
        )}

        {scene === "aristocracy" && (
          <AristocracyScene
            key="aristocracy"
            audioLevel={audioLevel}
            beatTrigger={beatTrigger}
            onBack={goBack}
            onGoToStadium={menuGoToStadium}
            lanyardData={lanyardData}
          />
        )}

        {scene === "stadium" && (
          <StadiumScene
            key="stadium"
            audioLevel={audioLevel}
            beatTrigger={beatTrigger}
            onBack={goBack}
            lanyardData={lanyardData}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

// Custom hook for Lanyard API with WebSocket support
function useLanyardData(userId?: string, fallbackName: string = "Luxurium") {
  const [data, setData] = useState<{ avatar: string | null; displayName: string | null }>({
    avatar: null,
    displayName: null,
  });

  useEffect(() => {
    if (!userId) return;

    let alive = true;
    let ws: WebSocket | null = null;
    const controller = new AbortController();

    const fetchData = async () => {
      try {
        const res = await fetch(`https://api.lanyard.rest/v1/users/${userId}`, {
          signal: controller.signal,
          cache: "no-store",
        });
        if (!res.ok || !alive) return;
        const json = (await res.json()) as any;
        const u = json?.data?.discord_user;
        if (!alive || !u) return;

        let avatarUrl: string | null = null;
        if (u.avatar) {
          const ext = u.avatar.startsWith("a_") ? "gif" : "png";
          avatarUrl = `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.${ext}?size=512`;
        } else {
          // Fallback to local avatar
          avatarUrl = "/images/members/lux/char-01.jpg";
        }

        setData({
          avatar: avatarUrl,
          displayName: u.global_name || u.username || null,
        });
      } catch {
        // Handle silently - use fallback
        if (alive) {
          setData({
            avatar: "/images/members/lux/char-01.jpg",
            displayName: fallbackName,
          });
        }
      }
    };

    // Try WebSocket for real-time updates (if supported)
    try {
      ws = new WebSocket("wss://api.lanyard.rest/v1/lists");
      ws.onopen = () => {
        ws?.send(JSON.stringify({ op: 2, d: { subscriptions: [`${userId}`] } }));
      };
      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.t === "PROFILE_UPDATE") {
            fetchData();
          }
        } catch {
          // Ignore malformed messages
        }
      };
    } catch {
      // WebSocket not supported, fall back to polling
    }

    fetchData();
    const interval = setInterval(fetchData, 30000);

    return () => {
      alive = false;
      controller.abort();
      clearInterval(interval);
      if (ws) ws.close();
    };
  }, [userId, fallbackName]);

  return data;
}

// ============================================================================
// MENU SCENE - 2022 Style
// ============================================================================

function MenuScene({ audioLevel, beatTrigger, onEnter }: {
  audioLevel: number;
  beatTrigger: number;
  onEnter: () => void;
}) {
  const [hovered, setHovered] = useState(false);

  return (
    <div className="fixed inset-0">
      <Canvas camera={{ position: [0, 0, 6], fov: 45 }}>
        <color attach="background" args={[COLORS.deepVioletBlack]} />

        {/* Ambient lights */}
        <ambientLight intensity={0.2} color={COLORS.lavenderPurple} />
        <ambientLight intensity={0.1} color={COLORS.icyVioletWhite} />

        {/* Main directional lights with audio reactivity */}
        <directionalLight
          position={[10 * Math.sin(Date.now() * 0.0005), 10, 10 * Math.cos(Date.now() * 0.0005)]}
          intensity={0.8 + audioLevel * 0.5 + beatTrigger * 0.3}
          color={COLORS.magentaLila}
        />
        <directionalLight
          position={[-5, 5, -5]}
          intensity={0.4 + audioLevel * 0.3}
          color={COLORS.electricPurple}
        />

        {/* Floating Central Object */}
        <CentralFloatingObject audioLevel={audioLevel} beatTrigger={beatTrigger} hovered={hovered} />

        {/* Particle field */}
        <ParticleField audioLevel={audioLevel} count={200} />

        {/* Contact shadows */}
        <ContactShadows
          position={[0, 0, 0]}
          opacity={0.3}
          scale={15}
          blur={3}
          color={COLORS.electricPurple}
        />

        {/* Environment */}
        <Environment preset="dusk" />

        {/* Postprocessing */}
        <EffectComposer>
          <Bloom
            luminanceThreshold={0.1}
            luminanceSmoothing={0.2}
            height={300}
            intensity={0.8 + audioLevel * 0.3}
          />
          <Vignette intensity={0.5} opacity={[0, 0.5]} />
          <ChromaticAberration aberrationIntensity={0.01 + audioLevel * 0.005} />
        </EffectComposer>

        {/* Controls */}
        <OrbitControls
          enableZoom={false}
          enablePan={false}
          autoRotate={false}
          maxPolarAngle={Math.PI / 2}
          minPolarAngle={Math.PI / 3}
        />
      </Canvas>

      {/* UI Overlay */}
      <motion.div
        className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none"
        initial={{ opacity: 1 }}
        animate={{ opacity: 1 }}
      >
        <motion.h1
          className="text-8xl font-bold text-white mb-12 font-display"
          style={{
            textShadow: `0 0 40px ${COLORS.lavenderPurple}, 0 0 80px ${COLORS.magentaLila}, 0 0 120px ${COLORS.magentaLila}`,
            background: `linear-gradient(90deg, ${COLORS.lavenderPurple}, ${COLORS.magentaLila}, ${COLORS.luminousLavender})`,
            WebkitBackgroundClip: "text",
            WebkitTextFillColor: "transparent",
            animation: `pulseGlow 4s ease-in-out infinite`,
          }}
        >
          LUXURIUM
        </motion.h1>

        <motion.button
          onClick={onEnter}
          className="group relative px-16 py-5 text-2xl font-bold text-white rounded-full bg-gradient-to-r from-purple-600 to-fuchsia-600 hover:from-purple-500 hover:to-fuchsia-500 transition-all duration-300 shadow-[0_0_30px_rgba(168,85,247,0.5)] hover:shadow-[0_0_60px_rgba(168,85,247,0.7)] overflow-hidden"
          whileHover={{ scale: 1.05, rotate: [0, -2, 0, 2, 0] }}
          whileTap={{ scale: 0.95 }}
          style={{
            animation: `buttonGlow 2s ease-in-out infinite`,
          }}
        >
          <span className="relative z-10">ENTER</span>
          <div className="absolute inset-0 bg-gradient-to-r from-pink-500 via-purple-500 to-blue-500 opacity-0 group-hover:opacity-20 transition-opacity" />
        </motion.button>
      </motion.div>

      <style jsx>{`
        @keyframes pulseGlow {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.8; }
        }
        @keyframes buttonGlow {
          0%, 100% { box-shadow: 0 0 20px rgba(168, 85, 247, 0.5); }
          50% { box-shadow: 0 0 40px rgba(232, 121, 249, 0.7); }
        }
      `}</style>
    </div>
  );
}

// Central floating 3D object for menu
function CentralFloatingObject({ audioLevel, beatTrigger, hovered }: {
  audioLevel: number;
  beatTrigger: number;
  hovered: boolean;
}) {
  const meshRef = useRef<THREE.Mesh>(null!);

  useFrame(({ clock }) => {
    if (!meshRef.current) return;

    const time = clock.getElapsedTime();

    // Floating animation with audio reactivity
    const floatY = Math.sin(time * 1.2) * 0.3 + audioLevel * 0.2;
    const rotationY = time * 0.2;
    const rotationX = Math.sin(time * 0.5) * 0.1;

    // Beat-triggered shake
    const shake = beatTrigger > 0 ? Math.sin(time * 50) * 0.05 : 0;

    meshRef.current.position.y = floatY;
    meshRef.current.rotation.x = rotationX;
    meshRef.current.rotation.y = rotationY;
    meshRef.current.scale.setScalar(1 + shake + (hovered ? 0.05 : 0));

    // Pulse material
    if (meshRef.current.material) {
      meshRef.current.material.emissiveIntensity = 0.6 + audioLevel * 0.4 + beatTrigger * 0.1;
    }
  });

  return (
    <Float speed={0.5} rotation={[0.3, 0, 0]} floatingIntensity={0.3}>
      <group>
        {/* Main object - Geometric crystal */}
        <mesh ref={meshRef} position={[0, 0, 0]}>
          <icosahedronGeometry args={[1.5, 4]} />
          <meshStandardMaterial
            color={COLORS.lavenderPurple}
            emissive={COLORS.electricPurple}
            emissiveIntensity={0.6}
            metalness={0.8}
            roughness={0.15}
            transparent
            opacity={0.95}
          />
        </mesh>

        {/* Inner glow sphere */}
        <mesh>
          <sphereGeometry args={[1.2, 32, 32]} />
          <meshBasicMaterial
            color={COLORS.lavenderPurple}
            transparent
            opacity={0.15}
          />
        </mesh>

        {/* Electric sparkles */}
        <Sparkles
          count={150}
          opacity={0.6 + audioLevel * 0.4}
          color={COLORS.magentaLila}
          size={1.5}
          sizeVariance={1}
          fade={true}
          sync={beatTrigger > 0}
        />

        {/* Outer sparkles */}
        <Sparkles
          count={50}
          opacity={0.3}
          color={COLORS.icyVioletWhite}
          size={2}
          sizeVariance={1.5}
        />
      </group>
    </Float>
  );
}

// Particle field component
function ParticleField({ audioLevel, count }: { audioLevel: number; count: number }) {
  const particlesRef = useRef<THREE.Points>(null!);

  const particles = useMemo(() => {
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 40;
      positions[i * 3 + 1] = (Math.random() - 0.5) * 20;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 40;
    }
    return positions;
  }, [count]);

  useFrame(({ clock }) => {
    if (particlesRef.current) {
      const time = clock.getElapsedTime();
      particlesRef.current.rotation.y = time * 0.02;
      particlesRef.current.material.opacity = 0.2 + audioLevel * 0.15;
    }
  });

  return (
    <points ref={particlesRef}>
      <bufferGeometry>
        <bufferAttribute
          attach="attributes-position"
          count={count}
          array={particles}
          itemSize={3}
        />
      </bufferGeometry>
      <pointsMaterial
        color={COLORS.lavenderPurple}
        size={0.3}
        sizeAttenuation={true}
        transparent
        opacity={0.2 + audioLevel * 0.15}
        blending={THREE.AdditiveBlending}
      />
    </points>
  );
}

// ============================================================================
// ARISTOCRACY SCENE - 2021 Finisher Style
// ============================================================================

function AristocracyScene({ audioLevel, beatTrigger, onBack, onGoToStadium, lanyardData }: {
  audioLevel: number;
  beatTrigger: number;
  onBack: () => void;
  onGoToStadium: () => void;
  lanyardData: { avatar: string | null; displayName: string | null };
}) {
  const [clicked, setClicked] = useState(false);
  const [lightningNodes, setLightningNodes] = useState<Array<{ id: number; x: number; y: number; z: number }>>([]);
  const lightningTimeoutRef = useRef<NodeJS.Timeout>();

  useEffect(() => {
    if (clicked) {
      const nodes: Array<{ id: number; x: number; y: number; z: number }> = [];
      for (let i = 0; i < 15 + Math.floor(Math.random() * 10); i++) {
        nodes.push({
          id: i,
          x: (Math.random() - 0.5) * 10,
          y: 1 + Math.random() * 3,
          z: (Math.random() - 0.5) * 5,
        });
      }
      setLightningNodes(nodes);

      if (lightningTimeoutRef.current) clearTimeout(lightningTimeoutRef.current);
      lightningTimeoutRef.current = setTimeout(() => {
        setClicked(false);
        setLightningNodes([]);
      }, 1200);
    }
  }, [clicked]);

  return (
    <div className="fixed inset-0">
      <Canvas camera={{ position: [0, 2, 8], fov: 50 }}>
        <color attach="background" args={[COLORS.deepVioletBlack]} />

        {/* Lights */}
        <ambientLight intensity={0.25} color={COLORS.violetMidnight} />
        <directionalLight
          position={[15, 25, 10]}
          intensity={0.9 + audioLevel * 0.3}
          color={COLORS.magentaLila}
          castShadow
        />
        <directionalLight
          position={[-10, -5, -10]}
          intensity={0.3}
          color={COLORS.lavenderPurple}
        />

        {/* Aristocracy Environment */}
        <AristocracyEnvironment audioLevel={audioLevel} beatTrigger={beatTrigger} />

        {/* Contact Shadows */}
        <ContactShadows position={[0, 0, 0]} opacity={0.25} scale={20} blur={4} color={COLORS.deepPurple} />

        {/* Environment */}
        <Environment preset="sunset" />

        {/* Postprocessing */}
        <EffectComposer>
          <Bloom
            luminanceThreshold={0.1}
            luminanceSmoothing={0.2}
            height={300}
            intensity={0.9 + audioLevel * 0.3}
          />
          <Vignette intensity={0.4} opacity={[0, 0.6]} />
          <ChromaticAberration aberrationIntensity={0.015} />
        </EffectComposer>

        {/* Controls */}
        <OrbitControls
          enableZoom={true}
          enablePan={true}
          minDistance={6}
          maxDistance={15}
          maxPolarAngle={Math.PI / 2.5}
          minPolarAngle={Math.PI / 4}
        />
      </Canvas>

      {/* ARISTOCRACY Title - 3D Text */}
      <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
        <motion.div
          className="cursor-pointer"
          onClick={() => setClicked(true)}
          onDoubleClick={() => setClicked(true)}
        >
          <text3D
            fontSize={2.2}
            depth={0.2}
            bevelEnabled={true}
            bevelThickness={0.08}
            bevelSize={0.04}
            color={COLORS.magentaLila}
            emissive={COLORS.lavenderPurple}
            emissiveIntensity={0.5 + audioLevel * 0.5 + beatTrigger * 0.3}
          >
            ARISTOCRACY
          </text3D>
        </motion.div>

        {/* Lightning effects */}
        {clicked && lightningNodes.map((node) => (
          <LightningStrike key={node.id} x={node.x} y={node.y} z={node.z} audioLevel={audioLevel} />
        ))}
      </div>

      {/* Navigation */}
      <div className="absolute bottom-10 flex gap-4">
        <motion.button
          onClick={onBack}
          className="px-8 py-3 text-lg font-semibold text-white rounded-full bg-black/50 border border-purple-500/50 hover:bg-black/70 transition-all duration-300"
          whileHover={{ scale: 1.05 }}
        >
          MENU
        </motion.button>
        <motion.button
          onClick={onGoToStadium}
          className="px-8 py-3 text-lg font-semibold text-white rounded-full bg-gradient-to-r from-purple-600 to-fuchsia-600 hover:from-purple-500 hover:to-fuchsia-500 transition-all duration-300"
          whileHover={{ scale: 1.05 }}
        >
          STADIUM
        </motion.button>
      </div>
    </div>
  );
}

// Aristocracy 3D Environment
function AristocracyEnvironment({ audioLevel, beatTrigger }: {
  audioLevel: number;
  beatTrigger: number;
}) {
  return (
    <>
      {/* Floating crystalline structures - arranged in a ring */}
      {Array.from({ length: 16 }).map((__, i) => (
        <Float key={i} speed={0.3 + i * 0.05} rotation={[0, 0, 0.5]}>
          <mesh
            position={[
              Math.cos(i * Math.PI * 2 / 16) * 10,
              2 + Math.sin(i * 0.5) * 0.3 + audioLevel * 0.2,
              Math.sin(i * Math.PI * 2 / 16) * 8
            ]}
          >
            <torusGeometry args={[0.4, 0.08, 8, 16]} />
            <meshStandardMaterial
              color={COLORS.lavenderPurple}
              emissive={COLORS.magentaLila}
              emissiveIntensity={0.4 + audioLevel * 0.3 + beatTrigger * 0.2}
              transparent
              opacity={0.7}
              metalness={0.7}
              roughness={0.1}
            />
          </mesh>
        </Float>
      ))}

      {/* Central dark tree/structure */}
      <CentralStructure audioLevel={audioLevel} beatTrigger={beatTrigger} />

      {/* Glowing sphere at top */}
      <mesh position={[0, 8, 0]}>
        <sphereGeometry args={[1.5, 32, 32]} />
        <meshBasicMaterial
          color={COLORS.icyVioletWhite}
          transparent
          opacity={0.2}
        />
        <meshStandardMaterial
          color={COLORS.lavenderPurple}
          emissive={COLORS.electricPurple}
          emissiveIntensity={0.5 + audioLevel * 0.3}
          transparent
          opacity={0.3 + audioLevel * 0.2}
        />
      </mesh>

      {/* Ambient sparkles */}
      <Sparkles
        count={150}
        opacity={0.3 + audioLevel * 0.2}
        color={COLORS.luminousLavender}
        size={1.2}
        sizeVariance={0.8}
      />
    </>
  );
}

// Central dark tree/structure
function CentralStructure({ audioLevel, beatTrigger }: {
  audioLevel: number;
  beatTrigger: number;
}) {
  const trunkRef = useRef<THREE.Group>(null!);

  useFrame(({ clock }) => {
    if (!trunkRef.current) return;
    const time = clock.getElapsedTime();

    // Slight pulsating with audio
    const scale = 1 + 0.05 * Math.sin(time * 2) + audioLevel * 0.02;
    trunkRef.current.scale.setScalar(scale);

    // Trunk material pulse
    if (trunkRef.current.children[0]?.material) {
      trunkRef.current.children[0].material.emissiveIntensity = 0.3 + audioLevel * 0.4 + beatTrigger * 0.2;
    }
  });

  return (
    <group ref={trunkRef} position={[0, 0, 0]}>
      {/* Trunk */}
      <mesh position={[0, -1.5, 0]}>
        <cylinderGeometry args={[0.3, 0.4, 3, 8, 1]} />
        <meshStandardMaterial
          color={COLORS.darkPurple}
          emissive={COLORS.lavenderPurple}
          emissiveIntensity={0.3}
          roughness={0.8}
          metalness={0.2}
        />
      </mesh>

      {/* Branches */}
      {Array.from({ length: 8 }).map((__, i) => {
        const angle = (i / 8) * Math.PI * 2;
        const height = -1 + (i / 7) * 4;
        return (
          <Float key={i} speed={0.4 + i * 0.1} rotation={[0, 0, 0.2]}>
            <mesh position={[
              Math.cos(angle) * 0.5,
              height,
              Math.sin(angle) * 0.5
            ]}>
              <coneGeometry args={[0.2, 0.8, 4]} />
              <meshStandardMaterial
                color={COLORS.violetMidnight}
                emissive={COLORS.electricPurple}
                emissiveIntensity={0.2 + audioLevel * 0.2}
              />
            </mesh>
          </Float>
        );
      })}
    </group>
  );
}

// 3D text component
function text3D({ children, fontSize, depth, bevelEnabled, bevelThickness, bevelSize, color, emissive, emissiveIntensity }: {
  children: React.ReactNode;
  fontSize: number;
  depth: number;
  bevelEnabled: boolean;
  bevelThickness: number;
  bevelSize: number;
  color: string;
  emissive: string;
  emissiveIntensity: number;
}) {
  return (
    <Text
      fontSize={fontSize}
      anchor="center"
      maxLength={10}
      color={color}
      emissive={emissive}
      emissiveIntensity={emissiveIntensity}
    >
      {children as string}
    </Text>
  );
}

// ============================================================================
// STADIUM SCENE - 2023 Finisher Style
// ============================================================================

function StadiumScene({ audioLevel, beatTrigger, onBack, lanyardData }: {
  audioLevel: number;
  beatTrigger: number;
  onBack: () => void;
  lanyardData: { avatar: string | null; displayName: string | null };
}) {
  const cameraControlsRef = useRef<any>(null!);

  // Auto-camera flythrough on mount
  useEffect(() => {
    const timeout = setTimeout(() => {
      if (cameraControlsRef.current) {
        cameraControlsRef.current.setTarget(0, 1, 0, true);
        cameraControlsRef.current.setCamera(0, 4, 15, 0.8, true);
      }
    }, 500);
    return () => clearTimeout(timeout);
  }, []);

  const avatarUrl = lanyardData.avatar || "/images/members/lux/char-01.jpg";

  return (
    <div className="fixed inset-0">
      <Canvas camera={{ position: [0, 5, 12], fov: 45 }}>
        <color attach="background" args={[COLORS.deepVioletBlack]} />

        {/* Lights */}
        <ambientLight intensity={0.3} color={COLORS.lavenderPurple} />
        <ambientLight intensity={0.1} color={COLORS.violetMidnight} />

        {/* Spotlight rig */}
        <StadiumLights audioLevel={audioLevel} beatTrigger={beatTrigger} />

        {/* Stadium environment */}
        <StadiumEnvironment audioLevel={audioLevel} avatarUrl={avatarUrl} />

        {/* Contact Shadows */}
        <ContactShadows position={[0, 0, 0]} opacity={0.2} scale={30} blur={4} color={COLORS.electricPurple} />

        {/* Environment */}
        <Environment preset="dusk" />

        {/* Postprocessing */}
        <EffectComposer>
          <Bloom
            luminanceThreshold={0.1}
            luminanceSmoothing={0.2}
            height={400}
            intensity={0.8 + audioLevel * 0.3}
          />
          <Vignette intensity={0.5} opacity={[0, 0.7]} />
          <DepthOfField focusDistance={0} bokehScale={0.5} />
        </EffectComposer>

        {/* Controls */}
        <CameraControls ref={cameraControlsRef} />
      </Canvas>

      {/* LUX title visible from above */}
      <LuxTitleAbove />

      {/* Navigation */}
      <div className="absolute bottom-10 flex gap-4">
        <motion.button
          onClick={onBack}
          className="px-8 py-3 text-lg font-semibold text-white rounded-full bg-black/50 border border-purple-500/50 hover:bg-black/70 transition-all duration-300"
          whileHover={{ scale: 1.05 }}
        >
          ARISTOCRACY
        </motion.button>
      </div>
    </div>
  );
}

// Stadium lights with spotlights
function StadiumLights({ audioLevel, beatTrigger }: {
  audioLevel: number;
  beatTrigger: number;
}) {
  return (
    <>
      {Array.from({ length: 6 }).map((__, i) => (
        <group key={i}>
          <mesh position={[0, 15, 0]}>
            <spotLight
              angle={0.4}
              penumbra={0.6}
              intensity={1.2 + audioLevel + beatTrigger * 0.5}
              color={COLORS.magentaLila}
              distance={60}
              decay={1.5}
              position={[Math.cos(i * Math.PI * 2 / 6) * 20, 18, Math.sin(i * Math.PI * 2 / 6) * 20]}
            />
            <mesh position={[-2, 0, 0]}>
              <sphereGeometry args={[0.4, 12, 12]} />
              <meshBasicMaterial
                color={COLORS.lavenderPurple}
                emissive={COLORS.electricPurple}
                emissiveIntensity={0.5}
              />
            </mesh>
          </mesh>
        </group>
      ))}
    </>
  );
}

// Stadium environment with audience and screens
function StadiumEnvironment({ audioLevel, avatarUrl }: {
  audioLevel: number;
  avatarUrl: string;
}) {
  const [textures] = useTexture([avatarUrl]);

  return (
    <>
      {/* Central stage */}
      <mesh position={[0, 1.2, 0]} receiveShadow>
        <boxGeometry args={[4, 0.5, 4]} />
        <meshStandardMaterial
          color={COLORS.deepVioletBlack}
          metalness={0.9}
          roughness={0.1}
          emissive={COLORS.lavenderPurple}
          emissiveIntensity={0.2}
        />
      </mesh>

      {/* Main screen */}
      <mesh position={[0, 3.5, 0.1]}>
        <boxGeometry args={[8, 4, 0.2]} />
        <meshStandardMaterial
          color={0x111111}
          metalness={0.8}
          roughness={0.1}
          emissive={COLORS.lavenderPurple}
          emissiveIntensity={0.4}
          map={textures[0]}
        />
      </mesh>

      {/* Avatar screens */}
      {GALLERY_IMAGES.map((img, i) => (
        <mesh key={i} position={[-10 + i * 5, 3, 1.5]}>
          <boxGeometry args={[3, 2, 0.15]} />
          <meshStandardMaterial
            color={0x111111}
            metalness={0.7}
            roughness={0.2}
            emissive={COLORS.lavenderPurple}
            emissiveIntensity={0.3}
            map={new THREE.TextureLoader().load(img)}
          />
        </mesh>
      ))}

      {/* Ground */}
      <mesh position={[0, 0, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[100, 100]} />
        <meshStandardMaterial
          color={COLORS.darkPurple}
          emissive={COLORS.deepVioletBlack}
          emissiveIntensity={0.5}
        />
      </mesh>

      {/* Ambient sparkles */}
      <Sparkles
        count={300}
        opacity={0.3 + audioLevel * 0.2}
        color={COLORS.luminousLavender}
        size={0.8}
        sizeVariance={0.5}
      />
    </>
  );
}

// Optimized instanced audience
function InstancedAudience({ audioLevel }: { audioLevel: number }) {
  const { count } = useState(100);
  const meshRef = useRef<THREE.InstancedMesh>(null!);

  const dummy = useMemo(() => new THREE.Object3D(), []);
  const colors = useMemo(() => [
    COLORS.darkPurple,
    COLORS.violetMidnight,
    COLORS.deepVioletBlack,
  ], []);

  useFrame(({ clock }) => {
    const time = clock.getElapsedTime();
    if (meshRef.current) {
      for (let i = 0; i < count; i++) {
        const scale = 0.8 + audioLevel * 0.2;
        dummy.position.set(
          (Math.random() - 0.5) * 50,
          0.7,
          (Math.random() - 0.5) * 80
        );
        dummy.rotation.y = Math.sin(time + i) * 0.1;
        dummy.scale.setScalar(scale);
        dummy.updateMatrix();
        meshRef.current.setMatrixAt(i, dummy.matrix);
      }
      meshRef.current.instanceMatrix.needsUpdate = true;
    }
  });

  return (
    <instancedMesh ref={meshRef} count={count}>
      <boxGeometry args={[0.3, 1.3, 0.3]} />
      <meshStandardMaterial
        vertexColors={false}
        color={colors[0]}
        emissive={COLORS.lavenderPurple}
        emissiveIntensity={0.1 + audioLevel * 0.1}
      />
    </instancedMesh>
  );
}

// LUX title visible from above
function LuxTitleAbove() {
  return (
    <mesh position={[0, 15, -30]}>
      <Text
        fontSize={4}
        anchor="center"
        maxWidth={30}
        color={COLORS.magentaLila}
        emissive={COLORS.lavenderPurple}
        emissiveIntensity={0.4}
        opacity={0.7}
      >
        LUX
      </Text>
    </mesh>
  );
}

// Lightning strike component
function LightningStrike({ x, y, z, audioLevel }: {
  x: number;
  y: number;
  z: number;
  audioLevel: number;
}) {
  const lineRef = useRef<THREE.Line>(null!);
  const [segments, setSegments] = useState<number[]>([]);

  useEffect(() => {
    const newSegments: number[] = [];
    const count = 10 + Math.floor(Math.random() * 20);
    for (let i = 0; i < count; i++) {
      newSegments.push(
        x + (Math.random() - 0.5) * 2,
        y + i * 0.2 + Math.random() * 0.3,
        z + (Math.random() - 0.5) * 2
      );
    }
    setSegments(newSegments);
  }, [x, y, z]);

  useFrame(({ clock }) => {
    if (lineRef.current) {
      const material = lineRef.current.material as THREE.LineBasicMaterial;
      material.opacity = 0.8 * Math.pow(Math.max(0, 1 - clock.getElapsedTime() / 2), 3);
    }
  });

  return (
    <line ref={lineRef}>
      <bufferGeometry>
        <bufferAttribute
          attach="attributes-position"
          count={segments.length / 3}
          array={new Float32Array(segments)}
          itemSize={3}
        />
      </bufferGeometry>
      <lineBasicMaterial
        color={COLORS.magentaLila}
        transparent
        opacity={0.8}
        blending={THREE.AdditiveBlending}
      />
    </line>
  );
}

// ============================================================================
// COLORS CONSTANT
// ============================================================================

export const COLORS = {
  deepVioletBlack: "#07050d",
  darkPurple: "#1a0d2a",
  violetMidnight: "#1e293b",
  lavenderPurple: "#a855f7",
  electricPurple: "#8b5cf6",
  magentaLila: "#e879f9",
  luminousLavender: "#c084fc",
  icyVioletWhite: "#f5f3ff",
  neonViolet: "#d8b4fe",
  softViolet: "#ddd6fe",
};

export default LuxProfile;