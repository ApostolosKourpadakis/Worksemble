/* Read-only health check of the Worksemble Firebase/GCP project provisioning. */
import { googleApi, PROJECT_ID } from './lib/google-api.mjs';

async function safe(label, fn) {
  try {
    const data = await fn();
    console.log(`${label}: OK`);
    return data;
  } catch (err) {
    console.log(`${label}: FAILED — ${String(err.message).slice(0, 220)}`);
    return null;
  }
}

const services = await safe('services.list', () => googleApi(`https://serviceusage.googleapis.com/v1/projects/${PROJECT_ID}/services?filter=state:ENABLED&pageSize=200`));
const enabled = new Set((services?.services || []).map(s => s.config?.name || s.name));

const wanted = [
  'firebase.googleapis.com', 'firebasehosting.googleapis.com', 'identitytoolkit.googleapis.com',
  'firestore.googleapis.com', 'storage.googleapis.com', 'firebasestorage.googleapis.com',
  'cloudfunctions.googleapis.com', 'run.googleapis.com', 'cloudbuild.googleapis.com',
  'artifactregistry.googleapis.com', 'eventarc.googleapis.com', 'pubsub.googleapis.com',
  'secretmanager.googleapis.com', 'cloudbilling.googleapis.com', 'serviceusage.googleapis.com',
  'firebaserules.googleapis.com', 'firebaseappcheck.googleapis.com', 'monitoring.googleapis.com'
];
console.log('Service status:');
for (const s of wanted) console.log(`  ${enabled.has(s) ? 'ENABLED ' : 'disabled'} ${s}`);

const billing = await safe('billingInfo', () => googleApi(`https://cloudbilling.googleapis.com/v1/projects/${PROJECT_ID}/billingInfo`));
if (billing) console.log('Billing:', JSON.stringify({ billingEnabled: billing.billingEnabled, account: billing.billingAccountName }));

const identity = await safe('identity config', () => googleApi(`https://identitytoolkit.googleapis.com/admin/v2/projects/${PROJECT_ID}/config`));
if (identity) {
  console.log('Auth signIn flags:', JSON.stringify(identity.signIn));
  console.log('Auth authorizedDomains:', JSON.stringify(identity.authorizedDomains));
}

const googleIdp = await safe('google idp', () => googleApi(`https://identitytoolkit.googleapis.com/admin/v2/projects/${PROJECT_ID}/defaultSupportedIdpConfigs/google.com`));
if (googleIdp) console.log('Google IdP enabled:', googleIdp.enabled);

const buckets = await safe('storage buckets', () => googleApi(`https://storage.googleapis.com/storage/v1/b?project=${PROJECT_ID}&maxResults=20`));
if (buckets) console.log('Buckets:', (buckets.items || []).map(b => `${b.name} (${b.location})`));

const sites = await safe('hosting sites', () => googleApi(`https://firebasehosting.googleapis.com/v1beta1/projects/${PROJECT_ID}/sites`));
if (sites) console.log('Hosting sites:', (sites.sites || []).map(s => s.name));

const fns = await safe('functions list', () => googleApi(`https://cloudfunctions.googleapis.com/v2/projects/${PROJECT_ID}/locations/-/functions`));
if (fns) console.log('Deployed functions:', (fns.functions || []).map(f => f.name));
