// Worksemble media function (Supabase Edge Function). The logic and its checks are in core.ts.
// Secrets, set in Supabase > Edge Functions > Secrets: CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET.
import { createRemoteJWKSet, jwtVerify } from 'npm:jose@6.3.1';
import { createHandler, firebaseTokenVerifier } from './core.ts';

const env = (name: string, fallback = '') => Deno.env.get(name) || fallback;
const projectId = env('FIREBASE_PROJECT_ID', 'worksemble');
const googleKeys = createRemoteJWKSet(
  new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com')
);

Deno.serve(createHandler({
  projectId,
  cloudName: env('CLOUDINARY_CLOUD_NAME', 'wqbw9hem'),
  apiKey: env('CLOUDINARY_API_KEY'),
  apiSecret: env('CLOUDINARY_API_SECRET'),
  verifyToken: firebaseTokenVerifier((token, options) => jwtVerify(token, googleKeys, options), projectId)
}));
