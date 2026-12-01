# dsh-web-hub

[中文](README.md) | English

Search and fetch tools for DeepSeek Harness: **one switchboard decides what the model sees**, and a provider is only a group of tools.

Search from one service, fetch with another, or mix in the built-in official tools — any combination works.

## Requirements

- DeepSeek Harness `>= 0.2.1-rc.5` (the build with the web GUI)
- No extra runtime; an API key is optional

## Install

### From GitHub (recommended)

1. Open **Plugins** in the DSH sidebar.
2. Click **Add plugin**.
3. Enter this and confirm:

   ```
   github:Shingwha/dsh-web-hub
   ```

4. Wait for the install to finish (the first run fetches dependencies).
5. **Reload the page** so the browser loads the panel code.

### From a local tarball (development)

```sh
npm pack
```

Pass the **absolute path** of the generated `dsh-web-hub-<version>.tgz` to Add plugin.

Do not select the plugin directory: pnpm installs a directory as a `link:` and the
`@deepseek-ai/*` dependencies then fail to resolve.

## After installing

- **Nothing changes**: the built-in `web_search` / `web_fetch` stay on, and the plugin
  does not take over.
- Every provider tool starts **off**; turn on the ones you want.

Installing therefore never breaks the search and fetch you already had.

## Configuration

Open **Plugins → dsh-web-hub**. The panel groups tools by provider and shows the enabled count at the top. Each group lists the provider's API key first (when it needs one) and then the tools it provides. Each tool has a switch: on makes it callable on the model's next step; off removes it from the tool list and costs no tokens.

Keys are optional and live inside their provider group:

1. Select **Get an API key** to open the provider console and copy a key.
2. Paste it into the group's **API key** field and select **Save**. A configured provider shows a `set` tag.
3. Save a new key to replace it, or select **Clear** to remove the credential from this machine.

Keys are stored in the local credential store; the configuration keeps only the reference name. A provider that needs no key shows `keyless` beside its group title.

Defaults — which providers exist, their endpoints, and each switch's initial state — live in the plugin's Config schema, not in the saved configuration. A profile file therefore holds only the fields you changed, which is why a newer release can add a provider to an existing profile instead of it disappearing behind an older saved snapshot.

## Supported providers

| Provider | Search | Extract | Works without a key |
|---|---|---|---|
| **AnySearch** | ✅ | ✅ | ✅ anonymous, lower limits |
| **Exa** | ✅ | ✅ | ✅ |
| **Tavily** | ✅ | ✅ | ✅ daily allowance; crawl/map/research need a key |
| **Firecrawl** | ✅ | ✅ | ✅ low anonymous allowance |
| **Yuanbao Search** | ✅ | — | ❌ needs a Tencent Cloud key; free quota after enabling |

## Uninstall

Disable or remove **dsh-web-hub** in Plugins:

- Every tool it mounted disappears.
- The built-in web tools it switched off come back.
- No other configuration needs to change.

## Add a provider

Drop a file into `src/providers/` declaring that provider's own tools, register it in
`src/providers/index.js`, then run `npm run sync`. Neither the core nor the panel changes. See [docs/ADDING-A-PROVIDER.md](docs/ADDING-A-PROVIDER.md).

## License

MIT
