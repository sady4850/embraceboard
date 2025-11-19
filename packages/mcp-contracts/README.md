# @sady4850/mcp-contracts

Shared Model Context Protocol (MCP) contract definitions for the EmbraceBoard agent services. The package exposes the Zod schemas, TypeScript types, and metadata needed by both the MCP server and the LLM service.

## Installation

This package is published to GitHub Packages. Configure npm/yarn to use the GitHub registry for the `@sady4850` scope:

```
@sady4850:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=${GITHUB_PACKAGES_TOKEN}
```

Then install as usual:

```
yarn add @sady4850/mcp-contracts
# or
npm install @sady4850/mcp-contracts
```

## Development

```
yarn install
yarn build
```

The build output is emitted to `dist/` and forms the published artifact.

## Publishing

1. `yarn build`
2. `npm version <patch|minor|major>`
3. `npm publish`

Ensure you are authenticated with `npm.pkg.github.com` via a token that has `write:packages` access.

## License

This package inherits the license of the EmbraceBoard repository. See the repository root for details.
