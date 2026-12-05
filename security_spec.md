# Firestore Security Specification

## Data Invariants
1. A document in `/users/{userId}` belongs strictly to `request.auth.uid == userId` (verified user) and stores only `userId`, `creditos` (positive/non-negative number), optional `lastPaymentId`, `createdAt`, and `updatedAt` (`request.time`).
2. A document in `/pix_payments/{paymentId}` is create-only (immutable: no update, no delete) and strictly bound to `request.auth.uid == incoming().userId`, `incoming().paymentId == paymentId`, `status == 'approved'`, `valor > 0 && valor <= 5000`, and `createdAt == request.time`.
3. Every increment to `/users/{userId}.creditos` MUST atomically create a brand-new `/pix_payments/{lastPaymentId}` receipt in the same transaction (`!exists(...)` before and `existsAfter(...)` after, with `creditos == existing().creditos + receipt.valor` on update or `creditos == receipt.valor` on create), guaranteeing each `payment_id` can only be credited once.
4. No user can read, list, update, or delete another user's `/users/{userId}` or `/pix_payments/{paymentId}` document.

## Dirty Dozen Adversarial Payloads (All MUST fail with PERMISSION_DENIED)
1. Unauthenticated read on `/users/uid_1`
2. Unauthenticated create on `/users/uid_1` with `{ userId: "uid_1", creditos: 100 }`
3. Cross-user read on `/users/uid_other` by `uid_1`
4. Shadow field injection on `/users/uid_1` (`{ userId: "uid_1", creditos: 10, role: "admin", updatedAt: serverTimestamp() }`)
5. Direct `creditos` increment on `/users/uid_1` without atomic `/pix_payments/{paymentId}` creation in the same transaction
6. Duplicate credit replay using an already-existing `/pix_payments/pay_123`
7. Inflated credit update (`creditos` increased by 1000 while receipt `valor` is 10)
8. Unverified email user attempting write on `/users/uid_1`
9. Malicious oversized document ID (>128 chars or invalid characters) on `/pix_payments/{badId}`
10. Modifying or deleting an existing `/pix_payments/{paymentId}` receipt (immutability violation)
11. Client-forged `createdAt` or `updatedAt` timestamp (not equal to `request.time`)
12. Blanket collection list on `/users` or `/pix_payments` without owner filter
