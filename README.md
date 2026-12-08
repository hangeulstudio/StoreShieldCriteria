# StoreShieldCriteria

**iOS App Store compliance criteria pack.** YAML configuration for risk scoring, risky/tracking SDK list, and sensitive API definitions. A manifest file points to a ZIP of the three YAMLs; tools that support this format can fetch the manifest, compare versions, and download the pack to update rules without an app update.

By **[Hangeul Studio](https://github.com/hangeulstudio)**.

---

## Contents

| File | Purpose |
|------|---------|
| **manifest.json** | Version, URL of the criteria ZIP, changelog. Read by clients to check for updates. |
| **CHANGELOG.md** | Human-readable criteria changes for the app, website, and support workflow. |
| **risk_scoring.yaml** | Weights per issue type and risk thresholds (low/medium/high). |
| **risky_frameworks.yaml** | Curated tracking/analytics SDK names plus Apple’s official SDK list that requires bundled PrivacyInfo.xcprivacy. |
| **sensitive_apis.yaml** | Required-reason API types: symbols, `NSPrivacyAccessedAPIType`, reason codes. For detecting undeclared API usage in binaries. |

All lists and weights follow [Apple’s documentation](https://developer.apple.com/documentation/bundleresources/privacy-manifest-files) (Privacy Manifests, Third-Party SDK requirements, Required Reason API). Headers in the YAML files cite sources and methodology.

---

## Manifest format

`manifest.json` should contain at least:

- `version` — Semantic version string (e.g. `2026.2.0`).
- `url` — Full URL to the criteria ZIP (e.g. a GitHub Release asset).
- `changelog` — Short description.

Clients use this to decide whether to download the ZIP and replace local criteria.

---

## ZIP layout

The criteria ZIP must contain these three files at the **root**:

- `risk_scoring.yaml`
- `risky_frameworks.yaml`
- `sensitive_apis.yaml`

Same layout as in this repo.

---

## Default manifest URL

The canonical manifest URL for this pack is:

```
https://raw.githubusercontent.com/hangeulstudio/StoreShieldCriteria/main/manifest.json
```

Updates to `manifest.json` on `main` (and a matching GitHub Release with `criteria.zip`) are used by clients that poll this URL.

## Security model

The repository can stay public: the criteria are product rules, not runtime secrets. Public criteria also make StoreShield easier to trust because developers can inspect what is being enforced.

If the repository is made private, clients must fetch criteria through an authenticated backend or signed CDN URL. Do not embed GitHub tokens or private repo credentials in the app or CLI.

Signing note: the Ed25519 public key and verification workflow are safe to keep in this public repository. The private signing key must remain only in `CRITERIA_SIGNING_KEY` GitHub Secrets or an offline release environment.

For tamper resistance, releases should include:

- per-file SHA-256 checksums in `manifest.json`;
- an Ed25519 `signature` over the exact `criteria.zip` bytes uploaded to the release;
- review of every automated criteria PR before release.

The signing private key must stay outside the repository. Use `CRITERIA_SIGNING_KEY` only in a trusted release environment.

---

## References

Apple sources referenced in the YAML headers:

- [App Store Review Guidelines](https://developer.apple.com/app-store/review/guidelines/)
- [Third-Party SDK Requirements](https://developer.apple.com/support/third-party-SDK-requirements/)
- [Privacy Manifest Files](https://developer.apple.com/documentation/bundleresources/privacy-manifest-files)
- [Describing Use of Required Reason API](https://developer.apple.com/documentation/bundleresources/describing-use-of-required-reason-api)

## Criteria Keeper maintenance

The weekly workflow uses Bun 1.4.5 and the committed `scripts/bun.lock`. Run `bun install --frozen-lockfile`, `bun test`, and `bun run validate` from `scripts/` before changing the automation.

The default model is `claude-sonnet-5-5`. The repository variable `ANTHROPIC_MODEL` can override it with a compatible Sonnet model. Keep `ANTHROPIC_API_KEY` and `CRITERIA_SIGNING_KEY` in GitHub Secrets. A retired-model 404 is different from an insufficient-credit error; replacing an API key does not fix a retired model.

To verify a change, run **Actions → Criteria Keeper → Run workflow**, select the repair branch, and set `dry_run` to true. A dry run still uses Anthropic API credits, but does not write criteria, sign a ZIP, or open a criteria PR. The workflow fails if an authoritative Apple source is unavailable, the analysis is incomplete, or the resulting criteria fail their schemas. Only high-confidence additions and modifications may enter a draft PR; removals require manual review.

GitHub may disable scheduled workflows in public repositories after 60 days without repository activity. Check the Actions warning and re-enable the workflow when needed; weekly executions alone do not guarantee that the schedule stays enabled.

---

## License

See [LICENSE](LICENSE).
