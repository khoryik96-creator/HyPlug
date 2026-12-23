// A picture for a message or a signature, made ready to upload: any picture
// the browser can show (WebP, a photo of 8 MB, SVG) as the PNG, JPEG or GIF
// of at most 1 MB the server takes and every mail app shows.

/** What the server takes (emails/files.go: maxBannerBytes, bannerTypes). */
const MOST = 1 << 20;
const TAKEN = /^image\/(?:png|jpeg|gif)$/;
/** Drawn no wider than this (twice as wide as it is shown, so it is sharp on a phone). */
const WIDEST = 1200;
/** Shown no wider than an email is. */
const SHOWN = 600;

export type ReadyPicture = { file: File; width: number };

export const isPicture = (file: Blob & { name?: string }) => file.type.startsWith("image/") || /\.(?:png|jpe?g|gif|webp|svg|bmp|avif)$/i.test(file.name ?? "");

function shown(blob: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(blob);
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => { resolve(img); };
    img.onerror = () => { reject(new Error("not a picture")); };
    img.src = url;
  }).finally(() => { URL.revokeObjectURL(url); });
}

function drawn(img: HTMLImageElement, width: number, type: "image/png" | "image/jpeg", quality?: number, height?: number): Promise<Blob | null> {
  const natural = img.naturalWidth || SHOWN;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height ?? Math.max(1, Math.round((img.naturalHeight || natural / 4) * (width / natural)));
  const g = canvas.getContext("2d");
  if (!g) return Promise.resolve(null);
  if (type === "image/jpeg") { g.fillStyle = "#fff"; g.fillRect(0, 0, canvas.width, canvas.height); } // JPEG has no see-through
  g.imageSmoothingQuality = "high";
  g.drawImage(img, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => { canvas.toBlob(resolve, type, quality); });
}

const named = (blob: Blob, name: string) => {
  const stem = name.replace(/\.[^.]*$/, "").trim() || "Picture";
  return new File([blob], `${stem}.${blob.type === "image/png" ? "png" : blob.type === "image/gif" ? "gif" : "jpg"}`, { type: blob.type });
};

/** What else says how large a picture was shown where it was copied from: its height, and the most it may be wide (px). */
export type Fit = { height: number | undefined; most: number | undefined };

/** How wide to show it: as wide as asked, else by its height and its own proportions, else its own size, no wider than an email. */
function shownWidth(img: HTMLImageElement, width?: number, fit?: Fit): number {
  const natural = img.naturalWidth || SHOWN;
  const byHeight = fit?.height && img.naturalHeight ? (fit.height * natural) / img.naturalHeight : 0;
  const asked = width && width > 0 ? width : byHeight;
  return Math.max(1, Math.round(Math.min(asked || Math.min(natural, SHOWN), fit?.most ?? WIDEST, WIDEST)));
}

/** How thin (px) a picture is shown to be a line, not a picture to look at. */
const LINE = 8;
/** A line made of a dot of colour drawn out (1 x 1 shown 480 x 2): by its own proportions it would be a square 480 high. */
function drawnOut(img: HTMLImageElement, width?: number, height?: number): height is number {
  if (!width || !height || !img.naturalWidth || !img.naturalHeight || Math.min(width, height) > LINE) return false;
  const off = (width / height) / (img.naturalWidth / img.naturalHeight);
  return off > 2 || off < 0.5;
}

/** The picture as it can be uploaded, and how wide to show it; an error that says what to do when it cannot be. */
export async function readyPicture(blob: Blob, name = "Picture", width?: number, fit?: Fit): Promise<ReadyPicture> {
  let img: HTMLImageElement;
  try {
    img = await shown(blob);
  } catch {
    throw new Error("This file is not a picture HyPlug can read. Save it as a PNG or JPG and try again.");
  }
  const natural = img.naturalWidth || SHOWN;
  const show = shownWidth(img, width, fit);
  if (drawnOut(img, width, fit?.height)) {
    const line = await drawn(img, 2 * show, "image/png", undefined, Math.max(1, Math.round(2 * fit.height)));
    if (line) return { file: named(line, name), width: show };
  }
  if (TAKEN.test(blob.type) && blob.size <= MOST && natural <= 2 * WIDEST) return { file: named(blob, name), width: show };
  if (blob.type === "image/gif") throw new Error("This GIF is over 1 MB. Make it smaller, or save it as a PNG or JPG, and try again.");
  for (let wide = Math.min(natural, WIDEST); wide >= 200; wide = Math.round(wide * 0.75)) {
    const tries = [
      ...(blob.type === "image/jpeg" ? [] : [["image/png"] as const]), // keeps what is see-through
      ["image/jpeg", 0.9] as const, ["image/jpeg", 0.75] as const,
    ];
    for (const [type, quality] of tries) {
      const made = await drawn(img, wide, type, quality);
      if (made && made.size <= MOST) return { file: named(made, name), width: show };
    }
  }
  throw new Error("This picture could not be made small enough to send. Save it as a JPG of at most 1 MB and try again.");
}
