# Steam Deals for Mattermost

[![CI](https://github.com/Elevator-Robot/mattermost-plugin-steam-deals/actions/workflows/ci.yml/badge.svg)](https://github.com/Elevator-Robot/mattermost-plugin-steam-deals/actions/workflows/ci.yml)

Browse and filter Steam discounts inside Mattermost, then share a selected deal
to the current channel. Community-maintained, MIT licensed, **pre-1.0**;
not an official Mattermost product or Marketplace-approved plugin.
Not affiliated with Valve or Steam.

## Install and use

1. Get the `.tar.gz` and `.sha256` from [Releases](https://github.com/Elevator-Robot/mattermost-plugin-steam-deals/releases).
2. Run `sha256sum -c com.elevatorrobot.steam-deals-0.1.1.tar.gz.sha256`.
3. Back up and test on a non-production server. Upload through **System Console →
   Plugins → Plugin Management**, then enable.
4. Reload Mattermost, then open **Steam Deals** from the main menu or 🎮 header
   button. No API key, Steam account linking, or bot account is needed.

An administrator must allow uploads server-side and restore the prior setting.
Builds are unsigned: do not disable signature enforcement; obtain a properly
signed build where required. Checksums are integrity checks, not signatures.

Search US-region Steam listings in USD. Filter price, discount, positive review
percentage/count, genres/tags and play styles; sort and load further pages.
**Share to channel** posts only when clicked, as the signed-in user with their
ordinary posting permissions. Browsing does not send messages automatically.

## Privacy and limitations

The Mattermost server fetches public Steam search results, not a supported catalog
API. Steam receives the server IP and search/filter query, not the user's
Mattermost credentials. Honor upstream terms and confirm prices on Steam.
No tracking, account tokens, API secrets, wishlists, or historical price data.

Upstream parsing can fail after format changes or throttling; errors are explicit.
Cache lifetime is 10 minutes with bounded entries and serialized/rate-limited
fetches. Requests are authenticated to Mattermost and limited to fixed Steam hosts.

Only individual discounted app listings with readable prices are shown. Bundles,
permanently free games and unreadable prices are omitted. Some filters apply only
to loaded pages; match counts are not a full catalog count. Review percentages
use English listings. Price/currency/availability vary by region and time.
External deal images load from Steam/Valve hosts in the browser.

## Compatibility and development

Target: Mattermost **11.7+**, Linux **amd64/arm64**, web/desktop.
Native mobile panels unsupported. Earlier private builds were used on Mattermost
11.7; public revisions have unit/simulated UI tests, not broad live certification.
React is supplied by the Mattermost host and not bundled into the plugin.

Go **1.26.11+**, Node.js **24**, npm, make, tar:

```sh
make setup
npx playwright install chromium
make test
make dist
```

For system Chromium use `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/usr/bin/chromium`.
Bundles/checksums are in `dist/`. Tests mock upstream data.
Optional `tests/live-smoke.mjs` must only target your authorized server, with
temporary credentials supplied privately through stdin, never command arguments.

Back up before upgrading, retain the previous compatible bundle, and disable to
pause. Production infrastructure and credential history are not published.
See [contributing](CONTRIBUTING.md), [security](SECURITY.md),
[changelog](CHANGELOG.md), and [MIT license](LICENSE).
