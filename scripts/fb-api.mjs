/* Generic Google API caller for ops tasks.
 * Usage: node scripts/fb-api.mjs METHOD URL [JSON_BODY]
 * Example: node scripts/fb-api.mjs GET "https://cloudbilling.googleapis.com/v1/projects/worksemble/billingInfo"
 */
import { googleApi } from './lib/google-api.mjs';

const [method = 'GET', url, rawBody] = process.argv.slice(2);
if (!url) {
  console.error('Usage: node scripts/fb-api.mjs METHOD URL [JSON_BODY]');
  process.exit(1);
}

try {
  const data = await googleApi(url, {
    method: method.toUpperCase(),
    body: rawBody ? JSON.parse(rawBody) : undefined
  });
  console.log(JSON.stringify(data, null, 2));
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
