# Firestore Security Specification — CA Final Doubt Community & Quiz Progress

## Data Invariants
1. **No Public PII**: Doubt and reply documents never store `email`, `phone`, or `address`. Only `authorId` (Firebase UID) and `authorName` (display name, max 80 chars) are persisted.
2. **Private Quiz Attempts**: `/quizAttempts/{attemptId}` documents are strictly private to their owner (`resource.data.userId == request.auth.uid`) or verified admin (`isAdmin()`). No student can read, list, modify, or delete another student's quiz attempts.
3. **Verified Identity for All Writes & Private Reads**: All writes and private quiz reads require `request.auth != null && request.auth.token.email_verified == true`.
4. **Immutable Ownership & Timestamps**: `authorId`, `userId`, `doubtId`, `quizId`, `subjectId`, `quizDate`, `mode`, `visibility`, and `createdAt` can never change after creation; `createdAt`/`updatedAt` must equal `request.time`.
5. **Master Gate on Replies**: A reply under `/doubts/{doubtId}/replies/{replyId}` can only be created if the parent `/doubts/{doubtId}` document exists and has `status == 'open'` (unless `isAdmin()`).
6. **Atomic Reply Counter Sync**: Incrementing `replyCount` on `/doubts/{doubtId}` by a non-author is allowed ONLY when `replyCount == existing.replyCount + 1`, `lastReplyId` is a valid ID, `!exists(.../replies/lastReplyId)`, and `existsAfter(.../replies/lastReplyId)` is true in the same batch.
7. **Terminal State Lock**: Once a doubt's `status` becomes `'resolved'` or a quiz attempt's `status` becomes `'completed'`, non-admin users cannot edit or revert it. Retaking a completed quiz creates a fresh attempt document.
8. **Bounded Maps & Arrays**: `answers` map (`<= 150` keys) and `questionIds` array (`<= 150` strings, guarded with type check on index 0) prevent Denial-of-Wallet payload inflation.
9. **Admin-Only Verification**: Students must create replies with `isVerifiedAnswer == false` and cannot toggle `isVerifiedAnswer`; only verified admin (`anshj0762@gmail.com` or `/admins/{uid}`) may mark an answer verified or moderate posts.
10. **Moderated Question Reports & Official Remarks**:
    - `/quizQuestionReports/{reportId}` is readable/listable ONLY by its `reporterId` or verified admin (`isAdmin()`). Students must create reports with `status == 'pending'` and `adminResolutionNote == ''`, and cannot accept/dismiss their own reports or edit them once moderated (`accepted` / `dismissed` are terminal for non-admins).
    - `/quizQuestionRemarks/{questionKey}` is publicly readable (`visibility == 'public'`) so every student sees verified errata/clarifications across date, chapter, and random quizzes, while ALL writes (`create`, `update`, `delete`) are strictly restricted to verified `isAdmin()` with `questionKey == docId` and `updatedByAdminId == request.auth.uid`.
11. **Write-Only Chapter Suggestions (Admin-Only On-Demand Read)**:
    - `/chapterSuggestions/{suggestionId}` allows `create` by any verified signed-in student (`isVerifiedUser()`) with `authorId == request.auth.uid`, `status == 'new'`, `createdAt == request.time`, `updatedAt == request.time`, and strict blueprint bounds (`suggestionText` 8–2000 chars, sanitized `chapterKey`).
    - `get`, `list`, `update`, and `delete` are strictly restricted to verified `isAdmin()` only — regular students (even the original author) cannot read, list, edit, or delete chapter suggestions after posting, and the app never auto-loads them.
12. **Zero-Knowledge Encrypted Descriptive Vault (Strict Owner-Only — Even Admin Denied)**:
    - `/descriptiveSubmissions/{submissionId}` and `/descriptiveSubmissions/{submissionId}/encryptedChunks/{chunkId}` enforce strict `ownerId == request.auth.uid` on `get`, `list`, `create`, `update` (parent only), and `delete`, with **zero `isAdmin()` override** so not even the app admin can query, view, or decrypt another student's submissions or uploaded PDFs/images.
    - All sensitive content (typed answers, file names, PDFs, handwritten page images, and AI evaluations) is encrypted client-side with AES-256-GCM (PBKDF2-SHA256 key derived from the student's personal vault passphrase + email-bound salt + email+UID AAD). Raw email addresses are never stored; only a 64-char SHA-256 `ownerEmailHash` is persisted.
    - `encryptedChunks` enforces the Master Gate on parent `/descriptiveSubmissions/{submissionId}` ownership, enforces immutable chunks (`allow update: if false`), and caps each `cipherData` slice at 450,000 chars (`chunkIndex` 0–11, `attachmentIndex` 0–5).

## The "Dirty Dozen" Adversarial Payloads (Must All Be Denied)
1. **Unauthenticated Create**: Creating a doubt, quiz attempt, question report, chapter suggestion, or descriptive vault entry with `request.auth == null`.
2. **Unverified Email Admin Spoof**: Sending `request.auth.token.email == 'anshj0762@gmail.com'` with `email_verified: false` to read chapter suggestions, quiz reports/attempts, or publish a `/quizQuestionRemarks` doc.
3. **Identity Spoofing**: Creating a doubt, quiz attempt, question report, chapter suggestion, or descriptive vault entry/chunk with `authorId` / `userId` / `reporterId` / `ownerId != request.auth.uid`.
4. **Cross-User & Admin Snooping on Zero-Knowledge Vault**: Admin (`anshj0762@gmail.com`) or User B attempting `get` or `list` on User A's `/descriptiveSubmissions/{submissionId}` or `/descriptiveSubmissions/{submissionId}/encryptedChunks/{chunkId}` — MUST BE DENIED even for verified admin.
5. **Shadow / Ghost Field Injection**: Creating or updating any document with an extra key `isAdmin: true` or `email: 'leak@test.com'`.
6. **Client Timestamp Forgery**: Creating any document with `createdAt` set to a past client timestamp instead of `request.time`.
7. **Resource Poisoning (Oversized ID / Map / Array / Cipher Chunk)**: Using an invalid document ID (`../bad`), invalid `chapterKey`, malformed hex `saltHex`/`payloadIvHex`/`ownerEmailHash`, or `cipherData` > 450,000 chars.
8. **Score Manipulation Out of Bounds**: Submitting a quiz attempt with `earnedMarks > totalMarks`, `percentage: 150`, or `correctCount > totalQuestions`.
9. **Terminal State Bypass**: Student attempting to update a `'completed'` quiz attempt, an `'accepted'`/`'dismissed'` question report, any `/chapterSuggestions/{suggestionId}` document, or any immutable `/encryptedChunks/{chunkId}` document.
10. **Fake Reply Count Inflation**: User B trying to increment `replyCount` on User A's doubt WITHOUT atomically creating a brand-new reply document (`!exists && existsAfter` fails).
11. **Self-Approved Question Remark / Report / Suggestion Escalation**: Student trying to create `/quizQuestionRemarks/{questionKey}`, create a `/quizQuestionReports` with `status: 'accepted'`, or create a `/chapterSuggestions` with `status: 'reviewed'`.
12. **Admin Collection & Orphaned Chunk Escalation**: Student trying to write `/admins/{theirUid}` with `{ role: 'admin' }`, or writing an `/encryptedChunks/{chunkId}` without an existing parent `/descriptiveSubmissions/{submissionId}` owned by `request.auth.uid`.
