"use client";

import { useSignMessage } from "wagmi";
import { maxProfileBytes, profileMessage } from "@/lib/profile-images";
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

  const { signMessageAsync } = useSignMessage();
  const [revision, setRevision] = useState<number>();
  const [offline, setOffline] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (editing) return;
    let request: AbortController | undefined;
    async function refresh() {
      request?.abort();
      const controller = request = new AbortController();
      let responseLoaded = false;
      try {
        const response = await fetch("/api/profile-images?wallet=" + address, {
          cache: "no-store", signal: controller.signal,
        });
        if (!response.ok) throw new Error();
        const data = await response.json() as {revision:number; images:Pictures};
        if (controller.signal.aborted) return;
        responseLoaded = true;
        setOffline(false);
        setNotice("");
        setRevision(data.revision);
        if (data.revision) {
          setPictures(data.images);
          try { localStorage.setItem(key, JSON.stringify(data.images)); } catch { /* Optional offline copy. */ }
          return;
        }
      } catch {
        if (controller.signal.aborted) return;
        setOffline(true);
        setNotice("Sync unavailable. Showing the last saved images on this device.");
        if (revision !== undefined) return;
      }
      try {
        const local = JSON.parse(localStorage.getItem(key) || "{}");
        const next: Pictures = {};
        for (const slot of slots) {
          if (typeof local?.[slot] === "string" && local[slot].startsWith("data:image/webp;base64,")) next[slot] = local[slot];
        }
        setPictures(next);
        if (responseLoaded && (next.avatar || next.cover)) setNotice("Device only. Edit and save to sync these images.");
      } catch { /* Private browsing may disable storage. */ }
    }
    void refresh();
    window.addEventListener("focus", refresh);
    return () => { request?.abort(); window.removeEventListener("focus", refresh); };
  }, [key, address, editing, revision]);

  async function publish(next: Pictures) {
    if (JSON.stringify(next).length > maxProfileBytes) throw new Error("Choose a smaller or less detailed image.");
    if (offline) {
      localStorage.setItem(key, JSON.stringify(next));
      setPictures(next);
      dialog.current?.close();
      return;
    }
    if (revision === undefined) throw new Error("Sync unavailable. Close the editor and retry.");
    const expires = Date.now() + 300000;
    const message = profileMessage(location.origin, address, revision, expires, next);
    const signature = await signMessageAsync({account:address, message}).catch(() => {
      throw new Error("Signature not completed. Your changes are still here.");
    });
    const response = await fetch("/api/profile-images", {
      method: "POST", headers: {"Content-Type":"application/json"},
      body: JSON.stringify({wallet:address, images:next, revision, expires, signature}),
    });
    const data = await response.json() as {revision:number; error?:string};
    if (!response.ok) throw new Error(data.error || "Could not sync. Try again.");
    try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* Shared save succeeded. */ }
    setPictures(next);
    setRevision(data.revision);
    setNotice("");
    dialog.current?.close();
  }

  return <>
    <div className={`aura-profile-cover ${styles.banner}`} style={pictures.cover ? { height: "auto", aspectRatio: "3 / 1" } : undefined}>
      {pictures.cover && <img src={pictures.cover} alt="" />}
      <button className={styles.edit} type="button" onClick={() => {
        setEditing(true);
        dialog.current?.showModal();
      }}><Pencil size={15}/> Edit profile</button>
    </div>
    {children(pictures.avatar)}
    {notice && <p role="status">{notice}</p>}
    <dialog ref={dialog} className={styles.dialog} aria-labelledby="profile-edit-title" onClose={() => setEditing(false)}>
      {editing && <Editor offline={offline} pictures={pictures} close={() => dialog.current?.close()} save={publish}/>}
    </dialog>
  </>;
}

function Editor({ pictures, close, save, offline }: {
  offline: boolean;
  pictures: Pictures; close: () => void; save: (next: Pictures) => Promise<void>;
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

  async function submit() {
    setBusy(true);
    setError("");
    try {
      const next = { ...draft };
      for (const slot of slots) {
        const crop = crops[slot];
        if (!crop) continue;
        const canvas = canvases.current[slot]!;
        draw(canvas, crop);
        next[slot] = canvas.toDataURL("image/webp", 0.9);
        if (!next[slot]?.startsWith("data:image/webp;")) throw new Error("Use a browser with WebP export support.");
      }
      await save(next);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not sync images.");
    } finally {
      setBusy(false);
    }
  }

  return <>
    <header><h2 id="profile-edit-title">Edit profile</h2>
      <button type="button" aria-label="Close editor" onClick={close}><X size={18}/></button>
    </header>
    <p>{offline ? "Sync unavailable. Local changes may be replaced when your shared profile reconnects." : "Sign a free wallet message to publish these images publicly across devices."} JPG, PNG or WebP up to 10 MB each.</p>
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
          <label data-aura-button className={styles.upload}>{crop || draft[slot] ? "Change" : "Upload"} {title.toLowerCase()}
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
      <button data-aura-primary className={styles.save} type="button" disabled={busy} onClick={submit}>{busy ? "Please wait…" : offline ? "Save on this device" : "Save changes"}</button>
    </div>
  </>;
}
