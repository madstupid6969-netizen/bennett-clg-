import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Check,
  Loader2,
  RefreshCw,
  Repeat,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import {
  DATE_REGEX,
  EXPENSE_CATEGORIES,
  ExpenseCategory,
  MAX_AMOUNT,
  MAX_NOTE_LENGTH,
  MIN_AMOUNT,
  ScannedReceiptResult,
  formatINR,
  getTodayDateString,
} from '../types/expense';

interface ReceiptScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaveExpense: (payload: {
    date: string;
    category: ExpenseCategory;
    amount: number;
    note: string;
    isRecurring: boolean;
  }) => Promise<string | null>;
  onFillForm: (payload: {
    date: string;
    category: ExpenseCategory;
    amount: string;
    note: string;
    isRecurring: boolean;
  }) => void;
}

type ScannerStage = 'camera' | 'scanning' | 'review';

export function ReceiptScannerModal({
  isOpen,
  onClose,
  onSaveExpense,
  onFillForm,
}: ReceiptScannerModalProps) {
  const [stage, setStage] = useState<ScannerStage>('camera');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [capturedPreview, setCapturedPreview] = useState<string | null>(null);

  const [scanError, setScanError] = useState<string | null>(null);
  const [confidenceNote, setConfidenceNote] = useState<string>('');

  // Editable extracted fields
  const [dateInput, setDateInput] = useState<string>(getTodayDateString);
  const [categoryInput, setCategoryInput] = useState<ExpenseCategory>('Food');
  const [amountInput, setAmountInput] = useState<string>('');
  const [noteInput, setNoteInput] = useState<string>('');
  const [isRecurringInput, setIsRecurringInput] = useState<boolean>(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraReady(false);
  }, []);

  const startCamera = useCallback(async () => {
    stopCamera();
    setCameraError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError(
        'Live camera preview is not available in this browser. Use "Upload / Take Photo" below instead.'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: facingMode },
          width: { ideal: 1280 },
          height: { ideal: 960 },
        },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
        setCameraReady(true);
      }
    } catch {
      setCameraError(
        'Camera access was blocked or unavailable. Allow camera permission or use "Upload / Take Photo" below.'
      );
    }
  }, [facingMode, stopCamera]);

  useEffect(() => {
    if (!isOpen) {
      stopCamera();
      return;
    }

    setStage('camera');
    setCapturedPreview(null);
    setScanError(null);
    setSaveError(null);
    setConfidenceNote('');
    setDateInput(getTodayDateString());
    setCategoryInput('Food');
    setAmountInput('');
    setNoteInput('');
    setIsRecurringInput(false);

    startCamera();

    return () => {
      stopCamera();
    };
  }, [isOpen, startCamera, stopCamera]);

  const analyzeReceiptImage = async (dataUrl: string, mimeType: string) => {
    stopCamera();
    setCapturedPreview(dataUrl);
    setStage('scanning');
    setScanError(null);
    setSaveError(null);

    try {
      const response = await fetch('/api/scan-receipt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: dataUrl,
          mimeType,
        }),
      });

      const payload = (await response.json()) as ScannedReceiptResult & {
        error?: string;
      };

      if (!response.ok) {
        setScanError(
          payload.error || 'Could not scan receipt. Please review or enter details manually.'
        );
        setStage('review');
        return;
      }

      if (typeof payload.amount === 'number' && payload.amount > 0) {
        setAmountInput(String(payload.amount));
      } else {
        setAmountInput('');
      }

      if (payload.date && DATE_REGEX.test(payload.date)) {
        setDateInput(payload.date);
      } else {
        setDateInput(getTodayDateString());
      }

      if (EXPENSE_CATEGORIES.includes(payload.category)) {
        setCategoryInput(payload.category);
      } else {
        setCategoryInput('Entertainment & Others');
      }

      setNoteInput((payload.merchantName ?? '').slice(0, MAX_NOTE_LENGTH));
      setConfidenceNote(payload.confidenceNote ?? '');
      setStage('review');
    } catch {
      setScanError(
        'Network error while scanning receipt. You can still enter the details manually below.'
      );
      setStage('review');
    }
  };

  const handleCaptureFrame = () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || !video.videoWidth || !video.videoHeight) return;

    const maxDim = 1280;
    const scale = Math.min(1, maxDim / Math.max(video.videoWidth, video.videoHeight));
    const width = Math.round(video.videoWidth * scale);
    const height = Math.round(video.videoHeight * scale);

    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, width, height);

    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    void analyzeReceiptImage(dataUrl, 'image/jpeg');
  };

  const handleFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : null;
      if (!result) return;

      const img = new Image();
      img.onload = () => {
        const canvas = canvasRef.current;
        if (!canvas) {
          void analyzeReceiptImage(result, file.type || 'image/jpeg');
          return;
        }
        const maxDim = 1280;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const width = Math.round(img.width * scale);
        const height = Math.round(img.height * scale);
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, width, height);
        const compressed = canvas.toDataURL('image/jpeg', 0.85);
        void analyzeReceiptImage(compressed, 'image/jpeg');
      };
      img.src = result;
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleRetake = () => {
    setCapturedPreview(null);
    setScanError(null);
    setSaveError(null);
    setConfidenceNote('');
    setStage('camera');
    void startCamera();
  };

  const handleDirectSave = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSaveError(null);

    const trimmedDate = dateInput.trim();
    if (!DATE_REGEX.test(trimmedDate)) {
      setSaveError('Please select a valid date.');
      return;
    }

    const parsedAmount = Number(amountInput);
    if (!Number.isFinite(parsedAmount) || parsedAmount < MIN_AMOUNT) {
      setSaveError('Enter an amount greater than ₹0.');
      return;
    }
    const roundedAmount = Math.round(parsedAmount * 100) / 100;
    if (roundedAmount > MAX_AMOUNT) {
      setSaveError(`Amount cannot exceed ${formatINR(MAX_AMOUNT)}.`);
      return;
    }

    setSaving(true);
    const err = await onSaveExpense({
      date: trimmedDate,
      category: categoryInput,
      amount: roundedAmount,
      note: noteInput.trim().slice(0, MAX_NOTE_LENGTH),
      isRecurring: isRecurringInput,
    });
    setSaving(false);

    if (err) {
      setSaveError(err);
      return;
    }

    stopCamera();
    onClose();
  };

  const handleUseInForm = () => {
    onFillForm({
      date: DATE_REGEX.test(dateInput.trim()) ? dateInput.trim() : getTodayDateString(),
      category: categoryInput,
      amount: amountInput,
      note: noteInput.trim().slice(0, MAX_NOTE_LENGTH),
      isRecurring: isRecurringInput,
    });
    stopCamera();
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="receipt-scanner-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
    >
      <div className="w-full max-w-2xl bg-[#101014] border border-white/[0.12] rounded-2xl overflow-hidden shadow-2xl">
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-white/[0.08] flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Camera className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
            <h2 id="receipt-scanner-title" className="text-base font-semibold text-white">
              Scan Receipt with Camera
            </h2>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            aria-label="Close receipt scanner"
            className="p-1.5 text-zinc-400 hover:text-white hover:bg-white/[0.08] rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <canvas ref={canvasRef} className="hidden" aria-hidden="true" />
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={handleFileSelected}
          className="hidden"
        />

        {/* Modal Body */}
        <div className="p-6">
          {stage === 'camera' && (
            <div className="space-y-4">
              <div className="relative aspect-[4/3] w-full bg-[#070709] border border-white/[0.08] rounded-xl overflow-hidden flex items-center justify-center">
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  autoPlay
                  className={`w-full h-full object-cover ${cameraReady ? 'opacity-100' : 'opacity-0'}`}
                />

                {/* Viewfinder frame overlay */}
                {cameraReady && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-6 border border-dashed border-amber-400/50 rounded-xl"
                  />
                )}

                {!cameraReady && !cameraError && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-xs text-zinc-400">
                    <Loader2 className="w-5 h-5 text-amber-400 animate-spin" aria-hidden="true" />
                    <span>Starting device camera...</span>
                  </div>
                )}

                {cameraError && (
                  <div className="absolute inset-0 p-6 flex flex-col items-center justify-center text-center gap-3">
                    <Camera className="w-8 h-8 text-zinc-500" aria-hidden="true" />
                    <p className="text-xs text-zinc-300 max-w-sm leading-relaxed">
                      {cameraError}
                    </p>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="h-10 px-4 inline-flex items-center gap-2 text-xs font-medium text-zinc-200 bg-white/[0.06] border border-white/[0.1] rounded-lg hover:bg-white/[0.1] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Upload / Take Photo</span>
                  </button>

                  {cameraReady && (
                    <button
                      type="button"
                      onClick={() =>
                        setFacingMode((prev) =>
                          prev === 'environment' ? 'user' : 'environment'
                        )
                      }
                      className="h-10 px-3 inline-flex items-center gap-1.5 text-xs font-medium text-zinc-300 bg-white/[0.04] border border-white/[0.08] rounded-lg hover:bg-white/[0.08] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Flip Camera</span>
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleCaptureFrame}
                  disabled={!cameraReady}
                  className="h-10 px-5 inline-flex items-center gap-2 text-xs font-semibold text-zinc-950 bg-amber-400 rounded-lg hover:bg-amber-300 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Camera className="w-4 h-4" aria-hidden="true" />
                  <span>Capture &amp; Extract</span>
                </button>
              </div>
            </div>
          )}

          {stage === 'scanning' && (
            <div className="py-10 flex flex-col items-center justify-center text-center gap-4">
              {capturedPreview && (
                <img
                  src={capturedPreview}
                  alt="Captured receipt"
                  className="h-44 w-auto rounded-xl border border-white/[0.1] object-contain bg-[#070709]"
                />
              )}
              <div className="flex items-center gap-2.5 text-sm font-medium text-zinc-100">
                <Loader2 className="w-4 h-4 text-amber-400 animate-spin" aria-hidden="true" />
                <span>Reading receipt amount and date...</span>
              </div>
              <p className="text-xs text-zinc-400">
                Extracting total ₹ payable, date, and category from your photo.
              </p>
            </div>
          )}

          {stage === 'review' && (
            <form onSubmit={handleDirectSave} className="space-y-5" noValidate>
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-5 items-start">
                {/* Preview Thumbnail */}
                <div className="sm:col-span-5 space-y-2.5">
                  {capturedPreview && (
                    <div className="bg-[#070709] border border-white/[0.08] rounded-xl overflow-hidden">
                      <img
                        src={capturedPreview}
                        alt="Captured receipt preview"
                        className="w-full h-56 object-contain"
                      />
                    </div>
                  )}
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleRetake}
                      className="flex-1 h-9 px-3 inline-flex items-center justify-center gap-1.5 text-xs font-medium text-zinc-300 bg-white/[0.05] border border-white/[0.08] rounded-lg hover:bg-white/[0.1] transition-colors cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Retake</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="flex-1 h-9 px-3 inline-flex items-center justify-center gap-1.5 text-xs font-medium text-zinc-300 bg-white/[0.05] border border-white/[0.08] rounded-lg hover:bg-white/[0.1] transition-colors cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Another Photo</span>
                    </button>
                  </div>
                </div>

                {/* Extracted Editable Fields */}
                <div className="sm:col-span-7 space-y-3.5">
                  {scanError ? (
                    <div
                      role="alert"
                      className="flex items-start gap-2 px-3.5 py-2.5 bg-amber-500/10 border border-amber-500/30 rounded-xl text-xs text-amber-200"
                    >
                      <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
                      <span>{scanError}</span>
                    </div>
                  ) : (
                    confidenceNote && (
                      <div className="flex items-start gap-2 px-3.5 py-2.5 bg-emerald-500/10 border border-emerald-500/25 rounded-xl text-xs text-emerald-200">
                        <Sparkles className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
                        <span>{confidenceNote}</span>
                      </div>
                    )
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="scan-amount"
                        className="block text-xs font-medium text-zinc-300 mb-1"
                      >
                        Extracted Amount (₹)
                      </label>
                      <div className="relative">
                        <span
                          aria-hidden="true"
                          className="absolute left-3 top-1/2 -translate-y-1/2 text-sm font-mono text-zinc-400 pointer-events-none"
                        >
                          ₹
                        </span>
                        <input
                          id="scan-amount"
                          type="number"
                          inputMode="decimal"
                          min={MIN_AMOUNT}
                          max={MAX_AMOUNT}
                          step="0.01"
                          placeholder="0.00"
                          value={amountInput}
                          onChange={(e) => {
                            setAmountInput(e.target.value);
                            if (saveError) setSaveError(null);
                          }}
                          required
                          className="w-full h-10 pl-7 pr-3 text-sm font-mono tabular-nums text-white bg-[#09090C] border border-white/[0.12] rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-400/25 focus:border-amber-400/70"
                        />
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="scan-date"
                        className="block text-xs font-medium text-zinc-300 mb-1"
                      >
                        Extracted Date
                      </label>
                      <input
                        id="scan-date"
                        type="date"
                        value={dateInput}
                        onChange={(e) => {
                          setDateInput(e.target.value);
                          if (saveError) setSaveError(null);
                        }}
                        required
                        className="w-full h-10 px-3 text-sm text-zinc-100 bg-[#09090C] border border-white/[0.12] rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-400/25 focus:border-amber-400/70"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="scan-category"
                      className="block text-xs font-medium text-zinc-300 mb-1"
                    >
                      Category
                    </label>
                    <select
                      id="scan-category"
                      value={categoryInput}
                      onChange={(e) =>
                        setCategoryInput(e.target.value as ExpenseCategory)
                      }
                      className="w-full h-10 px-3 text-sm text-zinc-100 bg-[#09090C] border border-white/[0.12] rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-400/25 focus:border-amber-400/70"
                    >
                      {EXPENSE_CATEGORIES.map((cat) => (
                        <option
                          key={cat}
                          value={cat}
                          className="bg-[#101014] text-zinc-100"
                        >
                          {cat}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="scan-note"
                      className="block text-xs font-medium text-zinc-300 mb-1"
                    >
                      Merchant / Name (optional)
                    </label>
                    <input
                      id="scan-note"
                      type="text"
                      maxLength={MAX_NOTE_LENGTH}
                      placeholder="e.g. Campus Canteen"
                      value={noteInput}
                      onChange={(e) => setNoteInput(e.target.value)}
                      className="w-full h-10 px-3 text-sm text-zinc-100 placeholder:text-zinc-600 bg-[#09090C] border border-white/[0.12] rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-400/25 focus:border-amber-400/70"
                    />
                  </div>

                  <label className="inline-flex items-center gap-2 cursor-pointer select-none pt-0.5">
                    <input
                      type="checkbox"
                      checked={isRecurringInput}
                      onChange={(e) => setIsRecurringInput(e.target.checked)}
                      className="w-4 h-4 accent-amber-400 rounded cursor-pointer"
                    />
                    <Repeat
                      className={`w-3.5 h-3.5 ${
                        isRecurringInput ? 'text-amber-400' : 'text-zinc-500'
                      }`}
                      aria-hidden="true"
                    />
                    <span className="text-xs text-zinc-200">
                      Flag as recurring monthly expense
                    </span>
                  </label>

                  {saveError && (
                    <p role="alert" className="text-xs font-medium text-rose-400">
                      {saveError}
                    </p>
                  )}

                  <div className="pt-2 flex flex-wrap items-center justify-end gap-2.5">
                    <button
                      type="button"
                      onClick={handleUseInForm}
                      className="h-10 px-4 text-xs font-medium text-zinc-200 bg-white/[0.06] border border-white/[0.1] rounded-lg hover:bg-white/[0.1] transition-colors whitespace-nowrap cursor-pointer"
                    >
                      Fill Main Form
                    </button>
                    <button
                      type="submit"
                      disabled={saving}
                      className="h-10 px-5 inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-950 bg-amber-400 rounded-lg hover:bg-amber-300 disabled:opacity-60 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{saving ? 'Saving...' : 'Save Expense'}</span>
                    </button>
                  </div>
                </div>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
