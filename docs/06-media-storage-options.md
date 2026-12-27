# Media Storage Options

Status: decided 2026-12-27. Training images and videos use Cloudinary with a Supabase function; see [08-media.md](08-media.md). The research below is kept for reference.

Context: the app runs on the Firebase **Spark (free)** plan. Cloud Storage for Firebase now requires the **Blaze** plan. Media is needed for profile pictures, image/video/audio training blocks, Space files and chat attachments.

---

## Option A – Firebase Storage on Blaze (free tier inside a paid plan)

- **How:** upgrade the project to Blaze, keep using Firebase Storage.
- **Cost:** Blaze has a free usage tier for Storage (currently ~5 GB stored, ~1 GB/day downloads, 20k uploads/day, 50k downloads/day). Within those limits the bill is $0, but a billing account and card are required.
- **Pros:** native Firebase SDK, security rules, same project, no CORS headaches, best long-term fit.
- **Cons:** requires a billing account; risk of accidental charges (mitigate with budget alerts and a low quota).
- **Verdict:** simplest and most robust path *if* a billing account is acceptable.

## Option B – Supabase Storage (free tier)

- **How:** create a Supabase project; use its Storage bucket with signed/public URLs; store file metadata in Firestore.
- **Free tier:** ~1 GB storage, ~5 GB egress (limits change – verify at signup).
- **Pros:** genuinely free, S3-compatible, image transformations on paid plans only.
- **Cons:** second backend/provider, separate auth/RLS rules, CORS configuration, project pauses after inactivity on free tier.

## Option C – Cloudinary (free tier)

- **How:** unsigned upload preset from the browser; store returned URLs in Firestore.
- **Free tier:** ~25 monthly credits (roughly 25 GB managed storage/bandwidth combined, transformations count extra).
- **Pros:** excellent image/video transformations (slideshows, effects), perfect for training media.
- **Cons:** third-party dependency, credit limits, not suitable for arbitrary documents.

## Option D – Firestore-only (base64 / data URLs)

- **How:** store small images inline in Firestore documents.
- **Limit:** 1 MiB per document; every read downloads the payload; no video/audio.
- **Verdict:** only acceptable for tiny avatars; not a real solution.

## Option E – External URL references only (current behaviour)

- **How:** users paste links (Google Drive, YouTube, Vimeo, Dropbox…); only metadata is stored.
- **Pros:** zero cost, no infrastructure.
- **Cons:** no uploads, no offline files, third-party links can break; poor for a training-first product.

---

## Recommendation

1. Short term (this build): keep **Option E** for Space documents and media blocks (URL + file-name references), so no feature is blocked by storage.
2. For profile pictures and small images: could use compressed base64 in Firestore (Option D) only if strictly capped (e.g., ≤ 200 KB).
3. For the real product: prefer **Option A (Blaze + free tier + budget alerts)** because it is the same ecosystem; fall back to **Option B or C** if a billing account must be avoided.
4. Open decision for the product owner: accept a billing account with $0 expected spend, or stay fully free with a second provider.
