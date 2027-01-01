"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";

type Particle = {
  x: number;
  y: number;
  alpha: number;
  offsetX: number;
  offsetY: number;
  radius: number;
  phase: number;
};

const WORDMARK_SRC = "/beacon-wordmark.png";
const ANIMATION_DURATION = 1150;
const SCATTER_DURATION = 0.42;

export function ParticleWordmark() {
  const imageRef = useRef<HTMLImageElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const particlesRef = useRef<Particle[]>([]);
  const frameRef = useRef(0);
  const [animating, setAnimating] = useState(false);

  useEffect(() => {
    const image = imageRef.current;
    const canvas = canvasRef.current;
    const wrapper = canvas?.parentElement;
    const context = canvas?.getContext("2d");
    if (!image || !canvas || !wrapper || !context) return;

    const buildParticles = () => {
      if (!image.complete || !image.naturalWidth) return;

      const bounds = wrapper.getBoundingClientRect();
      const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
      const width = Math.round(bounds.width * pixelRatio);
      const height = Math.round(bounds.height * pixelRatio);
      if (!width || !height) return;

      canvas.width = width;
      canvas.height = height;
      context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);

      const sampleCanvas = document.createElement("canvas");
      sampleCanvas.width = width;
      sampleCanvas.height = height;
      const sampleContext = sampleCanvas.getContext("2d");
      if (!sampleContext) return;
      sampleContext.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);

      const scale = Math.min(
        bounds.width / image.naturalWidth,
        bounds.height / image.naturalHeight,
      );
      const renderedWidth = image.naturalWidth * scale;
      const renderedHeight = image.naturalHeight * scale;
      sampleContext.drawImage(
        image,
        0,
        (bounds.height - renderedHeight) / 2,
        renderedWidth,
        renderedHeight,
      );

      const pixels = sampleContext.getImageData(0, 0, width, height).data;
      const particles: Particle[] = [];
      const sampleStep = 3;

      for (let y = 0; y < height; y += sampleStep) {
        for (let x = 0; x < width; x += sampleStep) {
          const alpha = pixels[(y * width + x) * 4 + 3] / 255;
          if (alpha < 0.3) continue;

          particles.push({
            x: x / pixelRatio,
            y: y / pixelRatio,
            alpha,
            offsetX: (Math.random() - 0.5) * bounds.width * 0.8,
            offsetY: (Math.random() - 0.5) * bounds.height * 2.2,
            radius: 0.45 + Math.random() * 0.45,
            phase: Math.random() * Math.PI * 2,
          });
        }
      }

      particlesRef.current = particles;
    };

    const observer = new ResizeObserver(buildParticles);
    observer.observe(wrapper);
    image.addEventListener("load", buildParticles);
    buildParticles();

    return () => {
      observer.disconnect();
      image.removeEventListener("load", buildParticles);
      window.cancelAnimationFrame(frameRef.current);
    };
  }, []);

  const scatterAndReform = () => {
    if (
      window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
      !particlesRef.current.length
    ) {
      return;
    }

    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;

    window.cancelAnimationFrame(frameRef.current);
    setAnimating(true);
    const startTime = performance.now();

    const draw = (time: number) => {
      const progress = Math.min((time - startTime) / ANIMATION_DURATION, 1);
      const scatter =
        progress < SCATTER_DURATION
          ? 1 - (1 - progress / SCATTER_DURATION) ** 3
          : ((progress - SCATTER_DURATION) / (1 - SCATTER_DURATION)) ** 2 *
            (3 -
              (2 * (progress - SCATTER_DURATION)) / (1 - SCATTER_DURATION));

      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      context.clearRect(0, 0, width, height);

      for (const particle of particlesRef.current) {
        const wobble = Math.sin(progress * Math.PI * 3 + particle.phase);
        const spread = progress < SCATTER_DURATION ? scatter : 1 - scatter;
        const x =
          particle.x + particle.offsetX * spread + wobble * 1.5 * spread;
        const y =
          particle.y + particle.offsetY * spread + wobble * 1.5 * spread;

        if (
          x < particle.radius ||
          x > width - particle.radius ||
          y < particle.radius ||
          y > height - particle.radius
        ) {
          continue;
        }

        context.globalAlpha = particle.alpha * (1 - spread * 0.35);
        context.fillStyle = "#ffffff";
        context.beginPath();
        context.arc(x, y, particle.radius, 0, Math.PI * 2);
        context.fill();
      }

      context.globalAlpha = 1;
      if (progress < 1) {
        frameRef.current = window.requestAnimationFrame(draw);
      } else {
        context.clearRect(0, 0, width, height);
        setAnimating(false);
      }
    };

    frameRef.current = window.requestAnimationFrame(draw);
  };

  return (
    <span
      className={`particle-wordmark${animating ? " particle-wordmark-active" : ""}`}
      onPointerEnter={scatterAndReform}
    >
      <Image
        ref={imageRef}
        src={WORDMARK_SRC}
        width={2172}
        height={724}
        alt="Beacon"
        unoptimized
      />
      <canvas ref={canvasRef} aria-hidden="true" />
    </span>
  );
}
