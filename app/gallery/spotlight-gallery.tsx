"use client";

import { ArrowLeft, ArrowRight, ArrowUpRight, Camera, Maximize2, Share2, X, ZoomIn, ZoomOut } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { siteOrigin } from "@/lib/aura-discovery";

const chainId = 137;
const network = "Polygon";

const murMeow = { name: "MurMeow", contract: "0x9c75c7a017dafd3630e067f88f2be28e735e46bc" };
const murMeowUnique = { name: "MurMeow Unique", contract: "0xc80989609ef4ad25e918970d331aed7b5a10f9c4" };
const murMeowWorks = [
  {
    collection: murMeowUnique,
    number: "1375",
    tokenId: "1390",
    traits: ["Blue hair", "Flower crown", "Sunglasses"],
    alt: "A blue-haired character in black sunglasses and a purple flower crown",
    story: "A purple flower crown and bright blue hair stand out against the lime-green backdrop.",
  },
  {
    collection: murMeow,
    number: "1286",
    tokenId: "1288",
    traits: ["Braided hair", "Blue lipstick", "Mint backdrop"],
    alt: "A blonde character with braided hair and blue lipstick against a mint backdrop",
    story: "A crown of blonde braids frames a portrait in cool mint, blue, and cream.",
  },
  {
    collection: murMeowUnique,
    number: "1367",
    tokenId: "1382",
    traits: ["Red hair", "Leaf crown", "Teal lipstick"],
    alt: "A red-haired character with a leafy crown and teal lipstick",
    story: "Bright red hair and teal lipstick bring out the softer greens of the leafy crown and background.",
  },
  {
    collection: murMeow,
    number: "1327",
    tokenId: "1329",
    traits: ["Tiger stripes", "Pink ruffles", "Lilac backdrop"],
    alt: "A tiger-striped character in a pink ruffled outfit against a lilac backdrop",
    story: "Bold tiger stripes and bright pink ruffles give this portrait its playful contrast.",
  },
].map(work => ({
  ...work,
  title: `${work.collection.name} #${work.number}`,
  image: `/gallery/murmeow-${work.tokenId}.webp`,
  href: `/nft/${chainId}/${work.collection.contract}/${work.tokenId}`,
}));

const metaOracles = { name: "MetaOracles", contract: "0xf082c7f100281da1008893872186da487d6b41b0" };
const metaOraclesWorks = ["0", "1", "2", "3"].map(tokenId => {
  const query = new URLSearchParams({ chainId: String(chainId), contract: metaOracles.contract, tokenId });
  return {
    collection: metaOracles,
    number: tokenId,
    tokenId,
    traits: [],
    title: `MetaOracles #${tokenId}`,
    alt: `MetaOracles artwork #${tokenId}`,
    story: `Token #${tokenId} from the MetaOracles collection on Polygon.`,
    image: `/api/nft-image?${query}`,
    href: `/nft/${chainId}/${metaOracles.contract}/${tokenId}`,
  };
});

function GalleryArtwork({ work, selected, fullSize = false }: { work: (typeof murMeowWorks)[number]; selected: boolean; fullSize?: boolean }) {
  const [unavailable, setUnavailable] = useState(false);

  return unavailable ? <span className="spotlight-art-unavailable">Artwork unavailable</span> : (
    <Image src={work.image} alt={work.alt} fill unoptimized draggable={false} loading={selected && !fullSize ? "eager" : "lazy"}
      sizes={fullSize ? "100vw" : "(max-width: 600px) 64vw, 350px"} onError={() => setUnavailable(true)} />
  );
}

