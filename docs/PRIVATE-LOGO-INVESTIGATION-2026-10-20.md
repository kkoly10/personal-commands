# Private logo investigation — October 20, 2026

## Result

**Visible custom branding remains unresolved.** The existing private Personal Commands plugin accepts, retains and exports the approved PC images, but its web detail page renders a built-in star and its sidebar renders ChatGPT's `puzzle-light` asset. The failure is localized to the association between packaged branding and the private web presentation. The platform's internal reason has not been established.

The final private package is **1.0.5**, with the original standard image paths restored after one controlled reference experiment. The same app binding and both skill files are byte-identical to the preceding 1.0.3 package. No runtime, endpoint, credential, permission, public listing or installation changed.

## Investigation and actual observations

1. Read the official [package format](https://developers.openai.com/plugins/build/plugins), [image and import requirements](https://developers.openai.com/plugins/deploy/submission), and [private editing guidance](https://learn.chatgpt.com/docs/build-plugins). The package declares the documented `logo`, `logoDark`, `composerIcon` and `composerIconDark` fields in `extensions.com.openai.interface`, with matching compatibility metadata.
2. Read the fresh server-exported 1.0.3 package. Every image reference resolves to an included file. The app mapping contains an existing registered app ID; it does not contain an editable icon setting. The approved PNGs are 512×512 and 256×256, 13–31 KB, and independently decode successfully as PNG. Their bytes match the canonical repository assets.
3. Inspected the actual private Manage app screen and its name editor. Available app controls are name, description, Refresh tools and Delete app. The detail menu offers Download plugin ZIP and Upload new version, with no Edit Plugin or icon editor. These observations apply to this private custom MCP record; they do not prove private icons are universally unsupported.
4. Checked page console warnings/errors: the available captured log returned no entries. DOM-backed inspection shows a successfully decoded **inline** purple/yellow SVG for the header, not a broken PC image. The sidebar explicitly points at `https://chatgpt.com/cdn/assets/puzzle-light.26ac19b623.svg`.
5. Performed a narrow **1.0.4** private update using the same approved bytes with fresh content-addressed filenames. Only the version, asset filenames and corresponding manifest references changed. The UI confirmed upload and version 1.0.4. A fresh export retained all four fresh references and image hashes, with the existing app binding and skills unchanged. A full page reload still showed the default star and puzzle assets. This did not resolve the issue and makes a simple stale image-path explanation less likely; it does not rule out an internal platform cache.
6. Restored the standard asset names through private update **1.0.5**, retaining the experiment and its failed visual result. Its independent export confirms the canonical layout, hashes, app mapping and skills. The visible logo still fails acceptance.

The Plugin Management dependency inspector resolves public global listings and did not resolve this private development record. It provides no private logo setter. Plugin Creator was discovered as available but uninstalled; its documented conversational editor is not evidence that it can repair this record's icon. No additional plugin was installed or duplicate Personal Commands connection created.

## What is established and what remains unknown

| Question | Evidence-based answer |
| --- | --- |
| Did the private update succeed? | Yes: upload success, increasing visible version, and fresh server download. |
| Are the approved images missing or corrupt? | No: all references resolve, hashes match, dimensions conform and actual PNG decoding succeeds. |
| Did fresh image references fix the display? | No: 1.0.4 retained the references but still rendered built-in placeholders after reload. |
| Is developer identity verification preventing this private upload? | No: the private uploads succeeded. The earlier identity gate belongs to the separate public submission flow. |
| Is this definitively a particular OpenAI backend bug? | Not proven. The observable problem is the private package-to-display association. Distinguishing import behavior, catalog metadata and internal caching requires platform-side evidence. |
| Can we safely claim the logo is updated? | No. Package validation and storage are insufficient; the final screenshot still shows the wrong icon. |

## Prepared escalation, not sent

The supported next diagnostic is platform-side inspection of the existing private record's icon association. A report can identify plugin `plugin_asdk_app_6ad027bc797481919be6c462bdc937bf`, final package 1.0.5, the unchanged app identity, successful imports, fresh-reference reproduction, manifest paths, image hashes and screenshots. Ask why valid packaged `interface.logo` and `composerIcon` are retained but the private renderer selects default assets, and whether an in-place private correction is supported.

Do not send account-bound ZIPs or credentials in an ordinary public issue. The retained sanitized evidence is sufficient to describe the reproduction. No support message, public submission, connection deletion, public exposure or cosmetic DOM replacement occurred. OpenAI's [troubleshooting guide](https://developers.openai.com/plugins/deploy/troubleshooting) recommends collecting logs and screenshots for unresolved client/platform issues.

## Evidence and preservation

[Machine-readable evidence](evidence/2026-10-20/private-logo-investigation.json) includes the uploaded/downloaded hashes, exact paths, image decoding, visual failures and restoration proof. Raw packages and screenshots remain outside Git under `~/Documents/PC-Brand-Parity-Evidence-20261020/` and `~/Downloads/`.

No source implementation changed. Native builds and agent/cloud regression suites were not rerun for this metadata-only investigation. Historical test counts in the earlier branding report remain historical. Existing evidence artifacts were hash-checked and preserved; unrelated worktrees were not modified. Public installation remains deferred pending capability parity.
