# Worksemble

Workforce collaboration, development and management platform. Vite, JavaScript/TypeScript modules, Firebase Authentication and Cloud Firestore (free Spark plan).

## Run it

1. `npm install`
2. Copy `.env.example` to `.env.local` in this folder and fill in the `VITE_FIREBASE_*` values. Git ignores this file, so every new clone needs its own copy. Without it there is no sign-up or sign-in.
3. `npm run dev`

## Check it

`npm run typecheck`, `npm run lint`, `npm run test:profile`, `npm run test:i18n`, `npm run test:exercises`, `npm run test:paths`, `npm run test:look`, `npm run test:details`, `npm run test:rules`, `npm run verify:rules`, `npm run test:e2e`, `npm run test:pwa`, `npm run build`

## Read more

- [What is new in each version](CHANGELOG.md)
- [Accounts and profiles](docs/07-accounts-and-profiles.md)
- [Training media](docs/08-media.md)
- [Languages](docs/09-languages.md)
- [Backend, security rules and deployment](docs/BACKEND.md)
