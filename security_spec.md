# Security Specification & Payload-First TDD

## 1. Data Invariants
1. **Strict Ownership**: Every document in `/expenses/{expenseId}`, `/budgets/{budgetId}`, and `/savings/{savingId}` MUST have `userId == request.auth.uid`, and `userId` is immutable after creation.
2. **Verified Identity**: Write operations (`create`, `update`, `delete`) require `request.auth != null && request.auth.token.email_verified == true`.
3. **Closed Schema**:
   - `/expenses/{expenseId}` may ONLY contain `['userId', 'date', 'month', 'category', 'note', 'amount', 'isRecurring', 'recurringActive', 'recurringSourceId', 'lastPopulatedMonth', 'createdAt']`.
   - `/budgets/{budgetId}` may ONLY contain `['userId', 'month', 'maxAmount', 'enforceCap', 'createdAt', 'updatedAt']`.
   - `/savings/{savingId}` may ONLY contain `['userId', 'entryType', 'month', 'date', 'amount', 'note', 'createdAt', 'updatedAt']`.
4. **Category, Entry Type & Note Integrity**: `category` MUST be strictly one of `['Food', 'Hostel', 'Books', 'Entertainment & Others']`, `entryType` MUST be strictly one of `['goal', 'deposit']`, and `note` MUST be a string of length `<= 80`.
5. **Recurring Integrity**: `isRecurring` and `recurringActive` MUST be booleans, `recurringActive` may only be `true` when `isRecurring == true` and `recurringSourceId == ''`, and `lastPopulatedMonth` MUST match `^\d{4}-\d{2}$`.
6. **Temporal & Date Integrity**: `date` MUST match `^\d{4}-\d{2}-\d{2}$` (length 10), `month` MUST match `^\d{4}-\d{2}$` (length 7) with `date[0:7] == month`, `createdAt` MUST equal `request.time` on creation and remain immutable on update, and `updatedAt` MUST equal `request.time` on budget/saving create/update.
7. **Positive Numeric Bounds**: `amount` and `maxAmount` MUST be numbers strictly greater than `0` and at most `50000` (₹50,000).
8. **ID Poisoning Guard**: Document IDs (`expenseId`, `budgetId`, `savingId`) MUST match `^[a-zA-Z0-9_\-]+$` with length 1–128.
9. **Query Enforcement**: `allow list` MUST enforce `resource.data.userId == request.auth.uid` directly in the rule without `get()` or `exists()`.

## 2. The "Dirty Dozen" Attack Payloads
1. **Unauthenticated Create**: `auth = null`, valid expense, budget, or saving payload -> `PERMISSION_DENIED`.
2. **Unverified Email Create**: `auth.token.email_verified = false`, valid payload -> `PERMISSION_DENIED`.
3. **Identity Spoofing (Cross-User Create)**: `auth.uid = "userA"`, payload `userId = "userB"` -> `PERMISSION_DENIED`.
4. **Shadow Field Injection**: Valid payload + `isAdmin: true` -> `PERMISSION_DENIED`.
5. **Invalid Category or Entry Type Injection**: `category = "Travel"` or `entryType = "withdraw"` -> `PERMISSION_DENIED`.
6. **Oversized Note Injection**: `note` with 500 characters (`> 80`) -> `PERMISSION_DENIED`.
7. **Negative / Zero Amount or Budget**: `amount = -500` or `maxAmount = 0` -> `PERMISSION_DENIED`.
8. **Client-Spoofed Timestamp**: `createdAt = Timestamp.fromMillis(1000)` instead of `request.time` -> `PERMISSION_DENIED`.
9. **Month/Date Mismatch**: `date = "2026-11-18"`, `month = "2026-10"` -> `PERMISSION_DENIED`.
10. **Invalid Recurring State**: `isRecurring = false, recurringActive = true` or invalid `recurringSourceId` -> `PERMISSION_DENIED`.
11. **Cross-User Read / List Scraping**: `auth.uid = "userA"`, `get(/savings/userB_2026-11_goal)` or `list /savings` without `where('userId', '==', 'userA')` -> `PERMISSION_DENIED`.
12. **Immutable Field Mutation on Update**: Owner attempts to update `userId`, `entryType`, `month`, or `createdAt` -> `PERMISSION_DENIED`.
