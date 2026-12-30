type CameraFacing = "user" | "environment";
type PhotoSettings = { imageWidth?: number; imageHeight?: number };

type StillCamera = {
  getPhotoCapabilities(): Promise<{
    imageWidth?: { max: number };
    imageHeight?: { max: number };
  }>;
  takePhoto(settings?: PhotoSettings): Promise<Blob>;
};

export async function openCamera(facingMode: CameraFacing): Promise<MediaStream> {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode, width: { ideal: 7680 }, height: { ideal: 4320 } },
    audio: false,
  });
  const track = stream.getVideoTracks()[0];
  try {
    const capabilities = track?.getCapabilities?.();
    if (capabilities?.width?.max && capabilities.height?.max) {
      await track.applyConstraints({
        width: { ideal: capabilities.width.max },
        height: { ideal: capabilities.height.max },
      });
    }
  } catch {
    // Some drivers cannot change their mode after opening the stream.
  }
  return stream;
}

function readJpeg(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

async function encodeJpeg(source: CanvasImageSource, width: number, height: number, mirror: boolean): Promise<string> {
  if (!width || !height) throw new Error("No camera frame available");
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  try {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Could not prepare the photo");
    if (mirror) {
      ctx.translate(width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(source, 0, 0);
    const jpeg = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("Could not encode the photo")), "image/jpeg", 0.98);
    });
    return await readJpeg(jpeg);
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

export async function captureCameraPhoto(video: HTMLVideoElement, track: MediaStreamTrack, mirror: boolean): Promise<string> {
  const { ImageCapture } = window as Window & { ImageCapture?: new (track: MediaStreamTrack) => StillCamera };
  if (ImageCapture) {
    try {
      const camera = new ImageCapture(track);
      const capabilities = await camera.getPhotoCapabilities().catch(() => undefined);
      const jpeg = await camera.takePhoto({
        imageWidth: capabilities?.imageWidth?.max || undefined,
        imageHeight: capabilities?.imageHeight?.max || undefined,
      }).catch(() => capabilities ? camera.takePhoto() : undefined);
      if (jpeg?.size) {
        if (!mirror && jpeg.type.toLowerCase() === "image/jpeg") return await readJpeg(jpeg);
        const bitmap = await createImageBitmap(jpeg);
        try {
          return await encodeJpeg(bitmap, bitmap.width, bitmap.height, mirror);
        } finally {
          bitmap.close();
        }
      }
    } catch {
      // Virtual cameras and some devices expose only video frames.
    }
  }

  return encodeJpeg(video, video.videoWidth, video.videoHeight, mirror);
}
