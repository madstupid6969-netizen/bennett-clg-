import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
]);

const VALID_CATEGORIES = new Set([
  'Food',
  'Hostel',
  'Books',
  'Entertainment & Others',
]);

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function isValidCalendarDate(dateStr: string): boolean {
  if (!DATE_REGEX.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

function createGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

interface CachedExchangeRates {
  data: {
    base: 'INR';
    rates: {
      USD: number;
      EUR: number;
    };
    rateDate: string;
    source: string;
  };
  fetchedAt: number;
}

const FX_CACHE_TTL_MS = 15 * 60 * 1000;
let cachedRates: CachedExchangeRates | null = null;

async function fetchLiveExchangeRates(forceRefresh = false) {
  if (
    !forceRefresh &&
    cachedRates &&
    Date.now() - cachedRates.fetchedAt < FX_CACHE_TTL_MS
  ) {
    return cachedRates.data;
  }

  // Primary: Frankfurter (European Central Bank reference rates)
  try {
    const res = await fetch(
      'https://api.frankfurter.dev/v1/latest?base=INR&symbols=USD,EUR',
      { signal: AbortSignal.timeout(5000) }
    );
    if (res.ok) {
      const json = (await res.json()) as {
        date?: string;
        rates?: { USD?: number; EUR?: number };
      };
      const usd = Number(json?.rates?.USD);
      const eur = Number(json?.rates?.EUR);
      if (Number.isFinite(usd) && usd > 0 && Number.isFinite(eur) && eur > 0) {
        const data = {
          base: 'INR' as const,
          rates: { USD: usd, EUR: eur },
          rateDate:
            typeof json.date === 'string' && json.date
              ? json.date
              : new Date().toISOString().slice(0, 10),
          source: 'Frankfurter (ECB)',
        };
        cachedRates = { data, fetchedAt: Date.now() };
        return data;
      }
    }
  } catch {
    // Fall through to secondary live FX provider
  }

  // Secondary: open.er-api.com live INR rates
  const fallbackRes = await fetch('https://open.er-api.com/v6/latest/INR', {
    signal: AbortSignal.timeout(5000),
  });
  if (!fallbackRes.ok) {
    throw new Error('Exchange rate service unavailable.');
  }
  const fallbackJson = (await fallbackRes.json()) as {
    result?: string;
    time_last_update_utc?: string;
    rates?: { USD?: number; EUR?: number };
  };
  const usd = Number(fallbackJson?.rates?.USD);
  const eur = Number(fallbackJson?.rates?.EUR);
  if (
    fallbackJson?.result !== 'success' ||
    !Number.isFinite(usd) ||
    usd <= 0 ||
    !Number.isFinite(eur) ||
    eur <= 0
  ) {
    throw new Error('Invalid exchange rate response received.');
  }

  const parsedDate = fallbackJson.time_last_update_utc
    ? new Date(fallbackJson.time_last_update_utc)
    : new Date();
  const rateDate = Number.isNaN(parsedDate.getTime())
    ? new Date().toISOString().slice(0, 10)
    : parsedDate.toISOString().slice(0, 10);

  const data = {
    base: 'INR' as const,
    rates: { USD: usd, EUR: eur },
    rateDate,
    source: 'ExchangeRate-API',
  };
  cachedRates = { data, fetchedAt: Date.now() };
  return data;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '10mb' }));

  app.get('/api/exchange-rates', async (req, res) => {
    try {
      const forceRefresh = req.query.refresh === '1';
      const ratesData = await fetchLiveExchangeRates(forceRefresh);
      return res.json(ratesData);
    } catch (err: unknown) {
      const message =
        err instanceof Error && err.message
          ? err.message
          : 'Unable to fetch current USD and EUR exchange rates.';
      return res.status(502).json({ error: message });
    }
  });

  // Google Places API (New) server-side proxy for Bennett University, Greater Noida
  // Docs: https://developers.google.com/maps/documentation/places/web-service/text-search?utm_campaign=gmp_mcp_codeassist_v1_aistudio
  app.get('/api/campus-places', async (_req, res) => {
    const mapsApiKey = (
      process.env.GOOGLE_MAPS_API_KEY ||
      process.env.VITE_GOOGLE_MAPS_API_KEY ||
      ''
    ).trim();

    if (!mapsApiKey) {
      return res.status(503).json({
        error: {
          status: 'UNCONFIGURED',
          message: 'Google Maps API key is not configured on the server.',
        },
      });
    }

    try {
      const fieldMask = [
        'places.id',
        'places.displayName',
        'places.formattedAddress',
        'places.location',
        'places.googleMapsUri',
        'places.rating',
        'places.userRatingCount',
        'places.photos',
      ].join(',');

      const placesRes = await fetch(
        'https://places.googleapis.com/v1/places:searchText',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Goog-Api-Key': mapsApiKey,
            'X-Goog-FieldMask': fieldMask,
            'X-Goog-Maps-Solution-ID': 'gmp_mcp_codeassist_v1_aistudio',
          },
          body: JSON.stringify({
            textQuery: 'Bennett University, Greater Noida',
            languageCode: 'en',
            regionCode: 'IN',
            pageSize: 1,
          }),
          signal: AbortSignal.timeout(8000),
        }
      );

      const payload = (await placesRes.json()) as {
        places?: Array<{
          id?: string;
          displayName?: { text?: string };
          formattedAddress?: string;
          location?: { latitude?: number; longitude?: number };
          googleMapsUri?: string;
          rating?: number;
          userRatingCount?: number;
          photos?: Array<{
            name?: string;
            widthPx?: number;
            heightPx?: number;
            authorAttributions?: Array<{
              displayName?: string;
              uri?: string;
              photoUri?: string;
            }>;
          }>;
        }>;
        error?: { status?: string; message?: string; code?: number };
      };

      if (!placesRes.ok) {
        const errStatus = payload?.error?.status || '';
        const isQuota =
          placesRes.status === 429 ||
          errStatus === 'RESOURCE_EXHAUSTED' ||
          errStatus === 'OVER_QUERY_LIMIT';
        return res.status(isQuota ? 429 : placesRes.status).json({
          error: {
            status: isQuota ? 'RESOURCE_EXHAUSTED' : errStatus || 'UPSTREAM_ERROR',
            message:
              payload?.error?.message ||
              'Unable to load Bennett University place details from Google Places.',
          },
        });
      }

      const place = payload?.places?.[0];
      if (!place) {
        return res.status(404).json({
          error: {
            status: 'NOT_FOUND',
            message: 'Bennett University place details were not found.',
          },
        });
      }

      const lat = Number(place.location?.latitude);
      const lng = Number(place.location?.longitude);
      const location =
        Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;

      const photos = (place.photos ?? [])
        .filter((p): p is NonNullable<typeof p> & { name: string } =>
          typeof p?.name === 'string' && p.name.startsWith('places/')
        )
        .slice(0, 6)
        .map((photo) => {
          const attributions = (photo.authorAttributions ?? [])
            .filter((attr) => typeof attr?.displayName === 'string' && attr.displayName.trim())
            .map((attr) => {
              const rawUri = typeof attr.uri === 'string' ? attr.uri.trim() : '';
              const normalizedUri = rawUri.startsWith('//')
                ? `https:${rawUri}`
                : rawUri.startsWith('http://') || rawUri.startsWith('https://')
                ? rawUri
                : '';
              return {
                displayName: attr.displayName!.trim(),
                uri: normalizedUri,
              };
            });

          return {
            name: photo.name,
            proxyUrl: `/api/campus-photo?name=${encodeURIComponent(photo.name)}&maxWidthPx=1200`,
            widthPx: Number(photo.widthPx) || 1200,
            heightPx: Number(photo.heightPx) || 800,
            authorAttributions: attributions,
          };
        });

      return res.json({
        placeId: place.id || '',
        displayName: place.displayName?.text || 'Bennett University',
        formattedAddress: place.formattedAddress || '',
        location,
        googleMapsUri: place.googleMapsUri || '',
        rating:
          typeof place.rating === 'number' && Number.isFinite(place.rating)
            ? place.rating
            : null,
        userRatingCount:
          typeof place.userRatingCount === 'number' &&
          Number.isFinite(place.userRatingCount)
            ? place.userRatingCount
            : null,
        photos,
      });
    } catch (err: unknown) {
      const message =
        err instanceof Error && err.message
          ? err.message
          : 'Failed to load campus details from Google Places.';
      return res.status(502).json({ error: { status: 'UPSTREAM_ERROR', message } });
    }
  });

  // Google Place Photos (New) proxy — streams photo media bytes without exposing the API key in <img> URLs
  // Docs: https://developers.google.com/maps/documentation/places/web-service/place-photos?utm_campaign=gmp_mcp_codeassist_v1_aistudio
  app.get('/api/campus-photo', async (req, res) => {
    const mapsApiKey = (
      process.env.GOOGLE_MAPS_API_KEY ||
      process.env.VITE_GOOGLE_MAPS_API_KEY ||
      ''
    ).trim();

    if (!mapsApiKey) {
      return res.status(503).json({
        error: { status: 'UNCONFIGURED', message: 'Google Maps API key not configured.' },
      });
    }

    const rawName = typeof req.query.name === 'string' ? req.query.name.trim() : '';
    if (!/^places\/[A-Za-z0-9_-]+\/photos\/[A-Za-z0-9_-]+$/.test(rawName)) {
      return res.status(400).json({
        error: { status: 'INVALID_ARGUMENT', message: 'Invalid Google Place photo reference.' },
      });
    }

    const requestedWidth = Number(req.query.maxWidthPx);
    const maxWidthPx =
      Number.isFinite(requestedWidth) && requestedWidth >= 200 && requestedWidth <= 2400
        ? Math.round(requestedWidth)
        : 1200;

    try {
      const mediaUrl = `https://places.googleapis.com/v1/${rawName}/media?maxWidthPx=${maxWidthPx}`;
      const mediaRes = await fetch(mediaUrl, {
        headers: {
          'X-Goog-Api-Key': mapsApiKey,
          'X-Goog-Maps-Solution-ID': 'gmp_mcp_codeassist_v1_aistudio',
        },
        signal: AbortSignal.timeout(10000),
      });

      if (!mediaRes.ok) {
        if (mediaRes.status === 429) {
          return res.status(429).json({
            error: { status: 'RESOURCE_EXHAUSTED', message: 'Google Places photo quota reached.' },
          });
        }
        return res.status(mediaRes.status).json({
          error: { status: 'UPSTREAM_ERROR', message: 'Could not retrieve Google Place photo.' },
        });
      }

      const contentType = mediaRes.headers.get('content-type') || 'image/jpeg';
      const arrayBuffer = await mediaRes.arrayBuffer();
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=300');
      return res.send(Buffer.from(arrayBuffer));
    } catch {
      return res.status(502).json({
        error: { status: 'UPSTREAM_ERROR', message: 'Failed to retrieve Google Place photo.' },
      });
    }
  });

  app.post('/api/scan-receipt', async (req, res) => {
    try {
      const ai = createGeminiClient();
      if (!ai) {
        return res.status(500).json({
          error:
            'GEMINI_API_KEY is not configured on the server. Please check Settings > Secrets.',
        });
      }

      const rawImage = typeof req.body?.imageBase64 === 'string' ? req.body.imageBase64.trim() : '';
      const rawMime =
        typeof req.body?.mimeType === 'string'
          ? req.body.mimeType.trim().toLowerCase()
          : 'image/jpeg';

      if (!rawImage) {
        return res.status(400).json({ error: 'No receipt image was provided.' });
      }

      const normalizedMime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
      if (!ALLOWED_MIME_TYPES.has(normalizedMime)) {
        return res.status(400).json({
          error: 'Unsupported image format. Please capture a JPEG, PNG, or WebP receipt photo.',
        });
      }

      const base64Data = rawImage.includes('base64,')
        ? rawImage.split('base64,')[1] ?? ''
        : rawImage;

      if (!base64Data || base64Data.length > 9_000_000) {
        return res.status(400).json({
          error: 'Receipt image is invalid or too large. Please capture a clearer smaller photo.',
        });
      }

      const todayStr = new Date().toISOString().slice(0, 10);

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: normalizedMime,
                data: base64Data,
              },
            },
            {
              text:
                `Extract the receipt details for a hostel student expense tracker in Indian Rupees (INR). ` +
                `Today's date is ${todayStr} for reference when parsing ambiguous 2-digit years or DD/MM/YY receipts. ` +
                `Return the final grand total amount paid in INR, the transaction date in YYYY-MM-DD format, ` +
                `the best matching category ("Food", "Hostel", "Books", or "Entertainment & Others"), and a short merchant/item name.`,
            },
          ],
        },
        config: {
          systemInstruction:
            'You are an accurate Indian retail and campus receipt parser. Extract the final total payable amount in INR (ignore subtotals if tax/discount is applied, prefer Grand Total / Net Payable / Paid). Format date strictly as YYYY-MM-DD (Indian receipts typically use DD/MM/YYYY or DD-MM-YY). If the image is not a receipt or the amount/date cannot be read, return 0 for amount and "" for date and explain clearly in confidenceNote.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              amount: {
                type: Type.NUMBER,
                description:
                  'Final total amount paid in INR as a positive number, or 0 if unreadable.',
              },
              date: {
                type: Type.STRING,
                description:
                  'Transaction date strictly in YYYY-MM-DD format, or empty string "" if unreadable.',
              },
              category: {
                type: Type.STRING,
                description:
                  'Best matching category: "Food", "Hostel", "Books", or "Entertainment & Others".',
              },
              merchantName: {
                type: Type.STRING,
                description:
                  'Concise merchant, canteen, or item name (max 60 characters), or empty string "".',
              },
              confidenceNote: {
                type: Type.STRING,
                description:
                  'Short one-sentence factual summary of extracted fields or what could not be read.',
              },
            },
            required: [
              'amount',
              'date',
              'category',
              'merchantName',
              'confidenceNote',
            ],
          },
        },
      });

      const rawJson = (response.text ?? '').trim();
      if (!rawJson) {
        return res.status(502).json({
          error: 'Could not extract receipt data from the image. Please try again with better lighting.',
        });
      }

      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(rawJson) as Record<string, unknown>;
      } catch {
        return res.status(502).json({
          error: 'Received malformed extraction output from AI. Please retake the receipt photo.',
        });
      }

      const rawAmount = Number(parsed.amount);
      const exceedsCap = Number.isFinite(rawAmount) && rawAmount > 50000;
      const validAmount =
        Number.isFinite(rawAmount) && rawAmount > 0 && rawAmount <= 50000
          ? Math.round(rawAmount * 100) / 100
          : null;

      const rawDate = typeof parsed.date === 'string' ? parsed.date.trim() : '';
      const validDate = isValidCalendarDate(rawDate) ? rawDate : null;

      const rawCategory =
        typeof parsed.category === 'string' ? parsed.category.trim() : '';
      const validCategory = VALID_CATEGORIES.has(rawCategory)
        ? rawCategory
        : 'Entertainment & Others';

      const merchantName =
        typeof parsed.merchantName === 'string'
          ? parsed.merchantName.trim().slice(0, 80)
          : '';

      const confidenceNote = exceedsCap
        ? `Detected ₹${Math.round(rawAmount).toLocaleString('en-IN')}, which exceeds the ₹50,000 single-expense limit.`
        : typeof parsed.confidenceNote === 'string' && parsed.confidenceNote.trim()
        ? parsed.confidenceNote.trim().slice(0, 200)
        : validAmount !== null
        ? 'Receipt scanned. Please verify the details below before saving.'
        : 'Could not clearly detect the total amount. Please enter or adjust before saving.';

      return res.json({
        amount: validAmount,
        date: validDate,
        category: validCategory,
        merchantName,
        confidenceNote,
      });
    } catch (err: unknown) {
      const errorObj = err as { status?: number; message?: string };
      const status =
        typeof errorObj?.status === 'number' && errorObj.status >= 400 && errorObj.status < 600
          ? errorObj.status
          : 500;
      const message =
        errorObj?.message || 'Failed to analyze receipt image. Please try again.';
      return res.status(status).json({ error: message });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Bennett Hostel Ledger server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
