import { useEffect } from "react";
import useWaterStatus from "./useWaterStatus";

// Původní titulek a ikona z index.html (zapamatují se při prvním spuštění,
// aby šly vrátit, když admin logo nebo název smaže).
let original = null;

function getIconLink() {
  let link = document.querySelector("link[rel~='icon']");
  if (!link) {
    link = document.createElement("link");
    link.rel = "icon";
    document.head.appendChild(link);
  }
  return link;
}

// Logo z Cloudinary zmenšíme na 64×64 PNG, ať je ikona ostrá a malá.
function iconUrl(url) {
  return url.includes("/upload/")
    ? url.replace("/upload/", "/upload/w_64,h_64,c_fit,f_png/")
    : url;
}

// Zavolej jednou v komponentě, která je na každé stránce (Navbar).
// Nastaví titulek záložky na "#Hashtag - Název" a ikonu záložky na logo Vody.
export default function useWaterBranding() {
  const { loading, info, names } = useWaterStatus();

  useEffect(() => {
    const link = getIconLink();
    if (!original) {
      original = {
        title: document.title,
        href: link.getAttribute("href"),
        type: link.getAttribute("type"),
      };
    }
    if (loading) return;

    document.title = names.fullTitle || original.title;

    if (info.logoUrl) {
      link.removeAttribute("type");
      link.href = iconUrl(info.logoUrl);
    } else if (original.href) {
      link.href = original.href;
      if (original.type) link.type = original.type;
    }
  }, [loading, info.logoUrl, names.fullTitle]);

  // vrací data, ať komponenta nemusí mít druhý odběr změn
  return { loading, info, names };
}