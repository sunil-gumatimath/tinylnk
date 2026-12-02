import React from "react";
import { Globe } from "lucide-react";
import { extractDomain } from "../ui";

interface UrlFaviconProps {
  url: string;
  size?: number; // container size in px, defaults to 28
  className?: string;
  title?: string;
}

/**
 * Destination badge for a link card.
 *
 * Deliberately local: a remote favicon lookup (Google S2 / DuckDuckGo) would
 * send every destination domain on the dashboard to a third party, which is
 * exactly the tracking a self-hosted shortener exists to avoid.
 */
export const UrlFavicon: React.FC<UrlFaviconProps> = ({
  url,
  size = 28,
  className = "",
  title,
}) => {
  const domain = extractDomain(url);
  const iconSize = Math.max(14, Math.round(size * 0.58));

  return (
    <div
      className={`url-favicon-badge ${className}`}
      style={{
        width: `${size}px`,
        height: `${size}px`,
        minWidth: `${size}px`,
        minHeight: `${size}px`,
      }}
      title={title || domain || "Website"}
      aria-label={domain ? `Destination: ${domain}` : "Destination"}
    >
      <Globe size={iconSize} className="url-favicon-fallback" aria-hidden="true" />
    </div>
  );
};
