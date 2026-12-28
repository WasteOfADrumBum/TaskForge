# TypeScript 7

The client, server and QA code are type-checked with TypeScript 7 as well as 6. The tools that need TypeScript's
JavaScript API stay on 6.0 until they support 7.

## What runs on which version

- **TypeScript 7** (`typescript7` in the root package.json, an npm alias for `typescript@^7`): `npm run typecheck:ts7`
  checks `client/tsconfig.json`, `server/tsconfig.json` and `tsconfig.qa.json`. CI runs it after Typecheck.
- **TypeScript 6.0** (`typescript` in the root, client and server package.json): `npm run typecheck`, the server build
  (`tsc --noEmit && tsup`), ts-jest, ts-node and ESLint (typescript-eslint). typescript-eslint's peer range stops
  below 6.1.

The same configs work on both versions. Two settings make that so (TypeScript 6 deprecates and 7 removes the old
defaults):

- `types` is listed (`node` for the client; `node` and `jest` for server and QA), because neither version includes
  every installed `@types` package by default any more.
- `tsconfig.base.json` uses `moduleResolution: "Bundler"` instead of `Node` (`node10`). The server is bundled by tsup,
  so this matches how it is built.

Both packages ship a `tsc` command, and only one can own `node_modules/.bin/tsc`. So every TypeScript 6 call names its
copy (`node node_modules/typescript/bin/tsc`, or `../node_modules/...` from a workspace), and the TypeScript 7 check
names `node_modules/typescript7/bin/tsc`. Do not call bare `tsc` in scripts while both are installed.

## What was relaxed

Nothing is turned off. `.github/dependabot.yml` ignores `typescript` 7 and later, so the 6.0 copy the tools need is not
replaced (this is why Dependabot PR #112, typescript 7.1.2, could not install). The `typescript7` alias still gets
updates.

## Recheck periodically

```bash
npm view typescript-eslint peerDependencies
```

Once typescript-eslint, ts-jest, ts-node and tsup accept TypeScript 7: move `typescript` to 7, drop the alias, the
`typecheck:ts7` script and the Dependabot ignore.
