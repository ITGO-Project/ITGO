"use client";
import { useEffect, useRef, useState } from "react";
import { Camera, ImagePlus, Square } from "lucide-react";
import jsQR from "jsqr";
function readPixels(
  canvas: HTMLCanvasElement,
  source: CanvasImageSource,
  width: number,
  height: number,
) {
  const scale = Math.min(1, 1000 / Math.max(width, height));
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return jsQR(data.data, data.width, data.height, { inversionAttempts: "dontInvert" })?.data || null;
}
export default function Scanner({
  onCode,
  onError,
}: {
  onCode: (s: string) => void;
  onError: (s: string) => void;
}) {
  const [camera, setCamera] = useState(false);
  const video = useRef<HTMLVideoElement>(null),
    file = useRef<HTMLInputElement>(null);
  const callbacks = useRef({ onCode, onError });
  useEffect(() => {
    callbacks.current = { onCode, onError };
  }, [onCode, onError]);
  const accept = (value: string | null) => {
    if (!value || !/^ITGO1-[A-F0-9]{20}$/.test(value)) {
      callbacks.current.onError("잇고 쿠폰 QR이 보이도록 다시 찍어 주세요.");
      return false;
    }
    callbacks.current.onCode(value);
    return true;
  };
  useEffect(() => {
    if (!camera) return;
    let alive = true,
      stream: MediaStream | undefined,
      timer: ReturnType<typeof setTimeout>;
    const canvas = document.createElement("canvas");
    async function start() {
      if (!navigator.mediaDevices?.getUserMedia)
        throw Error(
          "이 브라우저에서는 카메라를 사용할 수 없어요. QR 이미지나 입력 코드를 사용해 주세요.",
        );
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false,
      });
      if (!alive) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      const liveVideo = video.current;
      if (!liveVideo) return;
      liveVideo.srcObject = stream;
      await liveVideo.play();
      function scan() {
        if (!alive || !liveVideo) return;
        if (liveVideo.readyState >= 2) {
          const value = readPixels(canvas, liveVideo, liveVideo.videoWidth, liveVideo.videoHeight);
          if (value && accept(value)) {
            setCamera(false);
            return;
          }
        }
        timer = setTimeout(scan, 170);
      }
      scan();
    }
    start().catch(() => {
      if (alive) {
        callbacks.current.onError(
          "카메라를 열 수 없어요. 카메라 권한을 확인하거나 QR 이미지를 선택해 주세요.",
        );
        setCamera(false);
      }
    });
    return () => {
      alive = false;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [camera]);
  async function readFile(f: File) {
    if (f.size > 12_000_000) {
      onError("12MB 이하의 QR 이미지를 선택해 주세요.");
      return;
    }
    const url = URL.createObjectURL(f);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const value = readPixels(
        document.createElement("canvas"),
        img,
        img.naturalWidth,
        img.naturalHeight,
      );
      if (accept(value)) setCamera(false);
    } catch {
      onError("이미지를 읽을 수 없어요. QR이 보이는 PNG나 JPEG를 선택해 주세요.");
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  return (
    <div className="scanner">
      {camera && (
        <div className="camera-frame">
          <video ref={video} muted playsInline />
          <i />
        </div>
      )}
      <div className="scan-actions">
        <button type="button" onClick={() => setCamera(!camera)}>
          {camera ? <Square size={16} /> : <Camera size={17} />}{" "}
          {camera ? "스캔 중지" : "카메라로 스캔"}
        </button>
        <button type="button" onClick={() => file.current?.click()}>
          <ImagePlus size={16} /> QR 이미지
        </button>
      </div>
      <input
        ref={file}
        className="sr-only"
        tabIndex={-1}
        type="file"
        aria-label="쿠폰 QR 이미지 선택"
        accept="image/png,image/jpeg,image/webp"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void readFile(f);
          e.target.value = "";
        }}
      />
    </div>
  );
}
