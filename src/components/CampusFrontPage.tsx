import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  GraduationCap,
  MapPin,
  Star,
  X,
} from 'lucide-react';
import { CATEGORY_META, EXPENSE_CATEGORIES } from '../types/expense';
import { CampusPhotoItem, CampusPlaceData } from '../types/campus';
import { BennettCampusMap } from './BennettCampusMap';

interface CampusFrontPageProps {
  isSignedIn: boolean;
  userName?: string | null;
  authLoading: boolean;
  authError: string | null;
  onGoogleSignIn: () => void;
  onOpenLedger: () => void;
  onSignOut: () => void;
}

const FALLBACK_IMAGES = [
  '/src/assets/images/bennett_campus_hero_1795064646149.jpg',
  '/src/assets/images/bennett_hostel_quad_1795064645159.jpg',
  '/src/assets/images/bennett_library_atrium_1795064645696.jpg',
] as const;

function PhotoAttributionLabel({
  photo,
  light = false,
}: {
  photo?: CampusPhotoItem;
  light?: boolean;
}) {
  if (!photo) return null;
  const attrs = photo.authorAttributions ?? [];

  return (
    <span
      className={`text-[11px] leading-tight ${
        light ? 'text-zinc-200' : 'text-zinc-400'
      }`}
    >
      {attrs.length > 0 ? (
        <>
          {'Photo: '}
          {attrs.map((attr, idx) => (
            <React.Fragment key={`${attr.displayName}-${idx}`}>
              {idx > 0 && ', '}
              {attr.uri ? (
                <a
                  href={attr.uri}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  className="underline underline-offset-2 hover:text-amber-300"
                >
                  {attr.displayName}
                </a>
              ) : (
                <span>{attr.displayName}</span>
              )}
            </React.Fragment>
          ))}
          {' · Google'}
        </>
      ) : (
        'Photo via Google Places'
      )}
    </span>
  );
}

