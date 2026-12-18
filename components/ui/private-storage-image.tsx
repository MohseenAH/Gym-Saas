"use client";

import { useState } from "react";
import type { StorageImageCategory } from "@/lib/storage/constants";
import { fetchPrivateSignedUrl } from "@/lib/storage/client-upload";

interface PrivateStorageImageProps {
  src?: string | null;
  alt: string;
  className?: string;
  fallback: React.ReactNode;
  refreshParams?: {
    category: StorageImageCategory;
    gymId?: string | null;
    entityId: string;
    path?: string | null;
  };
}

/**
 * Displays a short-lived private storage image with bounded one-time URL refresh
 * on expiration (prevents request loops) and clean fallback initials/icon.
 */
export function PrivateStorageImage({
  src,
  alt,
  className,
  fallback,
  refreshParams,
}: PrivateStorageImageProps) {
  const [overrideUrl, setOverrideUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [refreshAttempted, setRefreshAttempted] = useState(false);

  const activeSrc = overrideUrl || src;
  if (!activeSrc || failed) {
    return <>{fallback}</>;
  }

  async function handleImageError() {
    if (!refreshAttempted && refreshParams) {
      setRefreshAttempted(true);
      const nextUrl = await fetchPrivateSignedUrl(refreshParams);
      if (nextUrl && nextUrl !== activeSrc) {
        setOverrideUrl(nextUrl);
        return;
      }
    }
    setFailed(true);
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={activeSrc}
      alt={alt}
      className={className}
      loading="lazy"
      onError={() => {
        void handleImageError();
      }}
    />
  );
}
