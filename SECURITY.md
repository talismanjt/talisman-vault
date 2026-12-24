# Reporting a security concern

**[Report a vulnerability privately on GitHub](https://github.com/talismanjt/talisman-vault/security/advisories/new).** Sign in to GitHub and use the repository’s **Security → Report a vulnerability** form. Keep security details out of public issues, discussions and pull requests.

Include the app version from **Settings → About**, your macOS version, the impact and minimal steps using invented notes. Keep personal paths, vault files, backups, account names, sign-in codes, tokens and raw logs out of the report.

## Protecting your vault

- Download releases from the [official repository](https://github.com/talismanjt/talisman-vault/releases). Check the version, build instructions and any published digest before installation. An ad hoc signature alone cannot establish publisher identity.
- Approve only GitHub requests you started. Enter a device code only on `https://github.com/login/device`.
- Store backup ZIPs privately. They are unencrypted. Keep an independent full backup before changing a live vault.
- Memory and shared project snapshots are plain text in your Mac app profile, outside vault ZIPs. Protect the account, disk and backups. Anyone with access to that account may be able to read them. Reusing a vault location can bring back its earlier profile data.
- Review every handoff and its paths before copying or exporting. Sensitive text filters are incomplete. A client can retain data and send it to a provider. Disable the connection and [revoke snapshots](docs/OpenCode.md#read-and-revoke) if access changes. Check again after restoring a profile backup.
- Treat notes and MCP results as untrusted input. Keep client permissions limited and check any suggested action independently. The local helper cannot restrict other tools in the same client.
- For ordinary bugs, see [Contributing](CONTRIBUTING.md).
