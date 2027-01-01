"use client";

import { useEffect, useRef } from "react";

export function ThreadsBackground() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    const container = canvas?.parentElement;
    if (!canvas || !context || !container) return;

    const reducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    const pointer = { x: -1, y: -10000 };
    let width = 0;
    let height = 0;
    let frame = 0;

    const resize = () => {
      const bounds = container.getBoundingClientRect();
      const pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
      width = bounds.width;
      height = bounds.height;
      canvas.width = Math.round(width * pixelRatio);
      canvas.height = Math.round(height * pixelRatio);
      context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
      if (reducedMotion) draw(performance.now());
    };

    const draw = (time: number) => {
      context.clearRect(0, 0, width, height);
      if (!width || !height) return;

      const count = Math.min(96, Math.max(32, Math.round(height / 12)));
      const spacing = height / (count - 1);
      const pointerRadius = Math.min(240, Math.max(150, width * 0.16));

      for (let index = 0; index < count; index += 1) {
        const phase = index * 0.31;
        const baseY = index * spacing;
        const proximity = Math.max(
          0,
          1 - Math.abs(baseY - pointer.y) / pointerRadius,
        );
        context.beginPath();

        for (let x = -24; x <= width + 24; x += 16) {
          const drift =
            Math.sin(x * 0.003 + phase + time * 0.00018) * 9 +
            Math.sin(x * 0.007 - phase + time * 0.00011) * 3;
          const distance = Math.abs(x - pointer.x);
          const spread = Math.exp(
            -(distance * distance) / (pointerRadius * pointerRadius),
          );
          const side = baseY < pointer.y ? -1 : 1;
          const curl =
            Math.sin((x - pointer.x) * 0.018 + phase) * 9 * spread;
          const y =
            baseY +
            drift +
            side * proximity * spread * 38 +
            curl;

          if (x === -24) context.moveTo(x, y);
          else context.lineTo(x, y);
        }

        context.strokeStyle = `rgba(119, 204, 186, ${
          0.035 + proximity * 0.09
        })`;
        context.lineWidth = 0.7 + proximity * 0.25;
        context.stroke();
      }

      if (!reducedMotion) frame = window.requestAnimationFrame(draw);
    };

    const updatePointer = (event: PointerEvent) => {
      const bounds = canvas.getBoundingClientRect();
      pointer.x = event.clientX - bounds.left;
      pointer.y = event.clientY - bounds.top;
      if (reducedMotion) draw(performance.now());
    };

    const clearPointer = (event: PointerEvent) => {
      if (event.relatedTarget === null) {
        pointer.x = -1;
        pointer.y = -10000;
        if (reducedMotion) draw(performance.now());
      }
    };

    const observer = new ResizeObserver(resize);
    observer.observe(container);
    window.addEventListener("pointermove", updatePointer, { passive: true });
    window.addEventListener("pointerout", clearPointer);
    resize();
    if (!reducedMotion) frame = window.requestAnimationFrame(draw);

    return () => {
      observer.disconnect();
      window.removeEventListener("pointermove", updatePointer);
      window.removeEventListener("pointerout", clearPointer);
      window.cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="threads-background"
      aria-hidden="true"
    />
  );
}
