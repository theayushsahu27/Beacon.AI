"use client";

import Image from "next/image";
import {
  Camera,
  RotateCw,
  ShieldCheck,
  Upload,
} from "lucide-react";
import { useRef, useState, type ChangeEvent, type PointerEvent } from "react";

import { initials } from "@/lib/dashboard-utils";

const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
const MAX_IMAGE_DIMENSION = 512;
const ACCEPTED_IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

type BadgeTilt = {
  x: number;
  y: number;
  rotateX: number;
  rotateY: number;
};

export function ProfileLanyard({
  email,
  name,
  role,
  teamName,
  photo,
  uploading,
  onPhotoChange,
}: {
  email: string;
  name: string;
  role: string;
  teamName: string | null;
  photo: string | null;
  uploading: boolean;
  onPhotoChange: (photo: string | null) => Promise<boolean>;
}) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dragStart = useRef<{ x: number; y: number } | null>(null);
  const [tilt, setTilt] = useState<BadgeTilt>({
    x: 0,
    y: 0,
    rotateX: 0,
    rotateY: 0,
  });
  const [dragging, setDragging] = useState(false);
  const [flipped, setFlipped] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [uploadError, setUploadError] = useState("");

  const savePhoto = async (nextPhoto: string | null) => {
    setProcessing(true);
    setUploadError("");
    try {
      if (!(await onPhotoChange(nextPhoto))) {
        setUploadError("Photo could not be saved. Please try again.");
      }
    } finally {
      setProcessing(false);
    }
  };

  const readPhoto = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    if (!ACCEPTED_IMAGE_TYPES.has(file.type)) {
      setUploadError("Choose a JPEG, PNG, or WebP image.");
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setUploadError("Choose an image smaller than 8 MB.");
      return;
    }

    setProcessing(true);
    setUploadError("");
    const reader = new FileReader();
    reader.onerror = () => {
      setProcessing(false);
      setUploadError("The selected image could not be read.");
    };
    reader.onload = () => {
      if (typeof reader.result !== "string") {
        setProcessing(false);
        setUploadError("The selected image could not be read.");
        return;
      }

      const source = new window.Image();
      source.onerror = () => {
        setProcessing(false);
        setUploadError("The selected image could not be decoded.");
      };
      source.onload = () => {
        const scale = Math.min(
          1,
          MAX_IMAGE_DIMENSION / Math.max(source.naturalWidth, source.naturalHeight),
        );
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(source.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(source.naturalHeight * scale));
        const context = canvas.getContext("2d");
        if (!context) {
          setProcessing(false);
          setUploadError("Photo processing is unavailable in this browser.");
          return;
        }

        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(source, 0, 0, canvas.width, canvas.height);
        void savePhoto(canvas.toDataURL("image/jpeg", 0.82));
      };
      source.src = reader.result;
    };
    reader.readAsDataURL(file);
  };

  const startDrag = (event: PointerEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest("button, input, label")) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragStart.current = { x: event.clientX, y: event.clientY };
    setDragging(true);
  };

  const drag = (event: PointerEvent<HTMLDivElement>) => {
    if (!dragStart.current) return;
    const dx = event.clientX - dragStart.current.x;
    const dy = event.clientY - dragStart.current.y;
    setTilt({
      x: dx * 0.14,
      y: dy * 0.12,
      rotateX: Math.max(-18, Math.min(18, -dy * 0.25)),
      rotateY: Math.max(-22, Math.min(22, dx * 0.25)),
    });
  };

  const endDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (!dragStart.current) return;
    const dx = event.clientX - dragStart.current.x;
    const dy = event.clientY - dragStart.current.y;
    dragStart.current = null;
    setDragging(false);
    if (Math.hypot(dx, dy) < 10) setFlipped((value) => !value);
    setTilt({ x: 0, y: 0, rotateX: 0, rotateY: 0 });
  };

  const badgeStyle = {
    transform: `translate3d(${tilt.x}px, ${tilt.y}px, 0) rotateX(${tilt.rotateX}deg) rotateY(${tilt.rotateY}deg)`,
  };

  return (
    <div className="lanyard-layout">
      <div className="lanyard-copy">
        <span className="section-kicker">YOUR RESPONSE ID</span>
        <h2>Make it yours</h2>
        <p>Upload a photo, then drag or tap your badge to explore it.</p>
        <span className="lanyard-secure">
          <ShieldCheck size={15} /> Visible only in your workspace
        </span>
      </div>
      <div className="lanyard-stage">
        <svg
          className="lanyard-strap"
          viewBox="0 0 360 170"
          fill="none"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="lanyard-ribbon" x1="180" y1="0" x2="180" y2="160">
              <stop stopColor="#2b756b" />
              <stop offset="1" stopColor="#143d3d" />
            </linearGradient>
          </defs>
          <path
            d="M116 -8C78 34 106 94 166 145M244 -8C282 34 254 94 194 145"
            stroke="#102a2b"
            strokeWidth="17"
            strokeLinecap="round"
          />
          <path
            d="M116 -8C78 34 106 94 166 145M244 -8C282 34 254 94 194 145"
            stroke="url(#lanyard-ribbon)"
            strokeWidth="13"
            strokeLinecap="round"
          />
          <path
            d="M116 -8C78 34 106 94 166 145M244 -8C282 34 254 94 194 145"
            stroke="#8ac8b9"
            strokeOpacity=".44"
            strokeWidth="1.5"
            strokeDasharray="4 5"
          />
        </svg>
        <div
          className={`lanyard-badge${dragging ? " lanyard-badge-dragging" : ""}`}
          style={badgeStyle}
          onPointerDown={startDrag}
          onPointerMove={drag}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
        >
          <div
            className={`lanyard-badge-inner${flipped ? " lanyard-badge-flipped" : ""}`}
          >
            <article className="lanyard-face lanyard-front">
              <div className="lanyard-clip" />
              <header className="lanyard-card-header">
                <span className="lanyard-brand-mark">B</span>
                <span>
                  <strong>BEACON</strong>
                  <small>INCIDENT RESPONSE</small>
                </span>
                <button
                  type="button"
                  className="lanyard-flip"
                  onClick={() => setFlipped(true)}
                  aria-label="Flip badge"
                >
                  <RotateCw size={15} />
                </button>
              </header>
              <div className="lanyard-photo">
                <span className="lanyard-photo-crop">
                  {photo ? (
                    <Image
                      src={photo}
                      alt={`${name}'s profile`}
                      width={512}
                      height={512}
                      unoptimized
                    />
                  ) : (
                    <span>{initials(email)}</span>
                  )}
                </span>
                <label
                  className="lanyard-photo-upload"
                  title="Upload profile photo"
                  aria-label="Upload profile photo"
                >
                  <Camera size={15} />
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={readPhoto}
                    disabled={uploading || processing}
                  />
                </label>
                {photo && (
                  <span className="lanyard-photo-preview" aria-hidden="true">
                    <Image
                      src={photo}
                      alt=""
                      width={512}
                      height={512}
                      unoptimized
                    />
                  </span>
                )}
              </div>
              <div className="lanyard-person">
                <strong>{name}</strong>
                <span>{role.replaceAll("_", " ")}</span>
              </div>
              <p className="lanyard-email">{email}</p>
              <div className="lanyard-meta">
                <span>
                  <small>TEAM</small>
                  <strong>{teamName ?? "Response team"}</strong>
                </span>
                <span>
                  <small>ACCESS</small>
                  <strong>Verified</strong>
                </span>
              </div>
              <div className="lanyard-actions">
                <button
                  type="button"
                  className="lanyard-upload-button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploading || processing}
                >
                  <Upload size={14} />
                  {uploading || processing
                    ? "Saving photo..."
                    : photo
                      ? "Change photo"
                      : "Upload photo"}
                </button>
                {photo && (
                  <button
                    type="button"
                    className="lanyard-remove-button"
                    onClick={() => void savePhoto(null)}
                    disabled={uploading || processing}
                  >
                    Remove
                  </button>
                )}
              </div>
              {uploadError && (
                <p className="lanyard-upload-error" role="alert">
                  {uploadError}
                </p>
              )}
            </article>
            <article className="lanyard-face lanyard-back">
              <div className="lanyard-back-logo">B</div>
              <span className="section-kicker">BEACON RESPONSE</span>
              <h3>Ready when it matters.</h3>
              <p>
                This badge represents your verified access to the incident
                response workspace.
              </p>
              <span className="lanyard-back-email">{email}</span>
              <button
                type="button"
                className="lanyard-upload-button"
                onClick={() => setFlipped(false)}
              >
                <RotateCw size={14} /> Back to profile
              </button>
            </article>
          </div>
        </div>
        <span className="lanyard-stage-caption">DRAG TO SWING · CLICK TO FLIP</span>
      </div>
    </div>
  );
}
