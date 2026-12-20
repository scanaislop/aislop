# MCP Registry preparation

Generate a candidate with `node packaging/mcp/manifest.mjs > server.json` from the repository root. Its name and version come from package.json. Validate against the referenced JSON schema.

The registry starts the default npm binary with the argument `mcp`. Before submitting, check that the exact public npm version has the matching `mcpName` and that `npx --yes aislop@<version> mcp` answers initialize and tools/list over stdio. Version 0.25.1 predates both changes. Do not submit a manifest for it. Use the existing `aislop-mcp` binary for that version.

See the [MCP Registry quickstart](https://modelcontextprotocol.io/registry/quickstart) for namespace verification.