export default function SpotlightGallery({ archive = false }: { archive?: boolean }) {
  const works = archive ? murMeowWorks : metaOraclesWorks;
  const galleryUrl = `${siteOrigin}/gallery${archive ? "/murmeow" : ""}`;
  const [turn, setTurn] = useState(0);
  const [zoomed, setZoomed] = useState(false);
  const [tour, setTour] = useState<"idle" | "playing" | "paused">("idle");
  const active = ((turn % works.length) + works.length) % works.length;
  const pointerStart = useRef<{ x: number; y: number } | null>(null);
  const swiped = useRef(false);
  const selected = works[active];
  const welcome = useRef<HTMLDialogElement>(null);
  const viewer = useRef<HTMLDialogElement>(null);
  const scene = useRef<HTMLDivElement>(null);
  const [actionStatus, setActionStatus] = useState("");
  const [showShareLink, setShowShareLink] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [capture, setCapture] = useState<{ file: File; title: string; url: string } | null>(null);
  const shareUrl = `${galleryUrl}#artwork-${selected.tokenId}`;

  useEffect(() => {
    function openLinkedArtwork() {
      const index = works.findIndex(work => location.hash === `#artwork-${work.tokenId}`);
      if (index < 0) return;
      setTour("idle");
      setTurn(index);
    }
    const frame = requestAnimationFrame(() => {
      openLinkedArtwork();
      if (!archive) welcome.current?.showModal();
    });
    window.addEventListener("hashchange", openLinkedArtwork);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("hashchange", openLinkedArtwork);
    };
  }, [archive, works]);

  useEffect(() => {
    if (tour !== "playing") return;
    const timeout = window.setTimeout(() => {
      if (active === works.length - 1) setTour("idle");
      else setTurn(current => current + 1);
    }, 8000);
    return () => window.clearTimeout(timeout);
  }, [active, tour]);

  function moveArtwork(direction: number) {
    setTour(current => current === "playing" ? "paused" : current);
    setTurn(current => current + direction);
  }

  function openViewer() {
    setTour(current => current === "playing" ? "paused" : current);
    viewer.current?.showModal();
  }

  async function shareSpotlight() {
    setActionStatus("");
    setShowShareLink(false);
    try {
      if (navigator.share) {
        await navigator.share({ title: `${selected.title} · AURA Artist Spotlight`, url: shareUrl });
        return;
      }
      await navigator.clipboard.writeText(shareUrl);
      setActionStatus("Artwork link copied.");
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setShowShareLink(true);
      setActionStatus("Copy the artwork link below.");
    }
  }

  async function captureScene() {
    const stage = scene.current;
    const { CropTarget } = window as Window & {
      CropTarget?: { fromElement: (element: Element) => Promise<object> };
    };
    if (!stage || !CropTarget || !navigator.mediaDevices?.getDisplayMedia) {
      setActionStatus("Use desktop Chrome to capture the gallery scene.");
      return;
    }

    setTour(current => current === "playing" ? "paused" : current);
    setCapture(null);
    setCapturing(true);
    setActionStatus("Choose this gallery tab. The PNG will contain only the 3D room.");
    let stream: MediaStream | undefined;
    const video = document.createElement("video");
    try {
      stage.scrollIntoView({ block: "center" });
      const options = { video: true, audio: false, preferCurrentTab: true };
      stream = await navigator.mediaDevices.getDisplayMedia(options);
      const track = stream.getVideoTracks()[0] as MediaStreamTrack & {
        cropTo?: (target: object) => Promise<void>;
      };
      if (!track?.cropTo || track.getSettings().displaySurface !== "browser") {
        setActionStatus("Select this gallery tab to capture the room.");
        return;
      }
      await track.cropTo(await CropTarget.fromElement(stage));
      video.muted = true;
      video.srcObject = stream;
      await video.play();
      const bounds = stage.getBoundingClientRect();
      // Wait for a frame with the room's dimensions before exporting.
      const capturedFrame = await new Promise<VideoFrameCallbackMetadata>((resolve, reject) => {
        let callback: number;
        const timeout = window.setTimeout(() => {
          video.cancelVideoFrameCallback(callback);
          reject(new Error("No cropped gallery frame"));
        }, 4000);
        const checkFrame: VideoFrameRequestCallback = (_, frame) => {
          if (Math.abs(frame.width / frame.height - bounds.width / bounds.height) < .015) {
            window.clearTimeout(timeout);
            resolve(frame);
          } else {
            callback = video.requestVideoFrameCallback(checkFrame);
          }
        };
        callback = video.requestVideoFrameCallback(checkFrame);
      });

      const canvas = document.createElement("canvas");
      canvas.width = capturedFrame.width;
      canvas.height = capturedFrame.height;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Canvas unavailable");
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      const png = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/png"));
      if (!png) throw new Error("PNG unavailable");
      const file = new File([png], `aura-gallery-murmeow-${selected.tokenId}.png`, { type: "image/png" });
      const url = URL.createObjectURL(file);
      const download = document.createElement("a");
      download.href = url;
      download.download = file.name;
      download.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setCapture({ file, title: selected.title, url: shareUrl });
      setActionStatus("Gallery image ready to save.");
    } catch (error) {
      const cancelled = error instanceof DOMException && ["AbortError", "NotAllowedError"].includes(error.name);
      setActionStatus(cancelled ? "Capture cancelled or blocked by the browser." : "Couldn’t capture the scene. Select this gallery tab and try again.");
    } finally {
      video.srcObject = null;
      stream?.getTracks().forEach(track => track.stop());
      setCapturing(false);
    }
  }

  async function shareCapture() {
    if (!capture) return;
    try {
      await navigator.share({
        files: [capture.file],
        text: `${capture.title} at the AURA Artist Spotlight ${capture.url} #thehouseofjoshi`,
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setActionStatus("Open X and attach the downloaded PNG to your post.");
    }
  }

  function chooseArtwork(index: number) {
    setTour(current => current === "playing" ? "paused" : current);
    setTurn(current => {
      const distance = ((index - current) % works.length + works.length) % works.length;
      return current + (distance > works.length / 2 ? distance - works.length : distance);
    });
  }

  return (
    <main className="spotlight-page">
      <header className="spotlight-heading">
        <div><p>AURA BY JOSHI</p><h1>Artist Spotlight</h1></div>
        <p className="spotlight-rotate-tip">Rotate your phone sideways for a wider view of the gallery.</p>
      </header>
      <section className="spotlight-gallery" aria-label="3D exhibition" tabIndex={0}
        onKeyDown={event => {
          if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
          if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
            event.preventDefault();
            moveArtwork(event.key === "ArrowLeft" ? -1 : 1);
          }
        }}>
        <div className="spotlight-stage" ref={scene}
          onPointerDown={event => {
            if (!event.isPrimary) return;
            swiped.current = false;
            pointerStart.current = { x: event.clientX, y: event.clientY };
          }}
          onPointerCancel={() => { pointerStart.current = null; }}
          onPointerUp={event => {
            const start = pointerStart.current;
            pointerStart.current = null;
            if (!event.isPrimary || !start) return;
            const distance = event.clientX - start.x;
            if (Math.abs(distance) < 40 || Math.abs(distance) < Math.abs(event.clientY - start.y)) return;
            swiped.current = true;
            moveArtwork(distance < 0 ? 1 : -1);
          }}
          onClickCapture={event => {
            if (event.detail === 0 || !swiped.current) return;
            event.preventDefault();
            event.stopPropagation();
            swiped.current = false;
          }}>
          <div className="spotlight-room" data-zoomed={zoomed} style={{ "--room-turn": `${turn * 90}deg` } as CSSProperties}>
            <div className="spotlight-floor" aria-hidden="true" />
            {works.map((work, index) => {
              const isSelected = index === active;
              const opposite = (index - active + works.length) % works.length === 2;
              return <div className="spotlight-wall" key={work.title}
                inert={opposite}
                style={{ "--wall-angle": `${index * -90}deg` } as CSSProperties}>
                <div className="spotlight-panel" aria-hidden="true">
                  <span className="spotlight-medallion" />
                </div>
                <div className="spotlight-pendant" aria-hidden="true" />
                <div className="spotlight-planter" aria-hidden="true" />
                <div className="spotlight-picture">
                  <div className="spotlight-light" aria-hidden="true" />
                  <div className="spotlight-frame">
                    <button type="button" tabIndex={opposite ? -1 : undefined}
                      onClick={isSelected ? openViewer : () => chooseArtwork(index)}
                      aria-label={isSelected ? `View ${work.title} full screen` : `Show ${work.title} on the gallery wall`}>
                      <GalleryArtwork work={work} selected />
                    </button>
                  </div>
                  <span className="spotlight-plaque">{work.title} · {network}</span>
                </div>
              </div>;
            })}
          </div>
        </div>
        <div className="spotlight-controls">
          <button type="button" onClick={() => moveArtwork(-1)} aria-label="Previous artwork"><ArrowLeft size={18} /></button>
          <div className="spotlight-caption" aria-live="polite" aria-atomic="true">
            <span>{active + 1} / {works.length}</span>
            <h2>{selected.title}</h2>
          </div>
          <button type="button" onClick={() => moveArtwork(1)} aria-label="Next artwork"><ArrowRight size={18} /></button>
        </div>
      </section>
      <section className="spotlight-tour" aria-label="Guided tour">
        <div className="spotlight-actions">
          {tour === "idle" ? (
            <button type="button" onClick={() => {
              setTurn(current => current - active);
              setTour("playing");
            }}>Start tour</button>
          ) : (
            <>
              <button type="button" onClick={() => setTour(tour === "playing" ? "paused" : "playing")}>
                {tour === "playing" ? "Pause tour" : "Resume tour"}
              </button>
              <button type="button" onClick={() => setTour("idle")}>Exit tour</button>
            </>
          )}
        </div>
        {tour !== "idle" && (
          <div className="spotlight-tour-note" role="status">
            <strong>{selected.title} · Stop {active + 1} of {works.length}</strong>
            <p>{selected.story}</p>
          </div>
        )}
      </section>
      <section className="spotlight-details" aria-label="Selected artwork details">
        <div>
          <h2>{selected.title}</h2>
          <p className="spotlight-edition">{selected.collection.name} · {network}</p>
          <p>{selected.story}</p>
          <ul className="spotlight-traits" aria-label="Artwork traits">
            {selected.traits.map(trait => <li key={trait}>{trait}</li>)}
          </ul>
        </div>
        <div className="spotlight-actions">
          <button type="button" onClick={() => setZoomed(current => !current)}>
            {zoomed ? <ZoomOut size={16} aria-hidden="true" /> : <ZoomIn size={16} aria-hidden="true" />}
            {zoomed ? "Zoom out" : "Zoom in"}
          </button>
          <button type="button" onClick={openViewer}>
            <Maximize2 size={16} aria-hidden="true" /> Full screen
          </button>
          <Link className="spotlight-detail" href={selected.href}>View NFT <ArrowUpRight size={16} aria-hidden="true" /></Link>
          <button type="button" onClick={shareSpotlight}><Share2 size={16} aria-hidden="true" /> Share</button>
          <button type="button" onClick={captureScene} disabled={capturing}>
            <Camera size={16} aria-hidden="true" /> {capturing ? "Capturing…" : "Capture image"}
          </button>
        </div>
        <p role="status">{actionStatus}</p>
        {capture && (
          <div className="spotlight-capture-share">
            <div className="spotlight-actions">
              <a href={`https://x.com/intent/tweet?${new URLSearchParams({
                text: `${capture.title} at the AURA Artist Spotlight`,
                url: capture.url,
                hashtags: "thehouseofjoshi",
              })}`} target="_blank" rel="noopener noreferrer">Share on X</a>
              {navigator.canShare?.({ files: [capture.file] }) &&
                <button type="button" onClick={shareCapture}>Share PNG</button>}
            </div>
            <p>Attach the downloaded PNG to your post on X.</p>
          </div>
        )}
        {showShareLink && <input aria-label="Artwork link" readOnly value={shareUrl} onFocus={event => event.currentTarget.select()} />}
      </section>
      <nav className="spotlight-works" aria-label="Choose artwork">
        {works.map((work, index) => (
          <button type="button" key={work.title} aria-label={`Show ${work.title}`} aria-pressed={index === active} onClick={() => chooseArtwork(index)}>
            <span className="spotlight-thumbnail"><GalleryArtwork work={work} selected={false} /></span>
            <span>{work.title}</span>
          </button>
        ))}
      </nav>
      <section className="spotlight-artist" aria-labelledby="spotlight-artist-name">
        <div className="spotlight-artist-portrait"><GalleryArtwork work={works[0]} selected /></div>
        <div>
          <h2 id="spotlight-artist-name">{archive ? "Nastya" : "MetaOracles"}</h2>
          {archive ? <>
            <p>Four portraits from Nastya’s MurMeow and MurMeow Unique collections on Polygon.</p>
            <p><Link href={`/collection/${chainId}/${murMeow.contract}`}>MurMeow</Link>{" · "}<Link href={`/collection/${chainId}/${murMeowUnique.contract}`}>MurMeow Unique</Link></p>
          </> : <>
            <p>Explore four works from the MetaOracles collection on Polygon. Open each NFT to see its details and current availability.</p>
            <p><Link href="/gallery/metaoracles">Browse the full exhibition →</Link></p>
          </>}
        </div>
      </section>
      <dialog className="spotlight-welcome" ref={welcome} aria-labelledby="spotlight-welcome-title">
        <div className="spotlight-welcome-card">
          <p className="spotlight-welcome-kicker">A note from AURA by Joshi</p>
          <h2 id="spotlight-welcome-title">Welcome to AURA Gallery</h2>
          <p>{archive ? "Take your time with Nastya’s portraits and follow whatever catches your eye." : "Step inside the MetaOracles exhibition. Turn the room to see each work, or start the guided tour."}</p>
          <form method="dialog"><button type="submit" autoFocus>Enter gallery <ArrowUpRight size={16} aria-hidden="true" /></button></form>
        </div>
      </dialog>
      <dialog className="spotlight-viewer" ref={viewer} aria-labelledby="spotlight-viewer-title">
        <div className="spotlight-viewer-header">
          <h2 id="spotlight-viewer-title">{selected.title}</h2>
          <form method="dialog"><button type="submit" aria-label="Close full-screen artwork"><X size={22} /></button></form>
        </div>
        <div className="spotlight-viewer-image"><GalleryArtwork key={selected.tokenId} work={selected} selected fullSize /></div>
      </dialog>
    </main>
  );
}
