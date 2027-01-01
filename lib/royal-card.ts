// A single 1200px frame for downloaded PNGs and social previews.
const fan = Array.from({ length: 12 }, (_, i) =>
  `<path d="M${46+i*10} 39 Q${46+i*10} ${220+i*13} 106 462" />`
).join("");

const wing = `<g stroke="#deb374" fill="none">
  <g opacity=".34" stroke-width="1.2">${fan}</g>
  <path d="M38 38H166V97L106 157 46 97V46H158V93L106 145 54 93V54H150" stroke-width="2"/>
  <path d="M106 62l8 23-8 23-8-23z" fill="#f5d79f"/>
  <path d="M106 183V337M80 262L106 357 132 262" opacity=".8"/>
  <path d="M106 285L161 462H51Z" opacity=".32"/>
</g>`;

const side = `<g>${wing}<g transform="translate(0 924) scale(1 -1)">${wing}</g>
  <path d="M106 329L159 462 106 595 53 462Z" fill="#141025" stroke="url(#gold)" stroke-width="2"/>
  <path d="M106 365Q110 456 149 462Q110 468 106 559Q102 468 63 462Q102 456 106 365" fill="url(#gold)"/>
  <circle cx="106" cy="462" r="7" fill="#fffbe7"/>
</g>`;

export const royalFrame = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1200" viewBox="0 0 1200 1200">
<defs>
  <radialGradient id="silk" cy="32%" r="75%"><stop stop-color="#654165"/><stop offset=".6" stop-color="#2b1c3c"/><stop offset="1" stop-color="#0d0b19"/></radialGradient>
  <linearGradient id="gold" x2="1" y2=".4"><stop stop-color="#af7737"/><stop offset=".24" stop-color="#fff1c0"/><stop offset=".52" stop-color="#c38c48"/><stop offset=".8" stop-color="#ffe8aa"/><stop offset="1" stop-color="#b47b3c"/></linearGradient>
</defs>
<rect width="1200" height="1200" fill="url(#silk)"/>
<g stroke="url(#gold)" fill="none">
  <rect x="18" y="18" width="1164" height="1164" stroke-width="3"/>
  <rect x="27" y="27" width="1146" height="1146"/>
  <rect x="176" y="38" width="848" height="848" stroke-width="3" fill="#100e1a"/>
  <rect x="182" y="44" width="836" height="836"/>
</g>
${side}<g transform="translate(1200 0) scale(-1 1)">${side}</g>
<path stroke="#b68b54" d="M46 914H568M632 914H1154M214 956V1082M46 1111H1154" opacity=".75" stroke-width="1.5"/>
<path fill="url(#gold)" d="M600 898L616 914 600 930 584 914Z M566 909L571 914 566 919 561 914Z M634 909L639 914 634 919 629 914Z"/>
</svg>`;

export function cardTitle(collection:string|null|undefined,title:string,token:string) {
  const id=token.replace(/^#/,"");
  const suffix=id.length>12?id.slice(-6):id;
  const label=(collection?.trim() || title.trim() || "NFT").replace(/\s*#\d+$/,"");
  return label+" #"+suffix;
}
