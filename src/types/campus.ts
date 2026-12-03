export interface PhotoAttribution {
  displayName: string;
  uri: string;
}

export interface CampusPhotoItem {
  name: string;
  proxyUrl: string;
  widthPx: number;
  heightPx: number;
  authorAttributions: PhotoAttribution[];
}

export interface CampusPlaceData {
  placeId: string;
  displayName: string;
  formattedAddress: string;
  location: { lat: number; lng: number } | null;
  googleMapsUri: string;
  rating: number | null;
  userRatingCount: number | null;
  photos: CampusPhotoItem[];
}