export function CampusFrontPage({
  isSignedIn,
  userName,
  authLoading,
  authError,
  onGoogleSignIn,
  onOpenLedger,
  onSignOut,
}: CampusFrontPageProps) {
  const [placeData, setPlaceData] = useState<CampusPlaceData | null>(null);
  const [placesLoading, setPlacesLoading] = useState<boolean>(true);
  const [failedPhotoNames, setFailedPhotoNames] = useState<Record<string, boolean>>({});
  const [fallbackFailed, setFallbackFailed] = useState<Record<number, boolean>>({});
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  useEffect(() => {
    let active = true;

    async function loadCampusPlace() {
      setPlacesLoading(true);
      try {
        const res = await fetch('/api/campus-places');
        const json = (await res.json()) as CampusPlaceData & {
          error?: { status?: string; message?: string };
        };

        if (
          res.status === 429 ||
          json?.error?.status === 'RESOURCE_EXHAUSTED' ||
          json?.error?.status === 'OVER_QUERY_LIMIT'
        ) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
          return;
        }

        if (!res.ok || !json?.displayName) {
          return;
        }

        if (active) {
          setPlaceData(json);
        }
      } catch {
        // Silently degrade to local fallback photography without false quota alerts
      } finally {
        if (active) {
          setPlacesLoading(false);
        }
      }
    }

    void loadCampusPlace();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (lightboxIndex === null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxIndex(null);
      if (e.key === 'ArrowRight' && placeData?.photos.length) {
        setLightboxIndex((prev) =>
          prev === null ? null : (prev + 1) % placeData.photos.length
        );
      }
      if (e.key === 'ArrowLeft' && placeData?.photos.length) {
        setLightboxIndex((prev) =>
          prev === null
            ? null
            : (prev - 1 + placeData.photos.length) % placeData.photos.length
        );
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxIndex, placeData?.photos.length]);

  const googlePhotos = placeData?.photos ?? [];
  const heroGooglePhoto = googlePhotos[0];
  const heroGoogleValid =
    Boolean(heroGooglePhoto) && !failedPhotoNames[heroGooglePhoto.name];

  const galleryGooglePhotos = googlePhotos.slice(1, 6);
  const activeLightboxPhoto =
    lightboxIndex !== null ? googlePhotos[lightboxIndex] ?? null : null;

  const markPhotoFailed = (name: string) => {
    setFailedPhotoNames((prev) => ({ ...prev, [name]: true }));
  };

  const markFallbackFailed = (idx: number) => {
    setFallbackFailed((prev) => ({ ...prev, [idx]: true }));
  };

  return (
    <div className="space-y-12 sm:space-y-14">
      {/* Section 1: Bennett University Campus Hero */}
      <section id="campus" className="space-y-5">
        <div className="relative rounded-2xl overflow-hidden border border-white/[0.1] bg-[#101014] min-h-[470px] sm:min-h-[540px] flex items-end shadow-[inset_0_1px_0_0_rgba(255,255,255,0.06)]">
          {heroGoogleValid ? (
            <img
              src={heroGooglePhoto.proxyUrl}
              alt={`${placeData?.displayName || 'Bennett University'} campus in Greater Noida (Google Places photo)`}
              referrerPolicy="no-referrer"
              onError={() => markPhotoFailed(heroGooglePhoto.name)}
              className="absolute inset-0 w-full h-full object-cover object-center"
            />
          ) : !fallbackFailed[0] ? (
            <img
              src={FALLBACK_IMAGES[0]}
              alt="Bennett University Greater Noida campus courtyard and academic blocks"
              referrerPolicy="no-referrer"
              onError={() => markFallbackFailed(0)}
              className="absolute inset-0 w-full h-full object-cover object-center"
            />
          ) : (
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,rgba(251,191,36,0.16),transparent_55%),linear-gradient(135deg,#121218_0%,#08080B_100%)] flex items-center justify-center"
            >
              <GraduationCap className="w-16 h-16 text-amber-400/30" />
            </div>
          )}

          {/* Measured contrast scrim for WCAG AA legibility across live photos */}
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-[#070709] via-[#070709]/78 to-[#070709]/25"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-r from-[#070709]/92 via-[#070709]/55 to-transparent"
          />

          {/* Top-right live Google Places attribution & photo credit */}
          {heroGoogleValid && (
            <div className="absolute top-4 right-4 z-10 flex items-center gap-2 rounded-lg bg-[#070709]/80 backdrop-blur-md border border-white/[0.12] px-3 py-1.5">
              <PhotoAttributionLabel photo={heroGooglePhoto} light />
            </div>
          )}

          <div className="relative z-10 w-full p-6 sm:p-10 lg:p-12 max-w-3xl">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs sm:text-sm font-medium text-amber-400 tracking-wide">
              <span>{placeData?.displayName || 'Bennett University'} · Greater Noida</span>
              {placeData?.rating !== null && placeData?.rating !== undefined && (
                <span className="inline-flex items-center gap-1 text-zinc-200 font-mono tabular-nums">
                  <Star className="w-3.5 h-3.5 text-amber-400 fill-amber-400" aria-hidden="true" />
                  {placeData.rating.toFixed(1)}
                  {placeData.userRatingCount !== null && (
                    <span className="text-zinc-400">
                      ({placeData.userRatingCount.toLocaleString('en-IN')})
                    </span>
                  )}
                </span>
              )}
            </div>

            <h1 className="mt-3 text-3xl sm:text-5xl font-bold tracking-tight text-white [text-wrap:balance] leading-[1.1]">
              Campus life and hostel finances, unified in one calm ledger.
            </h1>

            <p className="mt-4 text-sm sm:text-base text-zinc-300 max-w-2xl leading-relaxed">
              Built for Bennett University hostel residents. Record daily ₹ expenses, scan canteen or store receipts with your camera, stay under a ₹50,000 monthly spending cap, and track totals in USD or EUR.
            </p>

            {placeData?.formattedAddress && (
              <p className="mt-3 inline-flex items-center gap-1.5 text-xs text-zinc-300">
                <MapPin className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
                <span>{placeData.formattedAddress}</span>
              </p>
            )}

            <div className="mt-7 flex flex-wrap items-center gap-4">
              {isSignedIn ? (
                <>
                  <button
                    type="button"
                    onClick={onOpenLedger}
                    className="inline-flex items-center gap-2.5 px-6 py-3 text-sm font-semibold text-zinc-950 bg-amber-400 rounded-lg hover:bg-amber-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <span>Open Monthly Ledger</span>
                    <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                  </button>
                  <span className="text-xs text-zinc-300">
                    Signed in as{' '}
                    <strong className="font-medium text-white">
                      {userName || 'Bennett Student'}
                    </strong>
                    {' · '}
                    <button
                      type="button"
                      onClick={onSignOut}
                      className="text-zinc-300 hover:text-white underline underline-offset-4 cursor-pointer"
                    >
                      Sign out
                    </button>
                  </span>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={onGoogleSignIn}
                    disabled={authLoading}
                    className="inline-flex items-center gap-3 px-6 py-3 text-sm font-semibold text-zinc-950 bg-amber-400 rounded-lg hover:bg-amber-300 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        fill="currentColor"
                        d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27c3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10c5.35 0 9.25-3.67 9.25-9.09c0-1.15-.15-1.81-.15-1.81Z"
                      />
                    </svg>
                    <span>{authLoading ? 'Signing in...' : 'Continue with Google'}</span>
                  </button>
                  {placeData?.googleMapsUri && (
                    <a
                      href={placeData.googleMapsUri}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-200 hover:text-amber-300 underline underline-offset-4"
                    >
                      <span>View campus on Google Maps</span>
                      <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                    </a>
                  )}
                </>
              )}
            </div>

            {authError && (
              <p role="alert" className="mt-4 text-sm text-rose-400">
                {authError}
              </p>
            )}
          </div>
        </div>

        {/* Full-width 4-column campus & ledger overview strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-[#101014] border border-white/[0.08] rounded-xl p-4 sm:p-5">
            <p className="text-lg sm:text-xl font-bold font-mono tabular-nums text-white">
              Greater Noida
            </p>
            <p className="mt-1 text-xs text-zinc-400">
              Bennett University campus
            </p>
          </div>
          <div className="bg-[#101014] border border-white/[0.08] rounded-xl p-4 sm:p-5">
            <p className="text-lg sm:text-xl font-bold font-mono tabular-nums text-amber-400">
              ₹50,000 Cap
            </p>
            <p className="mt-1 text-xs text-zinc-400">
              Configurable monthly spending limit
            </p>
          </div>
          <div className="bg-[#101014] border border-white/[0.08] rounded-xl p-4 sm:p-5">
            <p className="text-lg sm:text-xl font-bold font-mono tabular-nums text-white">
              INR · USD · EUR
            </p>
            <p className="mt-1 text-xs text-zinc-400">
              Live exchange conversion for students
            </p>
          </div>
          <div className="bg-[#101014] border border-white/[0.08] rounded-xl p-4 sm:p-5">
            <p className="text-lg sm:text-xl font-bold font-mono tabular-nums text-emerald-400">
              4 Categories
            </p>
            <p className="mt-1 text-xs text-zinc-400">
              Food, Hostel, Books &amp; Entertainment
            </p>
          </div>
        </div>
      </section>

      {/* Section 2: Google Places Photos of Bennett University, Greater Noida */}
      <section id="hostel-life" className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2">
          <div>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-white [text-wrap:balance]">
              Bennett University, Greater Noida on Google
            </h2>
            <p className="mt-1.5 text-sm text-zinc-400 max-w-2xl">
              Real campus photographs retrieved via Google Places API (New). Click any photo to inspect full resolution and contributor credit.
            </p>
          </div>
          {placeData?.googleMapsUri && (
            <a
              href={placeData.googleMapsUri}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-400 hover:text-amber-300 underline underline-offset-4 whitespace-nowrap shrink-0"
            >
              <span>Explore on Google Maps</span>
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            </a>
          )}
        </div>

        {placesLoading ? (
          <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
            <div className="md:col-span-7 h-72 sm:h-80 rounded-2xl bg-[#101014] border border-white/[0.08] animate-pulse" />
            <div className="md:col-span-5 grid grid-cols-2 gap-4">
              <div className="h-36 sm:h-[152px] rounded-xl bg-[#101014] border border-white/[0.08] animate-pulse" />
              <div className="h-36 sm:h-[152px] rounded-xl bg-[#101014] border border-white/[0.08] animate-pulse" />
              <div className="h-36 sm:h-[152px] rounded-xl bg-[#101014] border border-white/[0.08] animate-pulse" />
              <div className="h-36 sm:h-[152px] rounded-xl bg-[#101014] border border-white/[0.08] animate-pulse" />
            </div>
          </div>
        ) : galleryGooglePhotos.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-stretch">
            {/* Featured Google campus photo */}
            {galleryGooglePhotos[0] && (
              <div className="md:col-span-7 flex flex-col bg-[#101014] border border-white/[0.08] rounded-2xl overflow-hidden">
                <button
                  type="button"
                  onClick={() => setLightboxIndex(1)}
                  className="relative flex-1 min-h-[280px] sm:min-h-[340px] w-full overflow-hidden group cursor-pointer text-left"
                >
                  {!failedPhotoNames[galleryGooglePhotos[0].name] ? (
                    <img
                      src={galleryGooglePhotos[0].proxyUrl}
                      alt="Bennett University Greater Noida campus view from Google Places"
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      onError={() => markPhotoFailed(galleryGooglePhotos[0].name)}
                      className="absolute inset-0 w-full h-full object-cover object-center transition-transform duration-500 group-hover:scale-[1.02]"
                    />
                  ) : (
                    <img
                      src={FALLBACK_IMAGES[1]}
                      alt="Bennett University student residence courtyard"
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      className="absolute inset-0 w-full h-full object-cover object-center"
                    />
                  )}
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 bg-gradient-to-t from-[#070709]/80 via-transparent to-transparent"
                  />
                  <div className="absolute bottom-3 left-4 right-4 flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-white">
                      Campus Grounds · Greater Noida
                    </span>
                    <span className="text-[11px] font-medium text-amber-300">
                      Expand photo
                    </span>
                  </div>
                </button>
                <div className="px-4 py-2.5 border-t border-white/[0.06] flex items-center justify-between gap-2 bg-[#0D0D11]">
                  <PhotoAttributionLabel photo={galleryGooglePhotos[0]} />
                </div>
              </div>
            )}

            {/* Grid of additional Google Places photos */}
            <div className="md:col-span-5 grid grid-cols-2 gap-4">
              {galleryGooglePhotos.slice(1, 5).map((photo, idx) => {
                const overallIdx = idx + 2;
                const fallbackIdx = (idx % 2) + 1;
                const isFailed = Boolean(failedPhotoNames[photo.name]);
                return (
                  <div
                    key={photo.name}
                    className="flex flex-col bg-[#101014] border border-white/[0.08] rounded-xl overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => setLightboxIndex(overallIdx)}
                      className="relative flex-1 min-h-[130px] sm:min-h-[148px] w-full overflow-hidden group cursor-pointer"
                      aria-label={`View Bennett University Greater Noida Google photo ${overallIdx + 1}`}
                    >
                      {!isFailed ? (
                        <img
                          src={photo.proxyUrl}
                          alt={`Bennett University Greater Noida campus photo ${overallIdx + 1} via Google Places`}
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          onError={() => markPhotoFailed(photo.name)}
                          className="absolute inset-0 w-full h-full object-cover object-center transition-transform duration-500 group-hover:scale-[1.03]"
                        />
                      ) : (
                        <img
                          src={FALLBACK_IMAGES[fallbackIdx]}
                          alt="Bennett University Greater Noida campus architecture"
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          className="absolute inset-0 w-full h-full object-cover object-center"
                        />
                      )}
                    </button>
                    <div className="px-2.5 py-2 border-t border-white/[0.06] bg-[#0D0D11] truncate">
                      <PhotoAttributionLabel photo={photo} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            <article className="lg:col-span-7 relative rounded-2xl overflow-hidden border border-white/[0.08] bg-[#101014] min-h-[300px] flex items-end">
              <img
                src={FALLBACK_IMAGES[1]}
                alt="Student hostel residence blocks and evening courtyard at Bennett University"
                referrerPolicy="no-referrer"
                className="absolute inset-0 w-full h-full object-cover object-center"
              />
              <div
                aria-hidden="true"
                className="absolute inset-0 bg-gradient-to-t from-[#070709] via-[#070709]/65 to-transparent"
              />
              <div className="relative z-10 p-6 sm:p-8 max-w-xl">
                <p className="text-xs font-medium text-amber-400">
                  Student Residences &amp; Dining
                </p>
                <h3 className="mt-1.5 text-xl font-semibold text-white">
                  Hostel blocks, laundry &amp; night canteen
                </h3>
                <p className="mt-2 text-xs sm:text-sm text-zinc-300 leading-relaxed">
                  Separate everyday campus food and hostel maintenance from semester-long expenses, and flag monthly recurring bills once so future months stay populated automatically.
                </p>
              </div>
            </article>

            <article className="lg:col-span-5 relative rounded-2xl overflow-hidden border border-white/[0.08] bg-[#101014] min-h-[300px] flex items-end">
              <img
                src={FALLBACK_IMAGES[2]}
                alt="University central library and study atrium"
                referrerPolicy="no-referrer"
                className="absolute inset-0 w-full h-full object-cover object-center"
              />
              <div
                aria-hidden="true"
                className="absolute inset-0 bg-gradient-to-t from-[#070709] via-[#070709]/70 to-transparent"
              />
              <div className="relative z-10 p-6 sm:p-8">
                <p className="text-xs font-medium text-amber-400">
                  Central Library &amp; Labs
                </p>
                <h3 className="mt-1.5 text-xl font-semibold text-white">
                  Books, lab manuals &amp; printouts
                </h3>
                <p className="mt-2 text-xs sm:text-sm text-zinc-300 leading-relaxed">
                  Snap any bookstore or stationery bill with your device camera to extract the date and ₹ amount directly into your ledger.
                </p>
              </div>
            </article>
          </div>
        )}
      </section>

      {/* Interactive Google Map of Bennett University, Greater Noida */}
      {placeData?.location && (
        <section id="campus-map" className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2">
            <div>
              <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
                Campus Location · Greater Noida
              </h2>
              {placeData.formattedAddress && (
                <p className="mt-1 text-xs sm:text-sm text-zinc-400">
                  {placeData.formattedAddress}
                </p>
              )}
            </div>
            {placeData.googleMapsUri && (
              <a
                href={placeData.googleMapsUri}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-400 hover:text-amber-300 underline underline-offset-4 whitespace-nowrap shrink-0"
              >
                <span>Open directions in Google Maps</span>
                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              </a>
            )}
          </div>
          <BennettCampusMap place={placeData} />
        </section>
      )}

      {/* Section 3: Core Capabilities (Asymmetric Editorial Grid) */}
      <section
        id="capabilities"
        className="bg-[#101014] border border-white/[0.08] rounded-2xl p-6 sm:p-10 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.04)]"
      >
        <div className="pb-6 border-b border-white/[0.08] flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
          <div>
            <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
              Disciplined monthly hostel accounting
            </h2>
            <p className="mt-1 text-sm text-zinc-400">
              Every tool a Bennett student needs on one clean screen, synced privately to Google Auth &amp; Firestore.
            </p>
          </div>
          <button
            type="button"
            onClick={isSignedIn ? onOpenLedger : onGoogleSignIn}
            disabled={authLoading}
            className="text-xs font-semibold text-amber-400 hover:text-amber-300 underline underline-offset-4 whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-auto"
          >
            {isSignedIn ? 'Go to your ledger' : 'Sign in to start tracking'}
          </button>
        </div>

        <div className="mt-8 grid grid-cols-1 md:grid-cols-12 gap-8">
          <div className="md:col-span-7 space-y-6">
            <div>
              <h3 className="text-base font-semibold text-white">
                01. Camera Receipt Capture &amp; Auto-Extraction
              </h3>
              <p className="mt-1.5 text-sm text-zinc-400 leading-relaxed">
                Use your phone or laptop camera to photograph any campus receipt. AI extracts the payable ₹ total, date, merchant name, and category so you can save it in one tap.
              </p>
            </div>

            <div className="pt-6 border-t border-white/[0.06]">
              <h3 className="text-base font-semibold text-white">
                02. Monthly ₹50,000 Max Budget &amp; Color-Coded Alerts
              </h3>
              <p className="mt-1.5 text-sm text-zinc-400 leading-relaxed">
                Set a spending ceiling up to ₹50,000 per month with an optional hard cap. As spending reaches 75%, 90%, or 100%, the ledger theme shifts to warn you before you overspend.
              </p>
            </div>
          </div>

          <div className="md:col-span-5 space-y-6 md:border-l md:border-white/[0.08] md:pl-8">
            <div>
              <h3 className="text-base font-semibold text-white">
                03. Savings Goals &amp; Monthly History
              </h3>
              <p className="mt-1.5 text-sm text-zinc-400 leading-relaxed">
                Track allowance savings goals, sweep unspent budget surplus into savings deposits, and switch between previous months via tabs or dropdown.
              </p>
            </div>

            <div className="pt-6 border-t border-white/[0.06]">
              <h3 className="text-base font-semibold text-white">
                04. USD &amp; EUR Currency Conversion
              </h3>
              <p className="mt-1.5 text-sm text-zinc-400 leading-relaxed">
                International students can view their monthly ₹ total and budget limit converted into USD ($) or EUR (€) using live daily exchange rates.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Section 4: Four Hostel Categories */}
      <section id="categories" className="space-y-4">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="text-lg font-semibold text-white">
            Four focused spending categories
          </h2>
          <span className="text-xs text-zinc-500">
            Visualized with an interactive ₹ bar chart
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {EXPENSE_CATEGORIES.map((category) => {
            const meta = CATEGORY_META[category];
            return (
              <div
                key={category}
                className="bg-[#101014] border border-white/[0.08] rounded-2xl p-5 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.04)]"
              >
                <div className="flex items-center gap-2.5">
                  <span
                    className="w-2.5 h-2.5 rounded-xs shrink-0"
                    style={{ backgroundColor: meta.color }}
                    aria-hidden="true"
                  />
                  <h3 className="text-sm font-semibold text-zinc-100">
                    {category}
                  </h3>
                </div>
                <p className="mt-2 text-xs text-zinc-400 leading-relaxed">
                  {meta.description}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Quiet Editorial Footer */}
      <footer className="pt-6 border-t border-white/[0.08] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 text-xs text-zinc-500">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <span className="font-semibold text-zinc-200">Bennett Ledger</span>
          <span aria-hidden="true">·</span>
          <span>
            {placeData?.displayName || 'Bennett University'}, Greater Noida
          </span>
        </div>

        <div className="flex items-center gap-5">
          <a href="#campus" className="hover:text-zinc-300 transition-colors">
            Top
          </a>
          <a href="#hostel-life" className="hover:text-zinc-300 transition-colors">
            Photos
          </a>
          {placeData?.location && (
            <a href="#campus-map" className="hover:text-zinc-300 transition-colors">
              Map
            </a>
          )}
          <button
            type="button"
            onClick={isSignedIn ? onOpenLedger : onGoogleSignIn}
            disabled={authLoading}
            className="text-amber-400 hover:text-amber-300 font-medium cursor-pointer"
          >
            {isSignedIn ? 'Open Monthly Ledger' : 'Continue with Google'}
          </button>
        </div>
      </footer>

      {/* Lightbox Modal for Full-Resolution Google Campus Photos */}
      {activeLightboxPhoto && lightboxIndex !== null && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Bennett University Greater Noida campus photo viewer"
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4 sm:p-6"
          onClick={() => setLightboxIndex(null)}
        >
          <div
            className="relative w-full max-w-4xl bg-[#101014] border border-white/[0.12] rounded-2xl overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 sm:px-6 py-3.5 border-b border-white/[0.08]">
              <div className="text-xs sm:text-sm text-zinc-200 font-medium">
                {placeData?.displayName || 'Bennett University'} · Photo{' '}
                <span className="font-mono tabular-nums text-zinc-400">
                  {lightboxIndex + 1}/{googlePhotos.length}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setLightboxIndex(null)}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.08] cursor-pointer"
                aria-label="Close photo viewer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="relative bg-[#070709] aspect-[16/10] flex items-center justify-center">
              <img
                src={activeLightboxPhoto.proxyUrl}
                alt={`Bennett University Greater Noida photo ${lightboxIndex + 1} via Google Places`}
                referrerPolicy="no-referrer"
                className="w-full h-full object-contain"
              />

              {googlePhotos.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      setLightboxIndex(
                        (lightboxIndex - 1 + googlePhotos.length) %
                          googlePhotos.length
                      )
                    }
                    className="absolute left-3 top-1/2 -translate-y-1/2 p-2 rounded-full bg-black/65 border border-white/[0.14] text-white hover:bg-black/85 cursor-pointer"
                    aria-label="Previous photo"
                  >
                    <ChevronLeft className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setLightboxIndex((lightboxIndex + 1) % googlePhotos.length)
                    }
                    className="absolute right-3 top-1/2 -translate-y-1/2 p-2 rounded-full bg-black/65 border border-white/[0.14] text-white hover:bg-black/85 cursor-pointer"
                    aria-label="Next photo"
                  >
                    <ChevronRight className="w-5 h-5" />
                  </button>
                </>
              )}
            </div>

            <div className="px-4 sm:px-6 py-3 border-t border-white/[0.08] flex flex-wrap items-center justify-between gap-3">
              <PhotoAttributionLabel photo={activeLightboxPhoto} />
              {placeData?.googleMapsUri && (
                <a
                  href={placeData.googleMapsUri}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-400 hover:text-amber-300 underline underline-offset-4"
                >
                  <span>Open on Google Maps</span>
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                </a>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
