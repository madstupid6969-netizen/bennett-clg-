import React, { useEffect, useState } from 'react';
import {
  APILoadingStatus,
  APIProvider,
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useAdvancedMarkerRef,
  useApiLoadingStatus,
} from '@vis.gl/react-google-maps';
import { ExternalLink, MapPin } from 'lucide-react';
import { CampusPlaceData } from '../types/campus';

interface BennettCampusMapProps {
  place: CampusPlaceData;
}

function CampusMapContent({ place }: BennettCampusMapProps) {
  const status = useApiLoadingStatus();
  const [markerRef, marker] = useAdvancedMarkerRef();
  const [infoOpen, setInfoOpen] = useState(true);

  useEffect(() => {
    if (status === APILoadingStatus.AUTH_FAILURE) {
      window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
    }
  }, [status]);

  if (!place.location) return null;

  if (status === APILoadingStatus.FAILED || status === APILoadingStatus.AUTH_FAILURE) {
    return (
      <div className="h-[340px] sm:h-[380px] rounded-xl border border-white/[0.08] bg-[#0B0B0F] flex flex-col items-center justify-center p-6 text-center">
        <MapPin className="w-8 h-8 text-amber-400/60 mb-3" aria-hidden="true" />
        <p className="text-sm font-medium text-zinc-200">{place.displayName}</p>
        {place.formattedAddress && (
          <p className="mt-1 text-xs text-zinc-400 max-w-md">{place.formattedAddress}</p>
        )}
        {place.googleMapsUri && (
          <a
            href={place.googleMapsUri}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-amber-400 hover:text-amber-300 underline underline-offset-4"
          >
            <span>Open location on Google Maps</span>
            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
          </a>
        )}
      </div>
    );
  }

  return (
    <div className="relative w-full h-[340px] sm:h-[380px] rounded-xl overflow-hidden border border-white/[0.08] bg-[#0B0B0F]">
      <GoogleMap
        mapId="DEMO_MAP_ID"
        defaultCenter={place.location}
        defaultZoom={16}
        gestureHandling="cooperative"
        internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
        style={{ width: '100%', height: '100%' }}
      >
        <AdvancedMarker
          ref={markerRef}
          position={place.location}
          onClick={() => setInfoOpen(true)}
          title={place.displayName}
        >
          <Pin
            background="#fbbf24"
            borderColor="#78350f"
            glyphColor="#09090b"
            scale={1.15}
          />
        </AdvancedMarker>

        {infoOpen && marker && (
          <InfoWindow
            anchor={marker}
            maxWidth={260}
            onCloseClick={() => setInfoOpen(false)}
          >
            <div className="text-zinc-900 space-y-1.5 pr-1">
              <p className="text-sm font-bold leading-snug">{place.displayName}</p>
              {place.formattedAddress && (
                <p className="text-xs text-zinc-600 leading-relaxed">
                  {place.formattedAddress}
                </p>
              )}
              {place.rating !== null && (
                <p className="text-xs font-medium text-zinc-800">
                  ★ {place.rating.toFixed(1)}
                  {place.userRatingCount !== null
                    ? ` (${place.userRatingCount.toLocaleString('en-IN')} reviews)`
                    : ''}
                </p>
              )}
              {place.googleMapsUri && (
                <a
                  href={place.googleMapsUri}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700 hover:text-amber-800 underline underline-offset-2"
                >
                  <span>View on Google Maps</span>
                </a>
              )}
            </div>
          </InfoWindow>
        )}
      </GoogleMap>
    </div>
  );
}

export function BennettCampusMap({ place }: BennettCampusMapProps) {
  const apiKey = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();

  if (!place.location || !apiKey) {
    return null;
  }

  return (
    <APIProvider
      apiKey={apiKey}
      language="en"
      region="IN"
      libraries={['marker']}
    >
      <CampusMapContent place={place} />
    </APIProvider>
  );
}
