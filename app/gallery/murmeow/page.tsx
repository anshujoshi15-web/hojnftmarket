import type { Metadata } from "next";
import SpotlightGallery from "../spotlight-gallery";

export const metadata: Metadata = {
  title: "MurMeow · Artist Spotlight Archive",
  description: "Explore four of Nastya’s MurMeow portraits in AURA’s 3D gallery.",
};

export default function MurMeowGalleryPage() {
  return <SpotlightGallery archive />;
}
