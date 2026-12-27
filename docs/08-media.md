# Training media

Images and videos in training blocks are stored in Cloudinary. A Supabase Edge Function, `supabase/functions/media`, approves each upload and hands out viewing links. No paid plan or card is involved.

## How it works

1. The browser sends the function the person's Firebase login, the workspace and the file type and size.
2. The function verifies the login, then reads the person's membership from Firestore **with that person's own login**, so the Firestore rules decide.
3. Active owners, admins and managers get a signed upload for one new private file. The browser sends the file straight to Cloudinary.
4. The training block stores only a reference: `media: { publicId, format, name, bytes }`.
5. To view it, the function checks that the person can read a training that uses the file, then returns a signed link.

| File | Limit |
| --- | --- |
| JPG, PNG, WebP, GIF | 10 MB |
| MP4, WebM | 100 MB |
| MOV (converted to MP4 when viewed) | 40 MB |

Blocks without an uploaded file keep showing their text reference.

## Setup

1. Supabase > Edge Functions > Secrets: add `CLOUDINARY_API_KEY` and `CLOUDINARY_API_SECRET` (Cloudinary > Settings > API Keys). `CLOUDINARY_CLOUD_NAME` and `FIREBASE_PROJECT_ID` are optional; the defaults are in `index.ts`.
2. `npx supabase login`, then `npx supabase functions deploy media --project-ref <ref> --use-api`.
3. In `.env.local`: `VITE_MEDIA_API_URL=https://<ref>.supabase.co/functions/v1/media`. While it is empty, the upload buttons are hidden.
4. `npm run deploy`.

`verify_jwt = false` in `supabase/config.toml` is intentional: Supabase would otherwise reject Firebase logins. The function does its own check.

## Known limits

- A viewing link does not expire. Someone who can open a file can pass its link on.
- The function checks the size the browser reports. Cloudinary's plan limits are the final cap.
- Replacing or removing a file does not delete it from Cloudinary.
- A free Supabase project pauses after about a week without use. Uploads and viewing stop until it is resumed in the Supabase dashboard.

## Tests

`npm run test:media` covers logins, roles, workspaces and file limits. `npm run test:e2e` covers upload, publish and viewing in a browser with the real Firestore rules; Cloudinary itself is faked.
