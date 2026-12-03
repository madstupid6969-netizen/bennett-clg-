import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  User,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  AlertOctagon,
  AlertTriangle,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Globe,
  Lock,
  LogOut,
  Pencil,
  PiggyBank,
  Plus,
  RefreshCw,
  Repeat,
  Search,
  ShieldCheck,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import {
  CATEGORY_META,
  DATE_REGEX,
  EXPENSE_CATEGORIES,
  ExchangeRatesData,
  Expense,
  ExpenseCategory,
  InternationalCurrency,
  MAX_AMOUNT,
  MAX_NOTE_LENGTH,
  MIN_AMOUNT,
  MONTH_REGEX,
  MonthlyBudget,
  SavingEntryType,
  SavingRecord,
  USER_ID_MAX_LENGTH,
  USER_ID_REGEX,
  buildRecurringDateForMonth,
  formatDateHeading,
  formatINR,
  formatInternationalCurrency,
  formatMonthLabel,
  formatShortMonthLabel,
  getCurrentMonthString,
  getTodayDateString,
  shiftMonth,
} from '../types/expense';
import {
  OperationType,
  auth,
  db,
  googleProvider,
  handleFirestoreError,
} from '../lib/firebase';
import {
  BudgetAlertTier,
  CategoryBarChart,
  CategorySummaryItem,
} from './CategoryBarChart';
import { ReceiptScannerModal } from './ReceiptScannerModal';
import { CampusFrontPage } from './CampusFrontPage';
import { BurnRateLineChart } from './BurnRateLineChart';
import { downloadMonthExpensesCsv } from '../lib/csvExport';

interface DateGroup {
  date: string;
  total: number;
  items: Expense[];
}

const BUDGET_PRESETS = [5000, 10000, 25000, 50000] as const;

