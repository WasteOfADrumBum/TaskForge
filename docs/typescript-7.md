# TypeScript 7

The client, server and QA code are type-checked with TypeScript 7 as well as 5.9. The tools that need TypeScript's
JavaScript API stay on 5.9 until they support 7.

## What runs on which version

- **TypeScript 7** (`typescript7` in the root package.json, an npm alias for `typescript@^7`): `npm run typecheck:ts7`
  checks `client/tsconfig.ts7.json`, `server/tsconfig.ts7.json` and `tsconfig.qa.ts7.json`. CI runs it after Typecheck.
- **TypeScript 5.9** (`typescript` in the root, client and server package.json): `npm run typecheck`, the server build
  (`tsc --noEmit && tsup`), ts-node and ESLint (typescript-eslint). typescript-eslint's peer range stops below 6.1.

## What the TypeScript 7 configs change

Each `tsconfig.ts7.json` extends the real config and changes only what TypeScript 7 requires:

- `types` is listed (`node`, plus `jest` for server and QA code), because TypeScript 7 no longer includes every
  installed `@types` package by default.
- Server and QA use `moduleResolution: "Bundler"`, because TypeScript 7 removed `node10` (the `Node` setting in
  `tsconfig.base.json`). The server is bundled by tsup, so this matches how it is built.

The real configs are unchanged, so the TypeScript 5.9 check and the build behave exactly as before.

Both packages ship a `tsc` command, and only one can own `node_modules/.bin/tsc`. So every TypeScript 5.9 call names
its copy (`node node_modules/typescript/bin/tsc`, or `../node_modules/...` from a workspace), and the TypeScript 7 check
names `node_modules/typescript7/bin/tsc`. Do not call bare `tsc` in scripts while both are installed.

## What was relaxed

Nothing is turned off. `.github/dependabot.yml` ignores `typescript` 7 and later, so the 5.9 copy the tools need is not
replaced (this is why Dependabot PR #112, typescript 7.1.2, could not install). The `typescript7` alias still gets
updates.

## Recheck periodically

```bash
npm view typescript-eslint peerDependencies
```

Once typescript-eslint (and ts-node and tsup) accept TypeScript 7: move `typescript` to 7, fold the `tsconfig.ts7.json`
changes into the real configs, drop the alias, the TS 7 configs and the Dependabot ignore.
