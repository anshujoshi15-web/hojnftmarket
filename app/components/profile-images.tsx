"use client";

import { Pencil, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Address } from "viem";
import styles from "./profile-images.module.css";

const sizes = {
  cover: { title: "Cover image", width: 1500, height: 500 },
  avatar: { title: "Profile picture", width: 400, height: 400 },
};
type Slot = keyof typeof sizes;
type Pictures = Partial<Record<Slot, string>>;
type Crop = { image: HTMLImageElement; x: number; y: number; zoom: number };
const slots: Slot[] = ["cover", "avatar"];

function draw(canvas: HTMLCanvasElement, crop: Crop) {
  const { image, x, y, zoom } = crop;
  const { width, height } = canvas;
  const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight) * zoom;
  const w = image.naturalWidth * scale;
  const h = image.naturalHeight * scale;
  const context = canvas.getContext("2d")!;
  context.clearRect(0, 0, width, height);
  context.drawImage(image, (width - w) * x / 100, (height - h) * y / 100, w, h);
}

export function ProfileImages({ address, children }: {
  address: Address;
  children: (avatar?: string) => ReactNode;
}) {
  const key = "aura:profile-images:" + address.toLowerCase();
  const [pictures, setPictures] = useState<Pictures>({});
  const dialog = useRef<HTMLDialogElement>(null);
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    try {
      const stored = JSON.parse(localStorage.getItem(key) || "{}");
      const next: Pictures = {};
      for (const slot of slots) {
        if (typeof stored?.[slot] === "string" && stored[slot].startsWith("data:image/webp;base64,")) {
          next[slot] = stored[slot];
        }
      }
      setPictures(next);
    } catch { setPictures({}); }
  }, [key]);

  return <>
    <div className={`aura-profile-cover ${styles.banner}`} style={pictures.cover ? { height: "auto", aspectRatio: "3 / 1" } : undefined}>
      {pictures.cover && <img src={pictures.cover} alt="" />}
      <button className={styles.edit} type="button" onClick={() => {
        setEditing(true);
        dialog.current?.showModal();
      }}><Pencil size={15}/> Edit profile</button>
    </div>
    {children(pictures.avatar)}
    <dialog ref={dialog} className={styles.dialog} aria-labelledby="profile-edit-title" onClose={() => setEditing(false)}>
      {editing && <Editor pictures={pictures} close={() => dialog.current?.close()} save={next => {
        if (next.avatar || next.cover) localStorage.setItem(key, JSON.stringify(next));
        else localStorage.removeItem(key);
        setPictures(next);
        dialog.current?.close();
      }}/>}
    </dialog>
  </>;
}

function Editor({ pictures, close, save }: {
  pictures: Pictures; close: () => void; save: (next: Pictures) => void;
}) {
  const [draft, setDraft] = useState(pictures);
  const [crops, setCrops] = useState<Partial<Record<Slot, Crop>>>({});
  const canvases = useRef<Partial<Record<Slot, HTMLCanvasElement>>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    for (const slot of slots) {
      const crop = crops[slot], canvas = canvases.current[slot];
      if (crop && canvas) draw(canvas, crop);
    }
  }, [crops]);

  async function upload(slot: Slot, file: File) {
    setError("");
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 10 * 1024 * 1024) {
      setError("Choose a JPG, PNG or WebP up to 10 MB.");
      return;
    }
    setBusy(true);
    const url = URL.createObjectURL(file);
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      setCrops(old => ({ ...old, [slot]: { image, x: 50, y: 50, zoom: 1 } }));
    } catch {
      setError("This image could not be opened. Try another file.");
    } finally {
      URL.revokeObjectURL(url);
      setBusy(false);
    }
  }

  function submit() {
    try {
      const next = { ...draft };
      for (const slot of slots) {
        const crop = crops[slot];
        if (!crop) continue;
        const canvas = canvases.current[slot]!;
        draw(canvas, crop);
        next[slot] = canvas.toDataURL("image/webp", 0.9);
      }
      save(next);
    } catch {
      setError("Could not save these images. Check your browser’s site storage and try again.");
    }
  }

  return <>
    <header><h2 id="profile-edit-title">Edit profile</h2>
      <button type="button" aria-label="Close editor" onClick={close}><X size={18}/></button>
    </header>
    <p>Saved for this wallet in this browser only. JPG, PNG or WebP up to 10 MB each.</p>
    {slots.map(slot => {
      const { title, width, height } = sizes[slot];
      const crop = crops[slot];
      return <section key={slot}>
        <strong>{title}</strong>
        <p>Recommended {width} × {height} px · {width / height}:1</p>
        <div className={styles[slot]}>
          {crop ? <canvas ref={el => { if (el) canvases.current[slot] = el; }} width={width} height={height} aria-label={title + " preview"}/>
            : draft[slot] ? <img src={draft[slot]} alt={title}/> : <span>Default</span>}
        </div>
        {crop && (["zoom","x","y"] as const).map(axis =>
          <label key={axis} className={styles.slider}>
            {{zoom:"Zoom", x:"Horizontal", y:"Vertical"}[axis]}
            <input type="range" min={axis === "zoom" ? 1 : 0} max={axis === "zoom" ? 3 : 100}
              step={axis === "zoom" ? 0.05 : 1} value={crop[axis]}
              onChange={e => setCrops({...crops, [slot]: {...crop, [axis]: e.target.valueAsNumber}})}/>
          </label>)}
        <div className={styles.actions}>
          <label className={styles.upload}>{crop || draft[slot] ? "Change" : "Upload"} {title.toLowerCase()}
            <input type="file" disabled={busy} accept="image/jpeg,image/png,image/webp" onChange={e => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void upload(slot, file);
            }}/>
          </label>
          {(crop || draft[slot]) && <button type="button" disabled={busy} onClick={() => {
            setCrops({...crops, [slot]: undefined});
            setDraft({...draft, [slot]: undefined});
            setError("");
          }}>Reset</button>}
        </div>
      </section>;
    })}
    {error && <p role="alert">{error}</p>}
    <div className={styles.footer}>
      <button type="button" onClick={close}>Cancel</button>
      <button className={styles.save} type="button" disabled={busy} onClick={submit}>{busy ? "Loading…" : "Save changes"}</button>
    </div>
  </>;
}