export function ExpenseTracker() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [expensesLoaded, setExpensesLoaded] = useState(false);
  const [budgets, setBudgets] = useState<MonthlyBudget[]>([]);
  const [savings, setSavings] = useState<SavingRecord[]>([]);
  const [loadingExpenses, setLoadingExpenses] = useState(false);
  const [boundaryError, setBoundaryError] = useState<Error | null>(null);

  const [selectedMonth, setSelectedMonth] = useState<string>(getCurrentMonthString);
  const [categoryFilter, setCategoryFilter] = useState<'All' | ExpenseCategory>('All');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [scannerOpen, setScannerOpen] = useState<boolean>(false);
  const [activeView, setActiveView] = useState<'frontpage' | 'ledger'>('frontpage');
  const [csvExported, setCsvExported] = useState<boolean>(false);

  // Live INR -> USD / EUR currency conversion state
  const [selectedFxCurrency, setSelectedFxCurrency] =
    useState<InternationalCurrency>('USD');
  const [exchangeRates, setExchangeRates] = useState<ExchangeRatesData | null>(
    null
  );
  const [ratesLoading, setRatesLoading] = useState<boolean>(false);
  const [ratesError, setRatesError] = useState<string | null>(null);

  // Add expense form state (date, category, amount in ₹, optional name/note, recurring flag)
  const [dateInput, setDateInput] = useState<string>(getTodayDateString);
  const [categoryInput, setCategoryInput] = useState<ExpenseCategory>('Food');
  const [noteInput, setNoteInput] = useState<string>('');
  const [amountInput, setAmountInput] = useState<string>('');
  const [isRecurringInput, setIsRecurringInput] = useState<boolean>(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [togglingRecurringId, setTogglingRecurringId] = useState<string | null>(null);

  // Monthly maximum budget editor state
  const [editingBudget, setEditingBudget] = useState(false);
  const [budgetAmountInput, setBudgetAmountInput] = useState<string>('');
  const [budgetEnforceCapInput, setBudgetEnforceCapInput] = useState<boolean>(true);
  const [budgetError, setBudgetError] = useState<string | null>(null);
  const [savingBudget, setSavingBudget] = useState(false);

  // Monthly savings goal & deposit form state
  const [editingSavingsGoal, setEditingSavingsGoal] = useState(false);
  const [savingsGoalInput, setSavingsGoalInput] = useState<string>('');
  const [savingsGoalError, setSavingsGoalError] = useState<string | null>(null);
  const [savingGoalBusy, setSavingGoalBusy] = useState(false);

  const [depositDateInput, setDepositDateInput] = useState<string>(getTodayDateString);
  const [depositAmountInput, setDepositAmountInput] = useState<string>('');
  const [depositNoteInput, setDepositNoteInput] = useState<string>('');
  const [depositError, setDepositError] = useState<string | null>(null);
  const [savingDeposit, setSavingDeposit] = useState(false);
  const [deletingSavingId, setDeletingSavingId] = useState<string | null>(null);

  const amountInputRef = useRef<HTMLInputElement>(null);
  const budgetInputRef = useRef<HTMLInputElement>(null);
  const savingsGoalInputRef = useRef<HTMLInputElement>(null);
  const populatingRef = useRef<boolean>(false);

  if (boundaryError) {
    throw boundaryError;
  }

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        setExpenses([]);
        setExpensesLoaded(false);
        setBudgets([]);
        setSavings([]);
        setLoadingExpenses(false);
      }
    });
    return () => unsubscribe();
  }, []);

  const loadExchangeRates = async (forceRefresh = false) => {
    setRatesLoading(true);
    setRatesError(null);
    try {
      const res = await fetch(
        forceRefresh ? '/api/exchange-rates?refresh=1' : '/api/exchange-rates'
      );
      const data = (await res.json()) as ExchangeRatesData & { error?: string };
      if (!res.ok || !data?.rates?.USD || !data?.rates?.EUR) {
        setRatesError(
          data?.error || 'Could not load current USD/EUR exchange rates.'
        );
        return;
      }
      setExchangeRates(data);
    } catch {
      setRatesError('Could not load current USD/EUR exchange rates.');
    } finally {
      setRatesLoading(false);
    }
  };

  useEffect(() => {
    if (!authReady || !user) return;
    void loadExchangeRates(false);
  }, [authReady, user]);

  // Listen to user's expenses
  useEffect(() => {
    if (!authReady || !user) return;

    setLoadingExpenses(true);
    const expensesPath = 'expenses';
    const q = query(
      collection(db, expensesPath),
      where('userId', '==', user.uid)
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const loaded: Expense[] = snapshot.docs.map((docSnap) => {
          const data = docSnap.data();
          const createdAtRaw = data.createdAt;
          const createdAtMs =
            createdAtRaw && typeof createdAtRaw.toMillis === 'function'
              ? createdAtRaw.toMillis()
              : 0;
          const monthStr = String(data.month ?? '');
          return {
            id: docSnap.id,
            userId: String(data.userId ?? ''),
            date: String(data.date ?? ''),
            month: monthStr,
            category: EXPENSE_CATEGORIES.includes(data.category)
              ? data.category
              : 'Entertainment & Others',
            note: String(data.note ?? ''),
            amount: Number(data.amount ?? 0),
            isRecurring: Boolean(data.isRecurring ?? false),
            recurringActive: Boolean(data.recurringActive ?? false),
            recurringSourceId: String(data.recurringSourceId ?? ''),
            lastPopulatedMonth: String(data.lastPopulatedMonth ?? monthStr),
            createdAtMs,
          };
        });
        setExpenses(loaded);
        setExpensesLoaded(true);
        setLoadingExpenses(false);
      },
      (error) => {
        setLoadingExpenses(false);
        try {
          handleFirestoreError(error, OperationType.LIST, expensesPath);
        } catch (wrappedError) {
          setBoundaryError(
            wrappedError instanceof Error
              ? wrappedError
              : new Error(String(wrappedError))
          );
        }
      }
    );

    return () => unsubscribe();
  }, [authReady, user]);

  // Auto-populate active recurring expenses into future months up to currentMonth / selectedMonth
  useEffect(() => {
    if (!authReady || !user || !expensesLoaded || populatingRef.current) return;

    const current = getCurrentMonthString();
    const maxHorizon = shiftMonth(current, 12);
    const targetHorizon =
      selectedMonth > current
        ? selectedMonth <= maxHorizon
          ? selectedMonth
          : maxHorizon
        : current;

    const activeSources = expenses.filter(
      (item) =>
        item.recurringActive &&
        item.recurringSourceId === '' &&
        MONTH_REGEX.test(item.month) &&
        DATE_REGEX.test(item.date)
    );

    if (activeSources.length === 0) return;

    const existingIds = new Set(expenses.map((item) => item.id));
    const batch = writeBatch(db);
    let opCount = 0;

    for (const src of activeSources) {
      if (opCount >= 400) break;
      const startFrom =
        MONTH_REGEX.test(src.lastPopulatedMonth) &&
        src.lastPopulatedMonth >= src.month
          ? src.lastPopulatedMonth
          : src.month;

      if (startFrom >= targetHorizon) continue;

      let cursor = shiftMonth(startFrom, 1);
      let latestPopulated = startFrom;

      while (cursor <= targetHorizon && opCount < 400) {
        const childId = `${src.id}_${cursor}`;
        if (!existingIds.has(childId) && cursor > src.month) {
          batch.set(doc(db, 'expenses', childId), {
            userId: user.uid,
            date: buildRecurringDateForMonth(src.date, cursor),
            month: cursor,
            category: src.category,
            note: src.note,
            amount: src.amount,
            isRecurring: true,
            recurringActive: false,
            recurringSourceId: src.id,
            lastPopulatedMonth: cursor,
            createdAt: serverTimestamp(),
          });
          existingIds.add(childId);
          opCount++;
        }
        latestPopulated = cursor;
        cursor = shiftMonth(cursor, 1);
      }

      if (latestPopulated > startFrom) {
        batch.update(doc(db, 'expenses', src.id), {
          userId: user.uid,
          date: src.date,
          month: src.month,
          category: src.category,
          note: src.note,
          amount: src.amount,
          isRecurring: true,
          recurringActive: true,
          recurringSourceId: '',
          lastPopulatedMonth: latestPopulated,
        });
        opCount++;
      }
    }

    if (opCount === 0) return;

    populatingRef.current = true;
    batch
      .commit()
      .catch((error) => {
        try {
          handleFirestoreError(error, OperationType.WRITE, 'expenses');
        } catch (wrappedError) {
          setBoundaryError(
            wrappedError instanceof Error
              ? wrappedError
              : new Error(String(wrappedError))
          );
        }
      })
      .finally(() => {
        populatingRef.current = false;
      });
  }, [authReady, expenses, expensesLoaded, selectedMonth, user]);

  // Listen to user's monthly budgets
  useEffect(() => {
    if (!authReady || !user) return;

    const budgetsPath = 'budgets';
    const q = query(
      collection(db, budgetsPath),
      where('userId', '==', user.uid)
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const loaded: MonthlyBudget[] = snapshot.docs.map((docSnap) => {
          const data = docSnap.data();
          return {
            id: docSnap.id,
            userId: String(data.userId ?? ''),
            month: String(data.month ?? ''),
            maxAmount: Number(data.maxAmount ?? 0),
            enforceCap: Boolean(data.enforceCap ?? true),
          };
        });
        setBudgets(loaded);
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.LIST, budgetsPath);
        } catch (wrappedError) {
          setBoundaryError(
            wrappedError instanceof Error
              ? wrappedError
              : new Error(String(wrappedError))
          );
        }
      }
    );

    return () => unsubscribe();
  }, [authReady, user]);

  // Listen to user's savings goals and deposits
  useEffect(() => {
    if (!authReady || !user) return;

    const savingsPath = 'savings';
    const q = query(
      collection(db, savingsPath),
      where('userId', '==', user.uid)
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const loaded: SavingRecord[] = snapshot.docs.map((docSnap) => {
          const data = docSnap.data();
          const createdAtRaw = data.createdAt;
          const createdAtMs =
            createdAtRaw && typeof createdAtRaw.toMillis === 'function'
              ? createdAtRaw.toMillis()
              : 0;
          const entryType: SavingEntryType =
            data.entryType === 'goal' ? 'goal' : 'deposit';
          return {
            id: docSnap.id,
            userId: String(data.userId ?? ''),
            entryType,
            month: String(data.month ?? ''),
            date: String(data.date ?? ''),
            amount: Number(data.amount ?? 0),
            note: String(data.note ?? ''),
            createdAtMs,
          };
        });
        setSavings(loaded);
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.LIST, savingsPath);
        } catch (wrappedError) {
          setBoundaryError(
            wrappedError instanceof Error
              ? wrappedError
              : new Error(String(wrappedError))
          );
        }
      }
    );

    return () => unsubscribe();
  }, [authReady, user]);

  const activeBudget = useMemo(() => {
    return budgets.find((b) => b.month === selectedMonth) ?? null;
  }, [budgets, selectedMonth]);

  const activeSavingsGoal = useMemo(() => {
    return (
      savings.find(
        (s) => s.entryType === 'goal' && s.month === selectedMonth
      ) ?? null
    );
  }, [savings, selectedMonth]);

  // Sync editor fields when switching months
  useEffect(() => {
    setEditingBudget(false);
    setBudgetError(null);
    if (activeBudget) {
      setBudgetAmountInput(String(activeBudget.maxAmount));
      setBudgetEnforceCapInput(activeBudget.enforceCap);
    } else {
      setBudgetAmountInput('');
      setBudgetEnforceCapInput(true);
    }
  }, [selectedMonth, activeBudget?.id]);

  useEffect(() => {
    setEditingSavingsGoal(false);
    setSavingsGoalError(null);
    if (activeSavingsGoal) {
      setSavingsGoalInput(String(activeSavingsGoal.amount));
    } else {
      setSavingsGoalInput('');
    }
    const today = getTodayDateString();
    setDepositDateInput(
      today.startsWith(selectedMonth) ? today : `${selectedMonth}-01`
    );
    setDepositError(null);
  }, [selectedMonth, activeSavingsGoal?.id]);

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    setAuthLoading(true);
    try {
      await signInWithPopup(auth, googleProvider);
      setActiveView('ledger');
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/popup-closed-by-user') {
        setAuthError('Sign-in popup was closed before completing.');
      } else if (code === 'auth/popup-blocked') {
        setAuthError('Popup was blocked by your browser. Please allow popups and try again.');
      } else {
        setAuthError('Could not sign in with Google. Please try again.');
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    setAuthError(null);
    try {
      await signOut(auth);
      setActiveView('frontpage');
    } catch {
      setAuthError('Failed to sign out. Please try again.');
    }
  };

  const openBudgetEditor = () => {
    setBudgetError(null);
    if (activeBudget) {
      setBudgetAmountInput(String(activeBudget.maxAmount));
      setBudgetEnforceCapInput(activeBudget.enforceCap);
    } else {
      setBudgetAmountInput('10000');
      setBudgetEnforceCapInput(true);
    }
    setEditingBudget(true);
    setTimeout(() => budgetInputRef.current?.focus(), 60);
  };

  const handleSaveBudget = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!user) return;
    setBudgetError(null);

    if (!MONTH_REGEX.test(selectedMonth)) {
      setBudgetError('Invalid month selected.');
      return;
    }

    const parsedMax = Number(budgetAmountInput);
    if (!Number.isFinite(parsedMax) || parsedMax < MIN_AMOUNT) {
      setBudgetError('Enter a maximum budget greater than ₹0.');
      return;
    }

    const roundedMax = Math.round(parsedMax * 100) / 100;
    if (roundedMax > MAX_AMOUNT) {
      setBudgetError(`Maximum budget cannot exceed ${formatINR(MAX_AMOUNT)}.`);
      return;
    }

    if (
      !USER_ID_REGEX.test(user.uid) ||
      user.uid.length === 0 ||
      user.uid.length > USER_ID_MAX_LENGTH
    ) {
      setBudgetError('Invalid account identifier. Please sign out and sign in again.');
      return;
    }

    const budgetId = `${user.uid}_${selectedMonth}`;
    const targetPath = `budgets/${budgetId}`;
    setSavingBudget(true);

    try {
      if (activeBudget) {
        await updateDoc(doc(db, 'budgets', budgetId), {
          maxAmount: roundedMax,
          enforceCap: budgetEnforceCapInput,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(doc(db, 'budgets', budgetId), {
          userId: user.uid,
          month: selectedMonth,
          maxAmount: roundedMax,
          enforceCap: budgetEnforceCapInput,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      setEditingBudget(false);
      setFormError(null);
    } catch (error) {
      try {
        handleFirestoreError(
          error,
          activeBudget ? OperationType.UPDATE : OperationType.CREATE,
          targetPath
        );
      } catch (wrappedError) {
        setBoundaryError(
          wrappedError instanceof Error
            ? wrappedError
            : new Error(String(wrappedError))
        );
      }
    } finally {
      setSavingBudget(false);
    }
  };

  const handleToggleEnforceCap = async () => {
    if (!user || !activeBudget || savingBudget) return;
    const budgetId = activeBudget.id;
    const targetPath = `budgets/${budgetId}`;
    setSavingBudget(true);
    try {
      await updateDoc(doc(db, 'budgets', budgetId), {
        maxAmount: activeBudget.maxAmount,
        enforceCap: !activeBudget.enforceCap,
        updatedAt: serverTimestamp(),
      });
      setFormError(null);
    } catch (error) {
      try {
        handleFirestoreError(error, OperationType.UPDATE, targetPath);
      } catch (wrappedError) {
        setBoundaryError(
          wrappedError instanceof Error
            ? wrappedError
            : new Error(String(wrappedError))
        );
      }
    } finally {
      setSavingBudget(false);
    }
  };

  const handleDeleteBudget = async () => {
    if (!user || !activeBudget || savingBudget) return;
    const budgetId = activeBudget.id;
    const targetPath = `budgets/${budgetId}`;
    setSavingBudget(true);
    try {
      await deleteDoc(doc(db, 'budgets', budgetId));
      setEditingBudget(false);
      setFormError(null);
    } catch (error) {
      try {
        handleFirestoreError(error, OperationType.DELETE, targetPath);
      } catch (wrappedError) {
        setBoundaryError(
          wrappedError instanceof Error
            ? wrappedError
            : new Error(String(wrappedError))
        );
      }
    } finally {
      setSavingBudget(false);
    }
  };

  const createExpenseRecord = async (payload: {
    date: string;
    category: ExpenseCategory;
    amount: number;
    note: string;
    isRecurring: boolean;
  }): Promise<string | null> => {
    if (!user) return 'Please sign in to save expenses.';

    const trimmedDate = payload.date.trim();
    if (!DATE_REGEX.test(trimmedDate)) {
      return 'Please select a valid date.';
    }

    const derivedMonth = trimmedDate.slice(0, 7);
    if (!MONTH_REGEX.test(derivedMonth)) {
      return 'Please select a valid date.';
    }

    if (!EXPENSE_CATEGORIES.includes(payload.category)) {
      return 'Please select one of the four expense categories.';
    }

    if (!Number.isFinite(payload.amount) || payload.amount < MIN_AMOUNT) {
      return 'Enter an amount greater than ₹0.';
    }

    const roundedAmount = Math.round(payload.amount * 100) / 100;
    if (roundedAmount > MAX_AMOUNT) {
      return `Amount cannot exceed ${formatINR(MAX_AMOUNT)}.`;
    }

    if (
      !USER_ID_REGEX.test(user.uid) ||
      user.uid.length === 0 ||
      user.uid.length > USER_ID_MAX_LENGTH
    ) {
      return 'Invalid account identifier. Please sign out and sign in again.';
    }

    // Enforce monthly maximum budget cap if active for target month
    const targetMonthBudget = budgets.find((b) => b.month === derivedMonth) ?? null;
    if (targetMonthBudget && targetMonthBudget.enforceCap) {
      const targetMonthSpent = expenses
        .filter((item) => item.month === derivedMonth)
        .reduce((sum, item) => sum + item.amount, 0);
      const projectedTotal = Math.round((targetMonthSpent + roundedAmount) * 100) / 100;

      if (projectedTotal > targetMonthBudget.maxAmount) {
        const remaining = Math.max(
          0,
          Math.round((targetMonthBudget.maxAmount - targetMonthSpent) * 100) / 100
        );
        return `Blocked by your ${formatMonthLabel(derivedMonth)} maximum budget (${formatINR(
          targetMonthBudget.maxAmount
        )}). You have ${formatINR(remaining)} remaining to spend.`;
      }
    }

    const sanitizedNote = payload.note.trim().slice(0, MAX_NOTE_LENGTH);
    const expensesPath = 'expenses';

    try {
      await addDoc(collection(db, expensesPath), {
        userId: user.uid,
        date: trimmedDate,
        month: derivedMonth,
        category: payload.category,
        note: sanitizedNote,
        amount: roundedAmount,
        isRecurring: payload.isRecurring,
        recurringActive: payload.isRecurring,
        recurringSourceId: '',
        lastPopulatedMonth: derivedMonth,
        createdAt: serverTimestamp(),
      });
      if (derivedMonth !== selectedMonth) {
        setSelectedMonth(derivedMonth);
      }
      if (categoryFilter !== 'All' && categoryFilter !== payload.category) {
        setCategoryFilter('All');
      }
      return null;
    } catch (error) {
      try {
        handleFirestoreError(error, OperationType.CREATE, expensesPath);
      } catch (wrappedError) {
        setBoundaryError(
          wrappedError instanceof Error
            ? wrappedError
            : new Error(String(wrappedError))
        );
      }
      return 'Could not save expense. Please try again.';
    }
  };

  const handleAddExpense = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!user) return;
    setFormError(null);

    const parsedAmount = Number(amountInput);
    if (!Number.isFinite(parsedAmount) || parsedAmount < MIN_AMOUNT) {
      setFormError('Enter an amount greater than ₹0.');
      return;
    }

    setSubmitting(true);
    const errorMsg = await createExpenseRecord({
      date: dateInput,
      category: categoryInput,
      amount: parsedAmount,
      note: noteInput,
      isRecurring: isRecurringInput,
    });
    setSubmitting(false);

    if (errorMsg) {
      setFormError(errorMsg);
      return;
    }

    setAmountInput('');
    setNoteInput('');
    setIsRecurringInput(false);
  };

  const openSavingsGoalEditor = () => {
    setSavingsGoalError(null);
    setSavingsGoalInput(
      activeSavingsGoal ? String(activeSavingsGoal.amount) : '2000'
    );
    setEditingSavingsGoal(true);
    setTimeout(() => savingsGoalInputRef.current?.focus(), 60);
  };

  const handleSaveSavingsGoal = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!user) return;
    setSavingsGoalError(null);

    if (!MONTH_REGEX.test(selectedMonth)) {
      setSavingsGoalError('Invalid month selected.');
      return;
    }

    const parsedGoal = Number(savingsGoalInput);
    if (!Number.isFinite(parsedGoal) || parsedGoal < MIN_AMOUNT) {
      setSavingsGoalError('Enter a savings goal greater than ₹0.');
      return;
    }

    const roundedGoal = Math.round(parsedGoal * 100) / 100;
    if (roundedGoal > MAX_AMOUNT) {
      setSavingsGoalError(`Savings goal cannot exceed ${formatINR(MAX_AMOUNT)}.`);
      return;
    }

    const goalId = `${user.uid}_${selectedMonth}_goal`;
    const targetPath = `savings/${goalId}`;
    setSavingGoalBusy(true);

    try {
      if (activeSavingsGoal) {
        await updateDoc(doc(db, 'savings', goalId), {
          amount: roundedGoal,
          date: `${selectedMonth}-01`,
          note: 'Monthly savings goal',
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(doc(db, 'savings', goalId), {
          userId: user.uid,
          entryType: 'goal',
          month: selectedMonth,
          date: `${selectedMonth}-01`,
          amount: roundedGoal,
          note: 'Monthly savings goal',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      setEditingSavingsGoal(false);
    } catch (error) {
      try {
        handleFirestoreError(
          error,
          activeSavingsGoal ? OperationType.UPDATE : OperationType.CREATE,
          targetPath
        );
      } catch (wrappedError) {
        setBoundaryError(
          wrappedError instanceof Error
            ? wrappedError
            : new Error(String(wrappedError))
        );
      }
    } finally {
      setSavingGoalBusy(false);
    }
  };

  const handleDeleteSavingsGoal = async () => {
    if (!user || !activeSavingsGoal || savingGoalBusy) return;
    const goalId = activeSavingsGoal.id;
    const targetPath = `savings/${goalId}`;
    setSavingGoalBusy(true);
    try {
      await deleteDoc(doc(db, 'savings', goalId));
      setEditingSavingsGoal(false);
    } catch (error) {
      try {
        handleFirestoreError(error, OperationType.DELETE, targetPath);
      } catch (wrappedError) {
        setBoundaryError(
          wrappedError instanceof Error
            ? wrappedError
            : new Error(String(wrappedError))
        );
      }
    } finally {
      setSavingGoalBusy(false);
    }
  };

  const handleAddSavingDeposit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!user) return;
    setDepositError(null);

    const trimmedDate = depositDateInput.trim();
    if (!DATE_REGEX.test(trimmedDate)) {
      setDepositError('Please select a valid date.');
      return;
    }
    const derivedMonth = trimmedDate.slice(0, 7);
    if (!MONTH_REGEX.test(derivedMonth)) {
      setDepositError('Please select a valid date.');
      return;
    }

    const parsedAmount = Number(depositAmountInput);
    if (!Number.isFinite(parsedAmount) || parsedAmount < MIN_AMOUNT) {
      setDepositError('Enter a savings amount greater than ₹0.');
      return;
    }
    const roundedAmount = Math.round(parsedAmount * 100) / 100;
    if (roundedAmount > MAX_AMOUNT) {
      setDepositError(`Amount cannot exceed ${formatINR(MAX_AMOUNT)}.`);
      return;
    }

    const sanitizedNote = depositNoteInput.trim().slice(0, MAX_NOTE_LENGTH);

    setSavingDeposit(true);
    const savingsPath = 'savings';
    try {
      await addDoc(collection(db, savingsPath), {
        userId: user.uid,
        entryType: 'deposit',
        month: derivedMonth,
        date: trimmedDate,
        amount: roundedAmount,
        note: sanitizedNote,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setDepositAmountInput('');
      setDepositNoteInput('');
      if (derivedMonth !== selectedMonth) {
        setSelectedMonth(derivedMonth);
      }
    } catch (error) {
      try {
        handleFirestoreError(error, OperationType.CREATE, savingsPath);
      } catch (wrappedError) {
        setBoundaryError(
          wrappedError instanceof Error
            ? wrappedError
            : new Error(String(wrappedError))
        );
      }
    } finally {
      setSavingDeposit(false);
    }
  };

  const handleDeleteSavingDeposit = async (savingId: string) => {
    if (!user || deletingSavingId) return;
    setDeletingSavingId(savingId);
    const targetPath = `savings/${savingId}`;
    try {
      await deleteDoc(doc(db, 'savings', savingId));
    } catch (error) {
      try {
        handleFirestoreError(error, OperationType.DELETE, targetPath);
      } catch (wrappedError) {
        setBoundaryError(
          wrappedError instanceof Error
            ? wrappedError
            : new Error(String(wrappedError))
        );
      }
    } finally {
      setDeletingSavingId(null);
    }
  };

  const handleToggleRecurring = async (item: Expense) => {
    if (!user || togglingRecurringId) return;

    // If clicked on an auto-populated child instance, stop the parent series
    if (item.recurringSourceId !== '') {
      const sourceItem = expenses.find((e) => e.id === item.recurringSourceId);
      if (!sourceItem || !sourceItem.recurringActive) return;

      setTogglingRecurringId(item.id);
      const targetPath = `expenses/${sourceItem.id}`;
      try {
        await updateDoc(doc(db, 'expenses', sourceItem.id), {
          userId: user.uid,
          date: sourceItem.date,
          month: sourceItem.month,
          category: sourceItem.category,
          note: sourceItem.note,
          amount: sourceItem.amount,
          isRecurring: true,
          recurringActive: false,
          recurringSourceId: '',
          lastPopulatedMonth: sourceItem.lastPopulatedMonth || sourceItem.month,
        });
      } catch (error) {
        try {
          handleFirestoreError(error, OperationType.UPDATE, targetPath);
        } catch (wrappedError) {
          setBoundaryError(
            wrappedError instanceof Error
              ? wrappedError
              : new Error(String(wrappedError))
          );
        }
      } finally {
        setTogglingRecurringId(null);
      }
      return;
    }

    const nextActive = !item.recurringActive;
    const nextIsRecurring = nextActive;
    setTogglingRecurringId(item.id);
    const targetPath = `expenses/${item.id}`;
    try {
      await updateDoc(doc(db, 'expenses', item.id), {
        userId: user.uid,
        date: item.date,
        month: item.month,
        category: item.category,
        note: item.note,
        amount: item.amount,
        isRecurring: nextIsRecurring,
        recurringActive: nextActive,
        recurringSourceId: '',
        lastPopulatedMonth: item.lastPopulatedMonth || item.month,
      });
    } catch (error) {
      try {
        handleFirestoreError(error, OperationType.UPDATE, targetPath);
      } catch (wrappedError) {
        setBoundaryError(
          wrappedError instanceof Error
            ? wrappedError
            : new Error(String(wrappedError))
        );
      }
    } finally {
      setTogglingRecurringId(null);
    }
  };

  const handleDeleteExpense = async (expenseId: string) => {
    if (!user || deletingId) return;
    setDeletingId(expenseId);
    const targetPath = `expenses/${expenseId}`;
    try {
      await deleteDoc(doc(db, 'expenses', expenseId));
    } catch (error) {
      try {
        handleFirestoreError(error, OperationType.DELETE, targetPath);
      } catch (wrappedError) {
        setBoundaryError(
          wrappedError instanceof Error
            ? wrappedError
            : new Error(String(wrappedError))
        );
      }
    } finally {
      setDeletingId(null);
    }
  };

  const handleExportMonthCsv = () => {
    if (monthExpenses.length === 0) return;
    downloadMonthExpensesCsv(monthExpenses, selectedMonth);
    setCsvExported(true);
    window.setTimeout(() => setCsvExported(false), 2000);
  };

  const monthExpenses = useMemo(() => {
    return expenses
      .filter((item) => item.month === selectedMonth)
      .sort((a, b) => {
        if (a.date !== b.date) return b.date.localeCompare(a.date);
        return b.createdAtMs - a.createdAtMs;
      });
  }, [expenses, selectedMonth]);

  const monthlyTotal = useMemo(() => {
    return monthExpenses.reduce((sum, item) => sum + item.amount, 0);
  }, [monthExpenses]);

  const monthSavingDeposits = useMemo(() => {
    return savings
      .filter((s) => s.entryType === 'deposit' && s.month === selectedMonth)
      .sort((a, b) => {
        if (a.date !== b.date) return b.date.localeCompare(a.date);
        return b.createdAtMs - a.createdAtMs;
      });
  }, [savings, selectedMonth]);

  const monthlySavedTotal = useMemo(() => {
    return monthSavingDeposits.reduce((sum, item) => sum + item.amount, 0);
  }, [monthSavingDeposits]);

  const allTimeSavedTotal = useMemo(() => {
    return savings
      .filter((s) => s.entryType === 'deposit')
      .reduce((sum, item) => sum + item.amount, 0);
  }, [savings]);

  const categorySummaries: CategorySummaryItem[] = useMemo(() => {
    return EXPENSE_CATEGORIES.map((category) => {
      const matching = monthExpenses.filter((item) => item.category === category);
      const total = matching.reduce((sum, item) => sum + item.amount, 0);
      const percentage = monthlyTotal > 0 ? (total / monthlyTotal) * 100 : 0;
      return {
        category,
        total,
        count: matching.length,
        percentage,
      };
    });
  }, [monthExpenses, monthlyTotal]);

  const filteredMonthExpenses = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return monthExpenses.filter((item) => {
      if (categoryFilter !== 'All' && item.category !== categoryFilter) {
        return false;
      }
      if (!q) return true;
      const haystack = [
        item.note,
        item.category,
        item.date,
        formatDateHeading(item.date),
        String(item.amount),
        formatINR(item.amount),
        item.isRecurring ? 'recurring' : '',
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [monthExpenses, categoryFilter, searchQuery]);

  const filteredSubtotal = useMemo(() => {
    return filteredMonthExpenses.reduce((sum, item) => sum + item.amount, 0);
  }, [filteredMonthExpenses]);

  const groupedByDate: DateGroup[] = useMemo(() => {
    const map = new Map<string, Expense[]>();
    for (const item of filteredMonthExpenses) {
      const existingList = map.get(item.date);
      if (existingList) {
        existingList.push(item);
      } else {
        map.set(item.date, [item]);
      }
    }
    return Array.from(map.entries())
      .sort(([dateA], [dateB]) => dateB.localeCompare(dateA))
      .map(([date, items]) => ({
        date,
        items,
        total: items.reduce((sum, item) => sum + item.amount, 0),
      }));
  }, [filteredMonthExpenses]);

  const topCategory = useMemo(() => {
    const sorted = [...categorySummaries].sort((a, b) => b.total - a.total);
    return sorted[0]?.total > 0 ? sorted[0] : null;
  }, [categorySummaries]);

  const budgetStats = useMemo(() => {
    if (!activeBudget) return null;
    const maxAmount = activeBudget.maxAmount;
    const remaining = Math.round((maxAmount - monthlyTotal) * 100) / 100;
    const rawPercent = maxAmount > 0 ? (monthlyTotal / maxAmount) * 100 : 0;
    const clampedPercent = Math.min(100, Math.max(0, rawPercent));
    const isOver = monthlyTotal > maxAmount;
    const isAtLimit = monthlyTotal === maxAmount;
    const isCritical = !isOver && !isAtLimit && rawPercent >= 90;
    const isCaution = !isOver && !isAtLimit && rawPercent >= 75 && rawPercent < 90;

    let alertTier: BudgetAlertTier = 'safe';
    if (isOver || isAtLimit) alertTier = 'exceeded';
    else if (isCritical) alertTier = 'critical';
    else if (isCaution) alertTier = 'caution';

    return {
      maxAmount,
      remaining,
      rawPercent,
      clampedPercent,
      isOver,
      isAtLimit,
      isCritical,
      isCaution,
      alertTier,
    };
  }, [activeBudget, monthlyTotal]);

  const alertTier: BudgetAlertTier = budgetStats ? budgetStats.alertTier : 'none';

  const themeTokens = useMemo(() => {
    switch (alertTier) {
      case 'exceeded':
        return {
          ambientGlow:
            'bg-[radial-gradient(ellipse_80%_55%_at_50%_-10%,rgba(244,63,94,0.24),transparent)]',
          headerBorder: 'border-rose-500/40',
          heroSurface:
            'bg-[#160B0E] border-rose-500/45 shadow-[inset_0_1px_0_0_rgba(244,63,94,0.16)]',
          cardBorder: 'border-rose-500/30',
          eyebrowText: 'text-rose-400',
          totalText: 'text-rose-200',
          monthlyAccentText: 'text-rose-400',
          progressFill: 'bg-rose-500',
          bannerClass:
            'bg-rose-500/[0.1] border-rose-500/35 text-rose-200',
          bannerIconClass: 'text-rose-400',
        };
      case 'critical':
        return {
          ambientGlow:
            'bg-[radial-gradient(ellipse_80%_55%_at_50%_-10%,rgba(249,115,22,0.20),transparent)]',
          headerBorder: 'border-orange-500/35',
          heroSurface:
            'bg-[#150F0B] border-orange-500/40 shadow-[inset_0_1px_0_0_rgba(249,115,22,0.14)]',
          cardBorder: 'border-orange-500/25',
          eyebrowText: 'text-orange-400',
          totalText: 'text-orange-200',
          monthlyAccentText: 'text-orange-400',
          progressFill: 'bg-orange-500',
          bannerClass:
            'bg-orange-500/[0.1] border-orange-500/35 text-orange-200',
          bannerIconClass: 'text-orange-400',
        };
      case 'caution':
        return {
          ambientGlow:
            'bg-[radial-gradient(ellipse_80%_55%_at_50%_-10%,rgba(245,158,11,0.16),transparent)]',
          headerBorder: 'border-amber-500/30',
          heroSurface:
            'bg-[#13100B] border-amber-500/35 shadow-[inset_0_1px_0_0_rgba(251,191,36,0.12)]',
          cardBorder: 'border-amber-500/20',
          eyebrowText: 'text-amber-400',
          totalText: 'text-amber-100',
          monthlyAccentText: 'text-amber-400',
          progressFill: 'bg-amber-400',
          bannerClass:
            'bg-amber-500/[0.08] border-amber-500/30 text-amber-200',
          bannerIconClass: 'text-amber-400',
        };
      case 'safe':
        return {
          ambientGlow:
            'bg-[radial-gradient(ellipse_80%_50%_at_50%_-10%,rgba(16,185,129,0.10),transparent)]',
          headerBorder: 'border-white/[0.08]',
          heroSurface:
            'bg-[#101014] border-emerald-500/20 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.05)]',
          cardBorder: 'border-white/[0.08]',
          eyebrowText: 'text-amber-400/90',
          totalText: 'text-white',
          monthlyAccentText: 'text-amber-400',
          progressFill: 'bg-emerald-400',
          bannerClass: '',
          bannerIconClass: 'text-emerald-400',
        };
      default:
        return {
          ambientGlow:
            'bg-[radial-gradient(ellipse_75%_50%_at_50%_-10%,rgba(251,191,36,0.09),transparent)]',
          headerBorder: 'border-white/[0.08]',
          heroSurface:
            'bg-[#101014] border-white/[0.08] shadow-[inset_0_1px_0_0_rgba(255,255,255,0.05)]',
          cardBorder: 'border-white/[0.08]',
          eyebrowText: 'text-amber-400/90',
          totalText: 'text-white',
          monthlyAccentText: 'text-amber-400',
          progressFill: 'bg-emerald-400',
          bannerClass: '',
          bannerIconClass: 'text-emerald-400',
        };
    }
  }, [alertTier]);

  // Budget info for the currently typed date in Add Expense form
  const formMonth = DATE_REGEX.test(dateInput.trim())
    ? dateInput.trim().slice(0, 7)
    : selectedMonth;
  const formMonthBudget = useMemo(
    () => budgets.find((b) => b.month === formMonth) ?? null,
    [budgets, formMonth]
  );
  const formMonthSpent = useMemo(
    () =>
      expenses
        .filter((item) => item.month === formMonth)
        .reduce((sum, item) => sum + item.amount, 0),
    [expenses, formMonth]
  );
  const formMonthRemaining = formMonthBudget
    ? Math.round((formMonthBudget.maxAmount - formMonthSpent) * 100) / 100
    : null;

  const liveExpenseProjection = useMemo(() => {
    const typed = Number(amountInput);
    if (!formMonthBudget || !Number.isFinite(typed) || typed <= 0) return null;
    const projectedSpent = Math.round((formMonthSpent + typed) * 100) / 100;
    const projectedPercent = (projectedSpent / formMonthBudget.maxAmount) * 100;
    const projectedRemaining =
      Math.round((formMonthBudget.maxAmount - projectedSpent) * 100) / 100;
    if (projectedSpent > formMonthBudget.maxAmount) {
      return {
        tier: 'exceeded' as const,
        message: formMonthBudget.enforceCap
          ? `Exceeds remaining ${formatINR(Math.max(0, formMonthRemaining ?? 0))} — blocked by hard cap.`
          : `Will put you ${formatINR(Math.abs(projectedRemaining))} over your ${formatMonthLabel(
              formMonth
            )} budget.`,
      };
    }
    if (projectedPercent >= 75) {
      return {
        tier: projectedPercent >= 90 ? ('critical' as const) : ('caution' as const),
        message: `After this entry, you will reach ${projectedPercent.toFixed(
          0
        )}% of your budget (${formatINR(projectedRemaining)} left).`,
      };
    }
    return null;
  }, [amountInput, formMonth, formMonthBudget, formMonthRemaining, formMonthSpent]);

  const currentMonth = getCurrentMonthString();
  const monthLabel = formatMonthLabel(selectedMonth);

  const monthHistoryOptions = useMemo(() => {
    const totalsByMonth = new Map<string, { total: number; count: number }>();
    for (const item of expenses) {
      if (!MONTH_REGEX.test(item.month)) continue;
      const existing = totalsByMonth.get(item.month);
      if (existing) {
        existing.total += item.amount;
        existing.count += 1;
      } else {
        totalsByMonth.set(item.month, { total: item.amount, count: 1 });
      }
    }

    const monthSet = new Set<string>([currentMonth, selectedMonth]);
    if (expenses.some((item) => item.recurringActive && item.recurringSourceId === '')) {
      monthSet.add(shiftMonth(currentMonth, 1));
    }
    for (let i = 1; i <= 11; i++) {
      monthSet.add(shiftMonth(currentMonth, -i));
    }
    for (const item of expenses) {
      if (MONTH_REGEX.test(item.month)) monthSet.add(item.month);
    }
    for (const b of budgets) {
      if (MONTH_REGEX.test(b.month)) monthSet.add(b.month);
    }

    const budgetMonths = new Set(budgets.map((b) => b.month));

    return Array.from(monthSet)
      .sort((a, b) => b.localeCompare(a))
      .map((month) => {
        const stats = totalsByMonth.get(month) ?? { total: 0, count: 0 };
        return {
          month,
          label: formatMonthLabel(month),
          shortLabel: formatShortMonthLabel(month),
          total: stats.total,
          count: stats.count,
          hasBudget: budgetMonths.has(month),
        };
      });
  }, [budgets, currentMonth, expenses, selectedMonth]);

  const quickMonthTabs = useMemo(() => {
    const recentFour = [
      currentMonth,
      shiftMonth(currentMonth, -1),
      shiftMonth(currentMonth, -2),
      shiftMonth(currentMonth, -3),
    ];
    const tabSet = new Set<string>(recentFour);
    if (!tabSet.has(selectedMonth)) {
      const trimmed = [currentMonth, shiftMonth(currentMonth, -1), shiftMonth(currentMonth, -2), selectedMonth];
      return trimmed
        .sort((a, b) => b.localeCompare(a))
        .map((m) => monthHistoryOptions.find((opt) => opt.month === m)!)
        .filter(Boolean);
    }
    return Array.from(tabSet)
      .sort((a, b) => b.localeCompare(a))
      .map((m) => monthHistoryOptions.find((opt) => opt.month === m)!)
      .filter(Boolean);
  }, [currentMonth, monthHistoryOptions, selectedMonth]);

  const focusAddForm = () => {
    document.getElementById('add-expense')?.scrollIntoView({ behavior: 'smooth' });
    setTimeout(() => {
      amountInputRef.current?.focus();
    }, 150);
  };

  return (
    <div className="min-h-screen bg-[#070709] text-zinc-100 flex flex-col relative overflow-x-hidden">
      {/* Dynamic obsidian top ambient sheen reacting to budget status */}
      <div
        aria-hidden="true"
        className={`pointer-events-none fixed inset-x-0 top-0 h-[440px] transition-all duration-500 ${
          user ? themeTokens.ambientGlow : 'bg-[radial-gradient(ellipse_75%_50%_at_50%_-10%,rgba(251,191,36,0.09),transparent)]'
        }`}
      />

      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header
        className={`sticky top-0 z-20 bg-[#070709]/85 backdrop-blur-md border-b transition-colors duration-300 ${
          user && activeView === 'ledger' ? themeTokens.headerBorder : 'border-white/[0.08]'
        }`}
      >
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single text element wordmark */}
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setActiveView('frontpage');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0"
          >
            Bennett Ledger
          </a>

          {/* Zone 2: Concise single-line nav links */}
          {user && activeView === 'ledger' ? (
            <nav
              aria-label="Page sections"
              className="hidden md:flex items-center gap-6 text-sm font-medium text-zinc-400"
            >
              <button
                type="button"
                onClick={() => {
                  setActiveView('frontpage');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Front Page
              </button>
              <a
                href="#overview"
                className="hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                Overview
              </a>
              <a
                href="#add-expense"
                className="hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                Add Expense
              </a>
              <a
                href="#savings"
                className="hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                Savings
              </a>
              <a
                href="#daily-log"
                className="hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                Daily Log
              </a>
            </nav>
          ) : (
            <nav
              aria-label="Front page sections"
              className="hidden md:flex items-center gap-6 text-sm font-medium text-zinc-400"
            >
              <a
                href="#campus"
                className="hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                Campus
              </a>
              <a
                href="#hostel-life"
                className="hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                Hostel Life
              </a>
              <a
                href="#capabilities"
                className="hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                Capabilities
              </a>
              <a
                href="#categories"
                className="hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                Categories
              </a>
            </nav>
          )}

          {/* Zone 3: Single primary action */}
          <div className="flex items-center gap-3 shrink-0">
            {!authReady ? (
              <span className="text-sm text-zinc-500 whitespace-nowrap">
                Checking session...
              </span>
            ) : user && activeView === 'frontpage' ? (
              <button
                type="button"
                onClick={() => {
                  setActiveView('ledger');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="px-4 py-2 text-xs font-semibold text-zinc-950 bg-amber-400 rounded-lg hover:bg-amber-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Open Ledger
              </button>
            ) : user ? (
              <div className="flex items-center gap-3">
                <span className="hidden sm:inline text-sm text-zinc-400 truncate max-w-[160px]">
                  {user.displayName || user.email}
                </span>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-zinc-200 bg-white/[0.06] border border-white/[0.08] rounded-lg hover:bg-white/[0.1] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Sign out</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={authLoading}
                className="px-4 py-2 text-xs font-semibold text-zinc-950 bg-amber-400 rounded-lg hover:bg-amber-300 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {authLoading ? 'Signing in...' : 'Sign in with Google'}
              </button>
            )}
          </div>
        </div>
      </header>

      <main
        id="top"
        className="relative z-10 flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 py-8 sm:py-10"
      >
        {!authReady ? (
          <div className="space-y-6">
            <div className="h-96 bg-[#101014] border border-white/[0.08] rounded-2xl animate-pulse" />
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-7 h-72 bg-[#101014] border border-white/[0.08] rounded-2xl animate-pulse" />
              <div className="lg:col-span-5 h-72 bg-[#101014] border border-white/[0.08] rounded-2xl animate-pulse" />
            </div>
          </div>
        ) : !user || activeView === 'frontpage' ? (
          <CampusFrontPage
            isSignedIn={Boolean(user)}
            userName={user?.displayName || user?.email}
            authLoading={authLoading}
            authError={authError}
            onGoogleSignIn={handleGoogleSignIn}
            onOpenLedger={() => {
              setActiveView('ledger');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onSignOut={handleSignOut}
          />
        ) : (
          <div className="space-y-8">
            {/* Section 1: Prominent Monthly Total & Monthly Maximum Budget */}
            <section
              id="overview"
              className={`border rounded-2xl p-6 sm:p-8 transition-colors duration-300 ${themeTokens.heroSurface}`}
            >
              <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-6">
                <div>
                  <p className={`text-sm font-medium tracking-wide transition-colors duration-300 ${themeTokens.eyebrowText}`}>
                    Bennett University Hostel · {monthLabel}
                  </p>
                  <h1 className={`mt-2 text-4xl sm:text-5xl font-bold tracking-tight font-mono tabular-nums transition-colors duration-300 ${themeTokens.totalText}`}>
                    {formatINR(monthlyTotal)}
                  </h1>
                  <div className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-zinc-400">
                    <span className="font-mono tabular-nums">
                      {monthExpenses.length}{' '}
                      {monthExpenses.length === 1 ? 'expense' : 'expenses'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {new Set(monthExpenses.map((e) => e.date)).size}{' '}
                      {new Set(monthExpenses.map((e) => e.date)).size === 1
                        ? 'active day'
                        : 'active days'}
                    </span>
                    {topCategory && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>
                          Top category: <span className="text-zinc-200">{topCategory.category}</span> (
                          <span className="font-mono tabular-nums text-zinc-200">
                            {formatINR(topCategory.total)}
                          </span>
                          )
                        </span>
                      </>
                    )}
                  </div>
                </div>

                {/* Month History Dropdown & Stepper */}
                <div className="flex flex-wrap items-center gap-2 self-start">
                  <button
                    type="button"
                    onClick={() => setSelectedMonth((m) => shiftMonth(m, -1))}
                    aria-label="Previous month"
                    className="h-10 w-10 inline-flex items-center justify-center bg-[#09090C] border border-white/[0.1] rounded-lg text-zinc-300 hover:text-white hover:border-white/20 transition-colors cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                  </button>

                  <label className="sr-only" htmlFor="month-history-select">
                    Select month history
                  </label>
                  <select
                    id="month-history-select"
                    value={selectedMonth}
                    onChange={(e) => {
                      if (MONTH_REGEX.test(e.target.value)) {
                        setSelectedMonth(e.target.value);
                      }
                    }}
                    className="h-10 px-3 text-sm font-medium text-zinc-100 bg-[#09090C] border border-white/[0.1] rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-400/25 focus:border-amber-400/70 cursor-pointer"
                  >
                    {monthHistoryOptions.map((opt) => (
                      <option
                        key={opt.month}
                        value={opt.month}
                        className="bg-[#101014] text-zinc-100"
                      >
                        {opt.label} · {formatINR(opt.total)}
                        {opt.count > 0 ? ` (${opt.count})` : ''}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    onClick={() => setSelectedMonth((m) => shiftMonth(m, 1))}
                    aria-label="Next month"
                    className="h-10 w-10 inline-flex items-center justify-center bg-[#09090C] border border-white/[0.1] rounded-lg text-zinc-300 hover:text-white hover:border-white/20 transition-colors cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" aria-hidden="true" />
                  </button>

                  {selectedMonth !== currentMonth && (
                    <button
                      type="button"
                      onClick={() => setSelectedMonth(currentMonth)}
                      className="h-10 px-3 text-xs font-semibold text-zinc-950 bg-amber-400 rounded-lg hover:bg-amber-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      This month
                    </button>
                  )}
                </div>
              </div>

              {/* International Student Currency Converter (USD / EUR) */}
              <div className="mt-5 px-4 py-3.5 bg-[#09090C]/90 border border-white/[0.08] rounded-xl flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex items-center gap-2 text-xs font-medium text-zinc-300">
                    <Globe className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
                    <span>International View</span>
                  </div>

                  <div
                    role="tablist"
                    aria-label="Select conversion currency"
                    className="inline-flex items-center gap-1 p-0.5 bg-[#101014] border border-white/[0.08] rounded-lg"
                  >
                    {(['USD', 'EUR'] as const).map((currency) => {
                      const isActive = selectedFxCurrency === currency;
                      return (
                        <button
                          key={currency}
                          type="button"
                          role="tab"
                          aria-selected={isActive}
                          onClick={() => setSelectedFxCurrency(currency)}
                          className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                            isActive
                              ? 'bg-amber-400 text-zinc-950'
                              : 'text-zinc-400 hover:text-zinc-100'
                          }`}
                        >
                          {currency === 'USD' ? 'USD ($)' : 'EUR (€)'}
                        </button>
                      );
                    })}
                  </div>

                  {exchangeRates && (
                    <span className="text-[11px] font-mono tabular-nums text-zinc-400">
                      1 {selectedFxCurrency} ≈{' '}
                      {formatINR(1 / exchangeRates.rates[selectedFxCurrency])} ·{' '}
                      {exchangeRates.rateDate}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between md:justify-end gap-3">
                  {ratesError ? (
                    <span role="alert" className="text-xs text-rose-400">
                      {ratesError}
                    </span>
                  ) : ratesLoading && !exchangeRates ? (
                    <span className="text-xs text-zinc-400">
                      Fetching current {selectedFxCurrency} rate...
                    </span>
                  ) : exchangeRates ? (
                    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                      <span className="text-base font-bold font-mono tabular-nums text-white">
                        {formatInternationalCurrency(
                          monthlyTotal,
                          selectedFxCurrency,
                          exchangeRates.rates[selectedFxCurrency]
                        )}{' '}
                        <span className="text-xs font-medium text-zinc-400">
                          {selectedFxCurrency}
                        </span>
                      </span>
                      {budgetStats && (
                        <span className="text-xs font-mono tabular-nums text-zinc-400">
                          (Cap:{' '}
                          {formatInternationalCurrency(
                            budgetStats.maxAmount,
                            selectedFxCurrency,
                            exchangeRates.rates[selectedFxCurrency]
                          )}
                          )
                        </span>
                      )}
                    </div>
                  ) : null}

                  <button
                    type="button"
                    onClick={() => void loadExchangeRates(true)}
                    disabled={ratesLoading}
                    aria-label="Refresh exchange rate"
                    title="Refresh current exchange rate"
                    className="p-1.5 text-zinc-400 hover:text-white bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] rounded-lg disabled:opacity-40 transition-colors cursor-pointer"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${ratesLoading ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                  </button>
                </div>
              </div>

              {/* Quick Month History Tabs */}
              <div className="mt-6 pt-5 border-t border-white/[0.06] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <span className="text-xs font-medium text-zinc-400 whitespace-nowrap">
                  Monthly History
                </span>
                <div
                  role="tablist"
                  aria-label="Switch between recent months"
                  className="flex items-center gap-1 p-1 bg-[#09090C] border border-white/[0.08] rounded-lg overflow-x-auto"
                >
                  {quickMonthTabs.map((tab) => {
                    const isActive = tab.month === selectedMonth;
                    return (
                      <button
                        key={tab.month}
                        type="button"
                        role="tab"
                        aria-selected={isActive}
                        onClick={() => setSelectedMonth(tab.month)}
                        className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-2 ${
                          isActive
                            ? 'bg-white/[0.12] text-white'
                            : 'text-zinc-400 hover:text-zinc-100'
                        }`}
                      >
                        <span>{tab.shortLabel}</span>
                        <span
                          className={`font-mono tabular-nums ${
                            isActive ? 'text-amber-300' : 'text-zinc-500'
                          }`}
                        >
                          {formatINR(tab.total)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Monthly Budget & Maximum Spending Limit */}
              <div className="mt-6 pt-6 border-t border-white/[0.08]">
                {!activeBudget && !editingBudget ? (
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                    <div>
                      <h2 className="text-sm font-semibold text-zinc-100">
                        Monthly Maximum Budget
                      </h2>
                      <p className="text-xs text-zinc-400 mt-0.5">
                        Set a maximum ₹ limit for {monthLabel} to track remaining balance and block overspending.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={openBudgetEditor}
                      className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-zinc-950 bg-amber-400 rounded-lg hover:bg-amber-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Set monthly budget</span>
                    </button>
                  </div>
                ) : editingBudget ? (
                  <form onSubmit={handleSaveBudget} className="space-y-4" noValidate>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h2 className="text-sm font-semibold text-zinc-100">
                          {activeBudget ? 'Update' : 'Set'} Monthly Maximum Budget ({monthLabel})
                        </h2>
                        <p className="text-xs text-zinc-400 mt-0.5">
                          Choose the maximum amount you can spend this month in ₹ (up to {formatINR(MAX_AMOUNT)}).
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {BUDGET_PRESETS.map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => setBudgetAmountInput(String(preset))}
                            className={`px-2.5 py-1 text-xs font-mono tabular-nums rounded-md border transition-colors cursor-pointer ${
                              Number(budgetAmountInput) === preset
                                ? 'bg-amber-400/15 border-amber-400/50 text-amber-300'
                                : 'bg-[#09090C] border-white/[0.08] text-zinc-400 hover:text-zinc-200 hover:border-white/20'
                            }`}
                          >
                            {formatINR(preset)}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-zinc-500">
                        <label htmlFor="budget-max-slider">Quick scale: ₹500</label>
                        <span>{formatINR(MAX_AMOUNT)} max</span>
                      </div>
                      <input
                        id="budget-max-slider"
                        type="range"
                        min={500}
                        max={MAX_AMOUNT}
                        step={500}
                        value={Math.min(
                          MAX_AMOUNT,
                          Math.max(500, Number(budgetAmountInput) || 500)
                        )}
                        onChange={(e) => {
                          setBudgetAmountInput(e.target.value);
                          if (budgetError) setBudgetError(null);
                        }}
                        className="w-full accent-amber-400 cursor-pointer"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-end">
                      <div className="sm:col-span-4">
                        <label
                          htmlFor="budget-max-amount"
                          className="block text-xs font-medium text-zinc-300 mb-1.5"
                        >
                          Maximum Budget (₹, max 50k)
                        </label>
                        <div className="relative">
                          <span
                            aria-hidden="true"
                            className="absolute left-3 top-1/2 -translate-y-1/2 text-sm font-mono text-zinc-400 pointer-events-none"
                          >
                            ₹
                          </span>
                          <input
                            ref={budgetInputRef}
                            id="budget-max-amount"
                            type="number"
                            inputMode="decimal"
                            min={MIN_AMOUNT}
                            max={MAX_AMOUNT}
                            step="1"
                            placeholder="10000"
                            value={budgetAmountInput}
                            onChange={(e) => {
                              setBudgetAmountInput(e.target.value);
                              if (budgetError) setBudgetError(null);
                            }}
                            required
                            className="w-full h-11 pl-7 pr-3 text-sm font-mono tabular-nums text-white bg-[#09090C] border border-white/[0.12] rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-400/25 focus:border-amber-400/70"
                          />
                        </div>
                      </div>

                      <div className="sm:col-span-5">
                        <label className="flex items-center gap-2.5 h-11 px-3.5 bg-[#09090C] border border-white/[0.1] rounded-lg cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={budgetEnforceCapInput}
                            onChange={(e) => setBudgetEnforceCapInput(e.target.checked)}
                            className="w-4 h-4 accent-amber-400 rounded cursor-pointer"
                          />
                          <span className="text-xs text-zinc-200">
                            Block expenses exceeding maximum budget
                          </span>
                        </label>
                      </div>

                      <div className="sm:col-span-3 flex items-center gap-2">
                        <button
                          type="submit"
                          disabled={savingBudget}
                          className="flex-1 h-11 px-4 inline-flex items-center justify-center gap-1.5 text-xs font-semibold text-zinc-950 bg-amber-400 rounded-lg hover:bg-amber-300 disabled:opacity-60 transition-colors whitespace-nowrap cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{savingBudget ? 'Saving...' : 'Save Budget'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingBudget(false);
                            setBudgetError(null);
                          }}
                          className="h-11 px-3 text-xs font-medium text-zinc-300 bg-white/[0.06] rounded-lg hover:bg-white/[0.1] transition-colors cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      {budgetError ? (
                        <p role="alert" className="text-xs font-medium text-rose-400">
                          {budgetError}
                        </p>
                      ) : (
                        <span className="text-xs text-zinc-500">
                          When blocked, expenses above {monthLabel}&apos;s maximum cannot be logged until you raise the cap (up to {formatINR(MAX_AMOUNT)}).
                        </span>
                      )}

                      {activeBudget && (
                        <button
                          type="button"
                          onClick={handleDeleteBudget}
                          disabled={savingBudget}
                          className="text-xs font-medium text-rose-400 hover:text-rose-300 transition-colors cursor-pointer"
                        >
                          Remove budget
                        </button>
                      )}
                    </div>
                  </form>
                ) : activeBudget && budgetStats ? (
                  <div className="space-y-3.5">
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                        <span className="text-xs font-medium text-zinc-400">
                          Monthly Max Budget:
                        </span>
                        <span className="text-base font-semibold font-mono tabular-nums text-white">
                          {formatINR(budgetStats.maxAmount)}
                        </span>
                        <span aria-hidden="true" className="text-zinc-600">·</span>
                        {budgetStats.isOver ? (
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold font-mono tabular-nums text-rose-400">
                            <AlertOctagon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            <span>Over limit by {formatINR(Math.abs(budgetStats.remaining))}</span>
                          </span>
                        ) : budgetStats.isAtLimit ? (
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold font-mono tabular-nums text-rose-400">
                            <AlertOctagon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            <span>₹0 remaining · Cap reached</span>
                          </span>
                        ) : (
                          <span
                            className={`inline-flex items-center gap-1.5 text-xs font-semibold font-mono tabular-nums ${
                              budgetStats.isCritical
                                ? 'text-orange-400'
                                : budgetStats.isCaution
                                ? 'text-amber-400'
                                : 'text-emerald-400'
                            }`}
                          >
                            {budgetStats.isCritical || budgetStats.isCaution ? (
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            ) : (
                              <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            )}
                            <span>{formatINR(budgetStats.remaining)} remaining</span>
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={handleToggleEnforceCap}
                          disabled={savingBudget}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                            activeBudget.enforceCap
                              ? 'bg-amber-400/10 border-amber-400/30 text-amber-300 hover:bg-amber-400/15'
                              : 'bg-white/[0.04] border-white/[0.08] text-zinc-400 hover:text-zinc-200'
                          }`}
                        >
                          {activeBudget.enforceCap ? (
                            <>
                              <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Hard cap: On</span>
                            </>
                          ) : (
                            <>
                              <Unlock className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Hard cap: Off</span>
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={openBudgetEditor}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-200 bg-white/[0.06] border border-white/[0.08] rounded-lg hover:bg-white/[0.1] transition-colors cursor-pointer"
                        >
                          <Pencil className="w-3 h-3" aria-hidden="true" />
                          <span>Edit budget</span>
                        </button>
                      </div>
                    </div>

                    {/* Budget Progress Track */}
                    <div className="space-y-1.5">
                      <div
                        className="h-2.5 w-full bg-zinc-900 rounded-full overflow-hidden border border-white/[0.05]"
                        role="progressbar"
                        aria-valuenow={Math.round(budgetStats.rawPercent)}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-label="Monthly budget usage"
                      >
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${themeTokens.progressFill}`}
                          style={{ width: `${budgetStats.clampedPercent}%` }}
                        />
                      </div>
                      <div className="flex items-center justify-between text-xs text-zinc-400 font-mono tabular-nums">
                        <span>
                          {budgetStats.rawPercent.toFixed(0)}% of {formatINR(budgetStats.maxAmount)} spent
                        </span>
                        <span>
                          {activeBudget.enforceCap
                            ? 'Spending above cap is blocked'
                            : 'Warning only (soft cap)'}
                        </span>
                      </div>
                    </div>

                    {/* Color-coded Visual Alert Banner when approaching (>=75%) or exceeding (>=100%) budget */}
                    {(alertTier === 'caution' ||
                      alertTier === 'critical' ||
                      alertTier === 'exceeded') && (
                      <div
                        role="status"
                        className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 border rounded-xl text-xs transition-colors duration-300 ${themeTokens.bannerClass}`}
                      >
                        <div className="flex items-center gap-2.5">
                          {alertTier === 'exceeded' ? (
                            <AlertOctagon
                              className={`w-4 h-4 shrink-0 ${themeTokens.bannerIconClass}`}
                              aria-hidden="true"
                            />
                          ) : (
                            <AlertTriangle
                              className={`w-4 h-4 shrink-0 ${themeTokens.bannerIconClass}`}
                              aria-hidden="true"
                            />
                          )}
                          <span>
                            {alertTier === 'exceeded' ? (
                              budgetStats.isOver ? (
                                <>
                                  <strong>Monthly budget exceeded</strong> — You have spent{' '}
                                  <span className="font-mono tabular-nums font-semibold">
                                    {formatINR(Math.abs(budgetStats.remaining))}
                                  </span>{' '}
                                  beyond your{' '}
                                  <span className="font-mono tabular-nums">
                                    {formatINR(budgetStats.maxAmount)}
                                  </span>{' '}
                                  maximum limit ({budgetStats.rawPercent.toFixed(0)}% used).
                                </>
                              ) : (
                                <>
                                  <strong>Monthly budget limit reached</strong> — 100% of your{' '}
                                  <span className="font-mono tabular-nums">
                                    {formatINR(budgetStats.maxAmount)}
                                  </span>{' '}
                                  maximum budget has been spent.
                                </>
                              )
                            ) : alertTier === 'critical' ? (
                              <>
                                <strong>Critical budget warning</strong> —{' '}
                                <span className="font-mono tabular-nums font-semibold">
                                  {budgetStats.rawPercent.toFixed(0)}%
                                </span>{' '}
                                used. Only{' '}
                                <span className="font-mono tabular-nums font-semibold">
                                  {formatINR(budgetStats.remaining)}
                                </span>{' '}
                                remaining before hitting your cap.
                              </>
                            ) : (
                              <>
                                <strong>Approaching monthly budget</strong> — You have used{' '}
                                <span className="font-mono tabular-nums font-semibold">
                                  {budgetStats.rawPercent.toFixed(0)}%
                                </span>{' '}
                                of your{' '}
                                <span className="font-mono tabular-nums">
                                  {formatINR(budgetStats.maxAmount)}
                                </span>{' '}
                                limit ({formatINR(budgetStats.remaining)} left).
                              </>
                            )}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={openBudgetEditor}
                          className="text-xs font-semibold underline underline-offset-4 hover:opacity-80 shrink-0 cursor-pointer"
                        >
                          Adjust budget
                        </button>
                      </div>
                    )}
                  </div>
                ) : null}
              </div>
            </section>

            {/* Section 2: Add Expense Form (Date, Category, Amount in ₹) */}
            <section
              id="add-expense"
              className={`bg-[#101014] border ${themeTokens.cardBorder} rounded-2xl p-6 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.04)] transition-colors duration-300`}
            >
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-white/[0.06]">
                <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                  <h2 className="text-base font-semibold text-white">
                    Add Expense
                  </h2>
                  <span className="text-xs text-zinc-400 font-mono tabular-nums">
                    {formMonthBudget && formMonthRemaining !== null ? (
                      formMonthRemaining > 0 ? (
                        <span>
                          {formatMonthLabel(formMonth)} headroom:{' '}
                          <strong className="text-zinc-200 font-semibold">
                            {formatINR(formMonthRemaining)}
                          </strong>
                          {formMonthBudget.enforceCap ? ' (hard cap active)' : ''}
                        </span>
                      ) : (
                        <span className="text-rose-400">
                          {formatMonthLabel(formMonth)} maximum budget reached
                        </span>
                      )
                    ) : (
                      <span>All amounts recorded in ₹</span>
                    )}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => setScannerOpen(true)}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-amber-300 bg-amber-400/10 border border-amber-400/30 rounded-lg hover:bg-amber-400/20 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Scan Receipt</span>
                </button>
              </div>

              <form
                onSubmit={handleAddExpense}
                className="mt-4 grid grid-cols-1 sm:grid-cols-12 gap-4 items-end"
                noValidate
              >
                <div className="sm:col-span-3">
                  <label
                    htmlFor="expense-date"
                    className="block text-xs font-medium text-zinc-300 mb-1.5"
                  >
                    Date
                  </label>
                  <input
                    id="expense-date"
                    type="date"
                    value={dateInput}
                    onChange={(e) => setDateInput(e.target.value)}
                    required
                    className="w-full h-11 px-3 text-sm text-zinc-100 bg-[#09090C] border border-white/[0.12] rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-400/25 focus:border-amber-400/70"
                  />
                </div>

                <div className="sm:col-span-3">
                  <label
                    htmlFor="expense-category"
                    className="block text-xs font-medium text-zinc-300 mb-1.5"
                  >
                    Category
                  </label>
                  <select
                    id="expense-category"
                    value={categoryInput}
                    onChange={(e) =>
                      setCategoryInput(e.target.value as ExpenseCategory)
                    }
                    className="w-full h-11 px-3 text-sm text-zinc-100 bg-[#09090C] border border-white/[0.12] rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-400/25 focus:border-amber-400/70"
                  >
                    {EXPENSE_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat} className="bg-[#101014] text-zinc-100">
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label
                    htmlFor="expense-amount"
                    className="block text-xs font-medium text-zinc-300 mb-1.5"
                  >
                    Amount (₹)
                  </label>
                  <div className="relative">
                    <span
                      aria-hidden="true"
                      className="absolute left-3 top-1/2 -translate-y-1/2 text-sm font-mono text-zinc-400 pointer-events-none"
                    >
                      ₹
                    </span>
                    <input
                      ref={amountInputRef}
                      id="expense-amount"
                      type="number"
                      inputMode="decimal"
                      min={MIN_AMOUNT}
                      max={MAX_AMOUNT}
                      step="0.01"
                      placeholder="0.00"
                      value={amountInput}
                      onChange={(e) => {
                        setAmountInput(e.target.value);
                        if (formError) setFormError(null);
                      }}
                      required
                      className="w-full h-11 pl-7 pr-3 text-sm font-mono tabular-nums text-white bg-[#09090C] border border-white/[0.12] rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-400/25 focus:border-amber-400/70"
                    />
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <label
                    htmlFor="expense-note"
                    className="block text-xs font-medium text-zinc-300 mb-1.5"
                  >
                    Name (optional)
                  </label>
                  <input
                    id="expense-note"
                    type="text"
                    maxLength={MAX_NOTE_LENGTH}
                    placeholder="e.g. Maggi, Laundry"
                    value={noteInput}
                    onChange={(e) => setNoteInput(e.target.value)}
                    className="w-full h-11 px-3 text-sm text-zinc-100 placeholder:text-zinc-600 bg-[#09090C] border border-white/[0.12] rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-400/25 focus:border-amber-400/70"
                  />
                </div>

                <div className="sm:col-span-2">
                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full h-11 px-4 inline-flex items-center justify-center gap-1.5 text-sm font-semibold text-zinc-950 bg-amber-400 rounded-lg hover:bg-amber-300 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{submitting ? 'Saving...' : 'Add'}</span>
                  </button>
                </div>

                {/* Recurring Monthly Expense Option */}
                <div className="sm:col-span-12 pt-1 flex flex-wrap items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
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
                    <span className="text-xs font-medium text-zinc-200">
                      Recurring monthly expense
                    </span>
                  </label>
                  {isRecurringInput && (
                    <span className="text-xs text-amber-300/90">
                      Will automatically populate into future months on day{' '}
                      <span className="font-mono tabular-nums">
                        {DATE_REGEX.test(dateInput) ? Number(dateInput.slice(8, 10)) : 1}
                      </span>
                    </span>
                  )}
                </div>
              </form>

              {!formError && liveExpenseProjection && (
                <div
                  role="status"
                  className={`mt-4 flex items-center gap-2 px-4 py-2.5 border rounded-xl text-xs transition-colors duration-200 ${
                    liveExpenseProjection.tier === 'exceeded'
                      ? 'bg-rose-500/10 border-rose-500/25 text-rose-300'
                      : liveExpenseProjection.tier === 'critical'
                      ? 'bg-orange-500/10 border-orange-500/25 text-orange-300'
                      : 'bg-amber-500/10 border-amber-500/25 text-amber-300'
                  }`}
                >
                  {liveExpenseProjection.tier === 'exceeded' ? (
                    <AlertOctagon className="w-4 h-4 shrink-0 text-rose-400" aria-hidden="true" />
                  ) : (
                    <AlertTriangle
                      className={`w-4 h-4 shrink-0 ${
                        liveExpenseProjection.tier === 'critical'
                          ? 'text-orange-400'
                          : 'text-amber-400'
                      }`}
                      aria-hidden="true"
                    />
                  )}
                  <span className="font-mono tabular-nums">{liveExpenseProjection.message}</span>
                </div>
              )}

              {formError && (
                <div
                  role="alert"
                  className="mt-4 flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-rose-500/10 border border-rose-500/25 rounded-xl text-xs text-rose-300"
                >
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" aria-hidden="true" />
                    <span>{formError}</span>
                  </div>
                  {activeBudget && (
                    <button
                      type="button"
                      onClick={openBudgetEditor}
                      className="text-xs font-semibold text-amber-300 hover:text-amber-200 underline underline-offset-4 shrink-0 cursor-pointer"
                    >
                      Adjust budget
                    </button>
                  )}
                </div>
              )}
            </section>

            {/* Section 3: Category Summary + Bar Chart */}
            <section
              id="breakdown"
              className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch"
            >
              {/* Category Totals Summary */}
              <div
                className={`lg:col-span-5 bg-[#101014] border ${themeTokens.cardBorder} rounded-2xl p-6 flex flex-col justify-between shadow-[inset_0_1px_0_0_rgba(255,255,255,0.04)] transition-colors duration-300`}
              >
                <div>
                  <div className="flex items-baseline justify-between gap-2 pb-4 border-b border-white/[0.06]">
                    <h2 className="text-base font-semibold text-white">
                      Category Summary
                    </h2>
                    <span className="text-xs text-zinc-400">{monthLabel}</span>
                  </div>

                  <div className="divide-y divide-white/[0.06]">
                    {categorySummaries.map((item) => {
                      const meta = CATEGORY_META[item.category];
                      return (
                        <div
                          key={item.category}
                          className="py-3.5 flex items-center justify-between gap-4"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2.5">
                              <span
                                className="w-2.5 h-2.5 rounded-xs shrink-0"
                                style={{ backgroundColor: meta.color }}
                                aria-hidden="true"
                              />
                              <span className="text-sm font-medium text-zinc-100 truncate">
                                {item.category}
                              </span>
                            </div>
                            <p className="mt-0.5 pl-5 text-xs text-zinc-400 font-mono tabular-nums">
                              {item.count} {item.count === 1 ? 'entry' : 'entries'} ·{' '}
                              {item.percentage.toFixed(0)}%
                            </p>
                          </div>

                          <span className="text-sm font-semibold font-mono tabular-nums text-white shrink-0">
                            {formatINR(item.total)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="pt-4 mt-2 border-t border-white/[0.08] flex items-center justify-between">
                  <span className="text-sm font-semibold text-zinc-200">
                    Monthly Total
                  </span>
                  <span className={`text-base font-bold font-mono tabular-nums transition-colors duration-300 ${themeTokens.monthlyAccentText}`}>
                    {formatINR(monthlyTotal)}
                  </span>
                </div>
              </div>

              {/* Category Bar Chart */}
              <div className="lg:col-span-7">
                <CategoryBarChart
                  summaries={categorySummaries}
                  monthlyTotal={monthlyTotal}
                  monthLabel={monthLabel}
                  alertTier={alertTier}
                />
              </div>
            </section>

            {/* Section 3b: 30-Day Spending Pattern & Burn Rate (Recharts) */}
            <BurnRateLineChart
              expenses={expenses}
              monthlyBudgetLimit={activeBudget?.maxAmount ?? null}
              alertTier={alertTier}
            />

            {/* Section 4: Monthly Savings & Goal Tracker */}
            <section
              id="savings"
              className={`bg-[#101014] border ${themeTokens.cardBorder} rounded-2xl p-6 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.04)] transition-colors duration-300`}
            >
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-5 border-b border-white/[0.06]">
                <div>
                  <div className="flex items-center gap-2">
                    <PiggyBank className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
                    <h2 className="text-base font-semibold text-white">
                      Monthly Savings
                    </h2>
                  </div>
                  <p className="text-xs text-zinc-400 mt-1">
                    Set aside pocket money, mess refunds, or unspent budget for {monthLabel}.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-4">
                  <div className="text-left sm:text-right">
                    <p className="text-[11px] uppercase tracking-wider text-zinc-500">
                      Saved in {formatShortMonthLabel(selectedMonth)}
                    </p>
                    <p className="text-xl font-bold font-mono tabular-nums text-emerald-400">
                      {formatINR(monthlySavedTotal)}
                    </p>
                  </div>
                  <div className="h-8 w-px bg-white/[0.08] hidden sm:block" aria-hidden="true" />
                  <div className="text-left sm:text-right">
                    <p className="text-[11px] uppercase tracking-wider text-zinc-500">
                      All-Time Saved
                    </p>
                    <p className="text-base font-semibold font-mono tabular-nums text-zinc-100">
                      {formatINR(allTimeSavedTotal)}
                    </p>
                  </div>
                </div>
              </div>

              {/* Savings Goal Progress Bar */}
              <div className="py-5 border-b border-white/[0.06]">
                {!activeSavingsGoal && !editingSavingsGoal ? (
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <p className="text-xs text-zinc-400">
                      Set a monthly ₹ savings target to track how close you are to your goal.
                      {budgetStats && budgetStats.remaining > 0 && (
                        <span className="text-zinc-300">
                          {' '}
                          Unspent budget surplus:{' '}
                          <span className="font-mono tabular-nums text-emerald-400">
                            {formatINR(budgetStats.remaining)}
                          </span>
                          .
                        </span>
                      )}
                    </p>
                    <button
                      type="button"
                      onClick={openSavingsGoalEditor}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-zinc-950 bg-emerald-400 rounded-lg hover:bg-emerald-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-auto"
                    >
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Set savings goal</span>
                    </button>
                  </div>
                ) : editingSavingsGoal ? (
                  <form onSubmit={handleSaveSavingsGoal} className="space-y-3" noValidate>
                    <div className="flex flex-wrap items-end gap-3">
                      <div className="flex-1 min-w-[200px]">
                        <label
                          htmlFor="savings-goal-amount"
                          className="block text-xs font-medium text-zinc-300 mb-1.5"
                        >
                          Monthly Savings Goal for {monthLabel} (₹)
                        </label>
                        <div className="relative">
                          <span
                            aria-hidden="true"
                            className="absolute left-3 top-1/2 -translate-y-1/2 text-sm font-mono text-zinc-400 pointer-events-none"
                          >
                            ₹
                          </span>
                          <input
                            ref={savingsGoalInputRef}
                            id="savings-goal-amount"
                            type="number"
                            inputMode="decimal"
                            min={MIN_AMOUNT}
                            max={MAX_AMOUNT}
                            step="1"
                            placeholder="2000"
                            value={savingsGoalInput}
                            onChange={(e) => setSavingsGoalInput(e.target.value)}
                            required
                            className="w-full h-10 pl-7 pr-3 text-sm font-mono tabular-nums text-white bg-[#09090C] border border-white/[0.12] rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-400/25 focus:border-emerald-400/70"
                          />
                        </div>
                      </div>
                      <button
                        type="submit"
                        disabled={savingGoalBusy}
                        className="h-10 px-4 inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-950 bg-emerald-400 rounded-lg hover:bg-emerald-300 disabled:opacity-60 transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{savingGoalBusy ? 'Saving...' : 'Save Goal'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingSavingsGoal(false);
                          setSavingsGoalError(null);
                        }}
                        className="h-10 px-3 text-xs font-medium text-zinc-300 bg-white/[0.06] rounded-lg hover:bg-white/[0.1] transition-colors cursor-pointer"
                      >
                        Cancel
                      </button>
                      {activeSavingsGoal && (
                        <button
                          type="button"
                          onClick={handleDeleteSavingsGoal}
                          disabled={savingGoalBusy}
                          className="h-10 px-3 text-xs font-medium text-rose-400 hover:text-rose-300 transition-colors cursor-pointer"
                        >
                          Remove
                        </button>
                      )}
                    </div>
                    {savingsGoalError && (
                      <p role="alert" className="text-xs font-medium text-rose-400">
                        {savingsGoalError}
                      </p>
                    )}
                  </form>
                ) : activeSavingsGoal ? (
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1 text-xs">
                        <span className="text-zinc-400">Savings Goal:</span>
                        <span className="text-sm font-semibold font-mono tabular-nums text-white">
                          {formatINR(activeSavingsGoal.amount)}
                        </span>
                        <span aria-hidden="true" className="text-zinc-600">·</span>
                        {monthlySavedTotal >= activeSavingsGoal.amount ? (
                          <span className="font-semibold text-emerald-400 font-mono tabular-nums">
                            Goal achieved (+{formatINR(monthlySavedTotal - activeSavingsGoal.amount)})
                          </span>
                        ) : (
                          <span className="text-zinc-300 font-mono tabular-nums">
                            {formatINR(activeSavingsGoal.amount - monthlySavedTotal)} left to reach goal
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={openSavingsGoalEditor}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-zinc-300 bg-white/[0.05] border border-white/[0.08] rounded-lg hover:bg-white/[0.1] transition-colors cursor-pointer"
                      >
                        <Pencil className="w-3 h-3" aria-hidden="true" />
                        <span>Edit goal</span>
                      </button>
                    </div>
                    <div
                      className="h-2 w-full bg-zinc-900 rounded-full overflow-hidden border border-white/[0.05]"
                      role="progressbar"
                      aria-valuenow={Math.min(
                        100,
                        Math.round((monthlySavedTotal / activeSavingsGoal.amount) * 100)
                      )}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-label="Monthly savings goal progress"
                    >
                      <div
                        className="h-full rounded-full bg-emerald-400 transition-all duration-300"
                        style={{
                          width: `${Math.min(
                            100,
                            Math.max(0, (monthlySavedTotal / activeSavingsGoal.amount) * 100)
                          )}%`,
                        }}
                      />
                    </div>
                  </div>
                ) : null}
              </div>

              {/* Add Savings Deposit Form & History */}
              <div className="pt-5 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                <form
                  onSubmit={handleAddSavingDeposit}
                  className="lg:col-span-6 space-y-3"
                  noValidate
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                      Record Savings Deposit
                    </h3>
                    {budgetStats && budgetStats.remaining > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setDepositAmountInput(String(budgetStats.remaining));
                          setDepositNoteInput('Unspent monthly budget');
                          setDepositError(null);
                        }}
                        className="text-xs font-medium text-emerald-400 hover:text-emerald-300 underline underline-offset-4 cursor-pointer"
                      >
                        Use unspent budget ({formatINR(budgetStats.remaining)})
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                    <div className="sm:col-span-5">
                      <label
                        htmlFor="saving-date"
                        className="block text-xs font-medium text-zinc-300 mb-1"
                      >
                        Date
                      </label>
                      <input
                        id="saving-date"
                        type="date"
                        value={depositDateInput}
                        onChange={(e) => setDepositDateInput(e.target.value)}
                        required
                        className="w-full h-10 px-3 text-sm text-zinc-100 bg-[#09090C] border border-white/[0.12] rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-400/25 focus:border-emerald-400/70"
                      />
                    </div>

                    <div className="sm:col-span-7">
                      <label
                        htmlFor="saving-amount"
                        className="block text-xs font-medium text-zinc-300 mb-1"
                      >
                        Amount Saved (₹)
                      </label>
                      <div className="relative">
                        <span
                          aria-hidden="true"
                          className="absolute left-3 top-1/2 -translate-y-1/2 text-sm font-mono text-zinc-400 pointer-events-none"
                        >
                          ₹
                        </span>
                        <input
                          id="saving-amount"
                          type="number"
                          inputMode="decimal"
                          min={MIN_AMOUNT}
                          max={MAX_AMOUNT}
                          step="0.01"
                          placeholder="0.00"
                          value={depositAmountInput}
                          onChange={(e) => {
                            setDepositAmountInput(e.target.value);
                            if (depositError) setDepositError(null);
                          }}
                          required
                          className="w-full h-10 pl-7 pr-3 text-sm font-mono tabular-nums text-white bg-[#09090C] border border-white/[0.12] rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-400/25 focus:border-emerald-400/70"
                        />
                      </div>
                    </div>

                    <div className="sm:col-span-8">
                      <label
                        htmlFor="saving-note"
                        className="block text-xs font-medium text-zinc-300 mb-1"
                      >
                        Note (optional)
                      </label>
                      <input
                        id="saving-note"
                        type="text"
                        maxLength={MAX_NOTE_LENGTH}
                        placeholder="e.g. Allowance saved, Mess refund"
                        value={depositNoteInput}
                        onChange={(e) => setDepositNoteInput(e.target.value)}
                        className="w-full h-10 px-3 text-sm text-zinc-100 placeholder:text-zinc-600 bg-[#09090C] border border-white/[0.12] rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-400/25 focus:border-emerald-400/70"
                      />
                    </div>

                    <div className="sm:col-span-4">
                      <button
                        type="submit"
                        disabled={savingDeposit}
                        className="w-full h-10 px-4 inline-flex items-center justify-center gap-1.5 text-xs font-semibold text-zinc-950 bg-emerald-400 rounded-lg hover:bg-emerald-300 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <PiggyBank className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>{savingDeposit ? 'Saving...' : 'Save Money'}</span>
                      </button>
                    </div>
                  </div>

                  {depositError && (
                    <p role="alert" className="text-xs font-medium text-rose-400">
                      {depositError}
                    </p>
                  )}
                </form>

                {/* Savings Deposits List */}
                <div className="lg:col-span-6">
                  <div className="flex items-center justify-between mb-2">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                      {formatShortMonthLabel(selectedMonth)} Savings Log
                    </h3>
                    <span className="text-xs font-mono tabular-nums text-zinc-500">
                      {monthSavingDeposits.length}{' '}
                      {monthSavingDeposits.length === 1 ? 'entry' : 'entries'}
                    </span>
                  </div>

                  {monthSavingDeposits.length === 0 ? (
                    <div className="px-4 py-6 bg-[#09090C] border border-white/[0.06] rounded-xl text-center">
                      <p className="text-xs text-zinc-400">
                        No savings deposits logged for {monthLabel} yet.
                      </p>
                    </div>
                  ) : (
                    <ul className="bg-[#09090C] border border-white/[0.08] rounded-xl divide-y divide-white/[0.06] max-h-56 overflow-y-auto">
                      {monthSavingDeposits.map((entry) => (
                        <li
                          key={entry.id}
                          className="px-4 py-2.5 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-zinc-100 truncate">
                              {entry.note || 'Savings deposit'}
                            </p>
                            <p className="text-[11px] font-mono tabular-nums text-zinc-500">
                              {entry.date}
                            </p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="text-xs font-semibold font-mono tabular-nums text-emerald-400">
                              +{formatINR(entry.amount)}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleDeleteSavingDeposit(entry.id)}
                              disabled={deletingSavingId === entry.id}
                              aria-label={`Delete savings entry of ${formatINR(entry.amount)} on ${entry.date}`}
                              className="p-1.5 text-zinc-500 hover:text-rose-400 hover:bg-rose-500/10 rounded-lg disabled:opacity-40 transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </section>

            {/* Section 5: Expenses Grouped by Date */}
            <section
              id="daily-log"
              className={`bg-[#101014] border ${themeTokens.cardBorder} rounded-2xl overflow-hidden shadow-[inset_0_1px_0_0_rgba(255,255,255,0.04)] transition-colors duration-300`}
            >
              <div className="p-6 border-b border-white/[0.08] space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                  <div>
                    <h2 className="text-base font-semibold text-white">
                      Expenses Grouped by Date
                    </h2>
                    <p className="text-xs text-zinc-400 mt-0.5">
                      {monthLabel} · Chronological hostel spending log
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={handleExportMonthCsv}
                      disabled={monthExpenses.length === 0}
                      aria-label={`Export ${monthLabel} expense history to CSV`}
                      title={
                        monthExpenses.length === 0
                          ? `No expenses in ${monthLabel} to export`
                          : `Download ${monthLabel} expenses as CSV`
                      }
                      className="h-9 px-3.5 inline-flex items-center gap-1.5 text-xs font-medium text-zinc-100 bg-[#09090C] border border-white/[0.12] rounded-lg hover:bg-white/[0.08] hover:border-amber-400/40 disabled:opacity-40 disabled:pointer-events-none transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {csvExported ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                          <span className="text-emerald-300">Exported CSV</span>
                        </>
                      ) : (
                        <>
                          <Download className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                          <span>Export CSV</span>
                        </>
                      )}
                    </button>

                    {/* Category filter buttons */}
                    <div
                      role="tablist"
                      aria-label="Filter expenses by category"
                      className="flex flex-wrap items-center gap-1 p-1 bg-[#09090C] border border-white/[0.08] rounded-lg"
                    >
                    {(['All', ...EXPENSE_CATEGORIES] as const).map((cat) => {
                      const isActive = categoryFilter === cat;
                      const label =
                        cat === 'Entertainment & Others' ? 'Entertainment' : cat;
                      const count =
                        cat === 'All'
                          ? monthExpenses.length
                          : monthExpenses.filter((e) => e.category === cat).length;
                      return (
                        <button
                          key={cat}
                          type="button"
                          role="tab"
                          aria-selected={isActive}
                          onClick={() => setCategoryFilter(cat)}
                          className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1.5 ${
                            isActive
                              ? 'bg-white/[0.12] text-white'
                              : 'text-zinc-400 hover:text-zinc-100'
                          }`}
                        >
                          <span>{label}</span>
                          <span
                            className={`font-mono tabular-nums ${
                              isActive ? 'text-amber-300' : 'text-zinc-500'
                            }`}
                          >
                            {count}
                          </span>
                        </button>
                      );
                    })}
                    </div>
                  </div>
                </div>

                {/* Live Search Bar */}
                <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                  <div className="relative flex-1">
                    <Search
                      className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <label htmlFor="expense-search" className="sr-only">
                      Search expenses by name, category, date, or amount
                    </label>
                    <input
                      id="expense-search"
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search by expense name, category, date, or ₹ amount..."
                      className="w-full h-10 pl-10 pr-9 text-sm text-zinc-100 placeholder:text-zinc-500 bg-[#09090C] border border-white/[0.1] rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-400/25 focus:border-amber-400/70"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        aria-label="Clear search"
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-zinc-400 hover:text-white rounded cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>

                  {(searchQuery.trim() !== '' || categoryFilter !== 'All') && (
                    <div className="flex items-center justify-between sm:justify-end gap-3 text-xs text-zinc-400 font-mono tabular-nums shrink-0">
                      <span>
                        {filteredMonthExpenses.length} of {monthExpenses.length} ·{' '}
                        <strong className="text-zinc-200 font-semibold">
                          {formatINR(filteredSubtotal)}
                        </strong>
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setSearchQuery('');
                          setCategoryFilter('All');
                        }}
                        className="font-sans text-xs font-medium text-amber-400 hover:text-amber-300 underline underline-offset-4 cursor-pointer"
                      >
                        Reset
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {loadingExpenses ? (
                <div className="p-6 space-y-3">
                  <div className="h-10 bg-white/[0.04] rounded-lg animate-pulse" />
                  <div className="h-10 bg-white/[0.04] rounded-lg animate-pulse" />
                  <div className="h-10 bg-white/[0.04] rounded-lg animate-pulse" />
                </div>
              ) : groupedByDate.length === 0 ? (
                <div className="px-6 py-12 text-center">
                  <p className="text-sm font-medium text-zinc-100">
                    {searchQuery.trim() !== ''
                      ? `No expenses matching "${searchQuery.trim()}" in ${monthLabel}`
                      : categoryFilter === 'All'
                      ? `No expenses logged for ${monthLabel} yet`
                      : `No ${categoryFilter} expenses in ${monthLabel}`}
                  </p>
                  <p className="mt-1 text-xs text-zinc-400">
                    {searchQuery.trim() !== '' || categoryFilter !== 'All'
                      ? 'Try a different search term or clear your active filters.'
                      : 'Use the form above to record your first hostel expense in ₹.'}
                  </p>
                  <div className="mt-5 flex items-center justify-center gap-3">
                    {searchQuery.trim() !== '' || categoryFilter !== 'All' ? (
                      <button
                        type="button"
                        onClick={() => {
                          setSearchQuery('');
                          setCategoryFilter('All');
                        }}
                        className="px-4 py-2 text-xs font-medium text-zinc-200 bg-white/[0.08] rounded-lg hover:bg-white/[0.12] transition-colors cursor-pointer"
                      >
                        Clear search &amp; filters
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={focusAddForm}
                        className="px-4 py-2 text-xs font-semibold text-zinc-950 bg-amber-400 rounded-lg hover:bg-amber-300 transition-colors cursor-pointer"
                      >
                        Log first expense
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="divide-y divide-white/[0.08]">
                  {groupedByDate.map((group) => (
                    <div key={group.date}>
                      <div className="px-6 py-3 bg-[#15151B] flex items-center justify-between gap-4 border-b border-white/[0.06]">
                        <h3 className="text-xs font-semibold text-zinc-200">
                          {formatDateHeading(group.date)}
                        </h3>
                        <span className="text-xs font-medium font-mono tabular-nums text-amber-300/90">
                          Day total: {formatINR(group.total)}
                        </span>
                      </div>

                      <ul className="divide-y divide-white/[0.05]">
                        {group.items.map((item) => {
                          const parentSource =
                            item.recurringSourceId !== ''
                              ? expenses.find((e) => e.id === item.recurringSourceId)
                              : null;
                          const isSeriesActive =
                            item.recurringSourceId === ''
                              ? item.recurringActive
                              : Boolean(parentSource?.recurringActive);

                          return (
                            <li
                              key={item.id}
                              className="px-6 py-3.5 flex items-center justify-between gap-4 hover:bg-white/[0.025] transition-colors"
                            >
                              <div className="min-w-0">
                                <p className="text-sm font-medium text-zinc-100 truncate">
                                  {item.note ? item.note : item.category}
                                </p>
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-zinc-500">
                                  {item.note && (
                                    <>
                                      <span className="text-zinc-400">{item.category}</span>
                                      <span aria-hidden="true">·</span>
                                    </>
                                  )}
                                  <span className="font-mono tabular-nums">
                                    {item.date}
                                  </span>
                                  {item.isRecurring && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span
                                        className={
                                          isSeriesActive
                                            ? 'text-amber-400/90'
                                            : 'text-zinc-400'
                                        }
                                      >
                                        {item.recurringSourceId !== ''
                                          ? isSeriesActive
                                            ? 'Recurring (auto-populated)'
                                            : 'Auto-populated (series paused)'
                                          : isSeriesActive
                                          ? 'Recurring monthly'
                                          : 'Recurring (paused)'}
                                      </span>
                                    </>
                                  )}
                                </div>
                              </div>

                              <div className="flex items-center gap-2 sm:gap-3 shrink-0">
                                <span className="text-sm font-semibold font-mono tabular-nums text-white mr-1">
                                  {formatINR(item.amount)}
                                </span>

                                {(item.recurringSourceId === '' || isSeriesActive) && (
                                  <button
                                    type="button"
                                    onClick={() => handleToggleRecurring(item)}
                                    disabled={togglingRecurringId === item.id}
                                    title={
                                      isSeriesActive
                                        ? 'Stop recurring in future months'
                                        : 'Flag as recurring monthly expense'
                                    }
                                    aria-label={
                                      isSeriesActive
                                        ? `Stop recurring for ${item.category} expense of ${formatINR(item.amount)}`
                                        : `Flag ${item.category} expense of ${formatINR(item.amount)} as recurring`
                                    }
                                    className={`p-2 rounded-lg transition-colors cursor-pointer disabled:opacity-40 ${
                                      isSeriesActive
                                        ? 'text-amber-400 bg-amber-400/10 hover:bg-amber-400/20'
                                        : 'text-zinc-500 hover:text-zinc-200 hover:bg-white/[0.06]'
                                    }`}
                                  >
                                    <Repeat className="w-4 h-4" aria-hidden="true" />
                                  </button>
                                )}

                                <button
                                  type="button"
                                  onClick={() => handleDeleteExpense(item.id)}
                                  disabled={deletingId === item.id}
                                  aria-label={`Delete ${item.category} expense of ${formatINR(item.amount)} on ${item.date}`}
                                  className="p-2 text-zinc-500 hover:text-rose-400 hover:bg-rose-500/10 rounded-lg disabled:opacity-40 transition-colors cursor-pointer"
                                >
                                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                                </button>
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}
      </main>

      <ReceiptScannerModal
        isOpen={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onSaveExpense={createExpenseRecord}
        onFillForm={(payload) => {
          setDateInput(payload.date);
          setCategoryInput(payload.category);
          setAmountInput(payload.amount);
          setNoteInput(payload.note);
          setIsRecurringInput(payload.isRecurring);
          setFormError(null);
          focusAddForm();
        }}
      />
    </div>
  );
}
