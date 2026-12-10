# PR #4 dependency security review

Audit snapshot from 2026-12-11. Baseline versions came from the PR lockfiles. Advisory IDs and severities came from npm audit. The patch column gives the earliest higher published version found outside each reported range. The remediation column gives the version actually installed or the dependency removed.

Applicability reflects code and configuration review. Hosting configuration, DNS, and live SMTP integration were outside the local verification.

| Scope | Before, all dependencies | After, all dependencies | After, production only |
| --- | ---: | ---: | ---: |
| backend | 9 | 0 | 0 |
| frontend | 11 | 0 | 0 |

npm counts package findings, including advisories inherited through another dependency. The tables below list the individual advisory records.

The three backend critical findings were the MongoDB driver SRV issue, the Mongoose countDocuments sanitization issue, and proxy-addr proxy trust handling. The full frontend audit also reported a critical Windows issue in the development dependency cross-spawn.

Mongoose 9 was selected because the maintained Mongoose 8 releases retain the MongoDB 6 driver while the SRV fix requires driver 7.8.0 or later. Nodemailer 10 and React Router 7 are the first supported major lines that cover the targeted advisories. Node 22 satisfies the runtime requirements. The development command now uses Node's native watch mode, which removes the affected Nodemon dependency chain.

## Backend

| Dependency | Baseline | Scope | Severity | My Wallet applicability | First patch | Remediation | Advisory |
| --- | --- | --- | --- | --- | --- | --- | --- |
| body-parser | 1.20.6 | Transitive production | high | Express accepts JSON request bodies from the network, including compressed requests. | 1.20.9 | Resolved to 1.20.9 | [GHSA-27r3-jxmh-p828](https://github.com/advisories/GHSA-27r3-jxmh-p828) |
| brace-expansion | 5.0.9 | Transitive development | moderate | This instance ran in the development toolchain rather than through a wallet request. | 5.0.12 | Removed with Nodemon; use node --watch | [GHSA-q2hr-2g5m-vwhr](https://github.com/advisories/GHSA-q2hr-2g5m-vwhr) |
| brace-expansion | 5.0.9 | Transitive development | high | This instance ran in the development toolchain rather than through a wallet request. | 5.0.11 | Removed with Nodemon; use node --watch | [GHSA-qhr7-859c-m2p7](https://github.com/advisories/GHSA-qhr7-859c-m2p7) |
| brace-expansion | 5.0.9 | Transitive development | high | This instance ran in the development toolchain rather than through a wallet request. | 5.0.10 | Removed with Nodemon; use node --watch | [GHSA-6j4f-fj2g-mc7p](https://github.com/advisories/GHSA-6j4f-fj2g-mc7p) |
| minimatch | 10.2.6 | Transitive development | moderate | Nodemon used this for local dev file matching. The production server had no wallet-facing glob input. | 11.0.1 | Removed with Nodemon; use node --watch | [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249) |
| minimatch | 10.2.6 | Transitive development | moderate | Nodemon used this for local dev file matching. The production server had no wallet-facing glob input. | 11.0.8 | Removed with Nodemon; use node --watch | [GHSA-c859-jr93-m5j4](https://github.com/advisories/GHSA-c859-jr93-m5j4) |
| mongodb | 6.20.0 | Transitive production | critical | Deployment-dependent. mongodb+srv URIs are supported from server configuration; local mongodb:// verification did not use SRV. | 7.8.0 | Resolved to 7.9.1 | [GHSA-qmhq-mh7j-xr7c](https://github.com/advisories/GHSA-qmhq-mh7j-xr7c) |
| mongodb | 6.20.0 | Transitive production | high | The pooled driver handles several accounts. Exposure requires the affected driver timeout behavior. | 6.22.0 | Resolved to 7.9.1 | [GHSA-77w5-j825-v4qm](https://github.com/advisories/GHSA-77w5-j825-v4qm) |
| mongoose | 8.24.2 | Direct production | high | Connection-wide sanitizeFilter is not configured. The hotfix enforces scalar emails before authentication queries. | 8.24.7 | Resolved to 9.13.4 | [GHSA-gg4r-jv3p-qx3c](https://github.com/advisories/GHSA-gg4r-jv3p-qx3c) |
| mongoose | 8.24.2 | Direct production | critical | The ledger uses countDocuments with a server-built account filter. The app does not use sanitizeFilter as its security boundary. | 8.24.3 | Resolved to 9.13.4 | [GHSA-pcrw-h46h-c93h](https://github.com/advisories/GHSA-pcrw-h46h-c93h) |
| mongoose | 8.24.2 | Direct production | moderate | The wallet defines no Mongoose discriminators or user-defined discriminator schemas. | 8.24.7 | Resolved to 9.13.4 | [GHSA-wr5m-5jph-8m96](https://github.com/advisories/GHSA-wr5m-5jph-8m96) |
| mongoose | 8.24.2 | Direct production | high | Mongoose processes persisted wallet data. The app does not let users define model schemas or update paths. | 8.24.7 | Resolved to 9.13.4 | [GHSA-8332-j7wj-wjw4](https://github.com/advisories/GHSA-8332-j7wj-wjw4) |
| mongoose | 8.24.2 | Direct production | moderate | Application schemas are defined in source; users cannot define virtual paths. | 8.24.7 | Resolved to 9.13.4 | [GHSA-6972-9mcm-vhwj](https://github.com/advisories/GHSA-6972-9mcm-vhwj) |
| mongoose | 8.24.2 | Direct production | moderate | Financial filter operators come from server code; raw query objects are not accepted as ledger filters. | 8.24.10 | Resolved to 9.13.4 | [GHSA-25v4-hrwm-qj9f](https://github.com/advisories/GHSA-25v4-hrwm-qj9f) |
| mongoose | 8.24.2 | Direct production | high | Projections are specified by server code; callers cannot supply a database projection. | 8.24.10 | Resolved to 9.13.4 | [GHSA-xfcm-rmv3-crmq](https://github.com/advisories/GHSA-xfcm-rmv3-crmq) |
| mongoose | 8.24.2 | Direct production | moderate | Database projections are static and client parameters cannot supply projection expressions. | 8.24.10 | Resolved to 9.13.4 | [GHSA-5554-xpxf-j3jr](https://github.com/advisories/GHSA-5554-xpxf-j3jr) |
| nodemailer | 9.1.1 | Direct production | moderate | Only one Gmail transport is configured. Wallet accounts cannot set SMTP hosts or credentials. | 10.0.2 | Resolved to 10.6.6 | [GHSA-6vj9-mwq6-2f5v](https://github.com/advisories/GHSA-6vj9-mwq6-2f5v) |
| nodemailer | 9.1.1 | Direct production | moderate | Reset mail receives the stored scalar email. The wallet does not accept structured recipient arrays. | 10.0.2 | Resolved to 10.6.6 | [GHSA-8vvx-rff5-p5rq](https://github.com/advisories/GHSA-8vvx-rff5-p5rq) |
| nodemailer | 9.1.1 | Direct production | moderate | Registered addresses can reach outbound envelope parsing. Recipients now come from the stored account record. | 10.0.9 | Resolved to 10.6.6 | [GHSA-g57g-f23g-4646](https://github.com/advisories/GHSA-g57g-f23g-4646) |
| nodemailer | 9.1.1 | Direct production | high | Outbound password-reset mail invokes address parsing, so registered mailbox values matter. | 10.0.6 | Resolved to 10.6.6 | [GHSA-v53p-9fqp-m79j](https://github.com/advisories/GHSA-v53p-9fqp-m79j) |
| nodemailer | 9.1.1 | Direct production | high | The app does not host an inbound mail parser. Outbound reset mail still uses the shared address parser. | 10.0.5 | Resolved to 10.6.6 | [GHSA-prgh-xp8r-p3m5](https://github.com/advisories/GHSA-prgh-xp8r-p3m5) |
| nodemailer | 9.1.1 | Direct production | moderate | The Nodemailer transport has no DKIM signer configured in the repository. | 10.0.10 | Resolved to 10.6.6 | [GHSA-39m8-27wv-hr27](https://github.com/advisories/GHSA-39m8-27wv-hr27) |
| nodemailer | 9.1.1 | Direct production | moderate | Outbound reset recipients are parsed; the app does not accept an inbound message or arbitrary address list. | 10.1.4 | Resolved to 10.6.6 | [GHSA-8c8m-p3m8-cjg8](https://github.com/advisories/GHSA-8c8m-p3m8-cjg8) |
| nodemailer | 9.1.1 | Direct production | moderate | Outbound reset recipients are parsed; reset routes use the stored account mailbox. | 10.1.4 | Resolved to 10.6.6 | [GHSA-m943-m63m-w62w](https://github.com/advisories/GHSA-m943-m63m-w62w) |
| nodemailer | 9.1.1 | Direct production | moderate | The password reset path passes the existing account mailbox to the outbound parser. | 10.1.4 | Resolved to 10.6.6 | [GHSA-85x2-q946-cp5h](https://github.com/advisories/GHSA-85x2-q946-cp5h) |
| nodemailer | 9.1.1 | Direct production | moderate | The SMTP client connects to Gmail. The risk depends on SMTP reply control rather than a normal wallet API request. | 10.0.13 | Resolved to 10.6.6 | [GHSA-4ffr-jq9g-5ffx](https://github.com/advisories/GHSA-4ffr-jq9g-5ffx) |
| nodemailer | 9.1.1 | Direct production | moderate | Address parsing applies to outbound reset mail; there is no inbound mail parsing endpoint. | 10.0.13 | Resolved to 10.6.6 | [GHSA-g73g-hqqh-jr95](https://github.com/advisories/GHSA-g73g-hqqh-jr95) |
| nodemailer | 9.1.1 | Direct production | moderate | The SMTP client accepts replies from its configured transport. The app does not let a wallet user configure the server. | 10.0.10 | Resolved to 10.6.6 | [GHSA-4g23-2xm8-66gc](https://github.com/advisories/GHSA-4g23-2xm8-66gc) |
| nodemon | 3.1.14 | Direct development | Inherited | Local backend file watcher. Inherits the minimatch advisories below. | See minimatch | Replaced by Node watch mode | — |
| proxy-addr | 2.0.7 | Transitive production | critical | Express uses it for proxy metadata. The repository leaves trust proxy disabled and has no IPv6 trust-subnet configuration. | 2.0.8 | Resolved to 2.0.8 | [GHSA-jqcg-44mw-7w3h](https://github.com/advisories/GHSA-jqcg-44mw-7w3h) |
| qs | 6.15.3 | Transitive production | moderate | Express parses request query parameters. Wallet code does not use qs directly or stringify untrusted arrays in comma mode. | 6.15.4 | Resolved to 6.16.3 | [GHSA-x5fp-wj9c-mxmx](https://github.com/advisories/GHSA-x5fp-wj9c-mxmx) |
| qs | 6.15.3 | Transitive production | moderate | Express parses request query parameters. Wallet code does not use qs directly or stringify untrusted arrays in comma mode. | 6.16.0 | Resolved to 6.16.3 | [GHSA-4mjr-xmp4-gh2g](https://github.com/advisories/GHSA-4mjr-xmp4-gh2g) |
| qs | 6.15.3 | Transitive production | moderate | Express parses request query parameters. Wallet code does not use qs directly or stringify untrusted arrays in comma mode. | 6.16.1 | Resolved to 6.16.3 | [GHSA-6pq8-jhm2-2vcw](https://github.com/advisories/GHSA-6pq8-jhm2-2vcw) |

## Frontend

| Dependency | Baseline | Scope | Severity | My Wallet applicability | First patch | Remediation | Advisory |
| --- | --- | --- | --- | --- | --- | --- | --- |
| axios | 1.19.0 | Direct production | moderate | The shared Axios instance uses the default browser adapter; no fetch adapter opt-in is present. | 1.20.0 | Resolved to 1.22.0 | [GHSA-vh66-26gq-q6x8](https://github.com/advisories/GHSA-vh66-26gq-q6x8) |
| axios | 1.19.0 | Direct production | moderate | Browser Axios uses the shared instance. Exploitability would also require a prototype pollution source. | 1.20.0 | Resolved to 1.22.0 | [GHSA-9fr6-4gfg-395g](https://github.com/advisories/GHSA-9fr6-4gfg-395g) |
| axios | 1.19.0 | Direct production | high | Node-only path. Wallet Axios runs in the browser. | 1.20.0 | Resolved to 1.22.0 | [GHSA-c29m-xwm3-cm6r](https://github.com/advisories/GHSA-c29m-xwm3-cm6r) |
| axios | 1.19.0 | Direct production | high | Node-only path. Wallet Axios runs in the browser. | 1.20.0 | Resolved to 1.22.0 | [GHSA-mghh-pgcx-3jjj](https://github.com/advisories/GHSA-mghh-pgcx-3jjj) |
| axios | 1.19.0 | Direct production | high | Wallet API calls use JSON or trusted request configuration; arbitrary Axios form options are not user-configurable. | 1.20.0 | Resolved to 1.22.0 | [GHSA-x97p-jq2g-jp4f](https://github.com/advisories/GHSA-x97p-jq2g-jp4f) |
| axios | 1.19.0 | Direct production | high | Node-only path. Wallet Axios runs in the browser. | 1.20.0 | Resolved to 1.22.0 | [GHSA-3pq3-5fj3-cg6v](https://github.com/advisories/GHSA-3pq3-5fj3-cg6v) |
| axios | 1.19.0 | Direct production | high | Node-only path. Wallet Axios runs in the browser. | 1.20.0 | Resolved to 1.22.0 | [GHSA-542g-h47m-68v8](https://github.com/advisories/GHSA-542g-h47m-68v8) |
| axios | 1.19.0 | Direct production | moderate | Shared Axios config and interceptors run in the browser; no separate pollution source was established. | 1.20.0 | Resolved to 1.22.0 | [GHSA-j8rh-479h-cp32](https://github.com/advisories/GHSA-j8rh-479h-cp32) |
| axios | 1.19.0 | Direct production | moderate | The app uses the default browser adapter without overriding FormData header extraction. | 1.20.0 | Resolved to 1.22.0 | [GHSA-4hqw-qxg8-jxx2](https://github.com/advisories/GHSA-4hqw-qxg8-jxx2) |
| axios | 1.19.0 | Direct production | high | Node-only path. Wallet Axios runs in the browser. | 1.20.0 | Resolved to 1.22.0 | [GHSA-m8m8-qj5v-23w3](https://github.com/advisories/GHSA-m8m8-qj5v-23w3) |
| axios | 1.19.0 | Direct production | moderate | Node-only path. Wallet Axios runs in the browser. | 1.20.0 | Resolved to 1.22.0 | [GHSA-44g4-m2mj-wpvx](https://github.com/advisories/GHSA-44g4-m2mj-wpvx) |
| axios | 1.19.0 | Direct production | high | Fetch adapter path. Wallet uses the browser default adapter. | 1.20.0 | Resolved to 1.22.0 | [GHSA-r4gj-5m52-g5wh](https://github.com/advisories/GHSA-r4gj-5m52-g5wh) |
| brace-expansion | 1.1.18 | Transitive development | moderate | This instance ran in the development toolchain rather than through a wallet request. | 1.1.21 | Resolved to 1.1.22 | [GHSA-q2hr-2g5m-vwhr](https://github.com/advisories/GHSA-q2hr-2g5m-vwhr) |
| brace-expansion | 1.1.18 | Transitive development | high | This instance ran in the development toolchain rather than through a wallet request. | 1.1.20 | Resolved to 1.1.22 | [GHSA-qhr7-859c-m2p7](https://github.com/advisories/GHSA-qhr7-859c-m2p7) |
| brace-expansion | 1.1.18 | Transitive development | high | This instance ran in the development toolchain rather than through a wallet request. | 1.1.19 | Resolved to 1.1.22 | [GHSA-6j4f-fj2g-mc7p](https://github.com/advisories/GHSA-6j4f-fj2g-mc7p) |
| cross-spawn | 7.0.6 | Transitive development | critical | Windows developers run this dependency through frontend development tools. The production browser bundle does not execute OS commands. | 7.1.0 | Resolved to 7.1.2 | [GHSA-ghv9-86vm-4v8m](https://github.com/advisories/GHSA-ghv9-86vm-4v8m) |
| cross-spawn | 7.0.6 | Transitive development | high | Windows developers run this dependency through frontend development tools. The production browser bundle does not execute OS commands. | 7.1.0 | Resolved to 7.1.2 | [GHSA-m6qr-m48x-3xhh](https://github.com/advisories/GHSA-m6qr-m48x-3xhh) |
| cross-spawn | 7.0.6 | Transitive development | high | Windows developers run this dependency through frontend development tools. The production browser bundle does not execute OS commands. | 7.1.1 | Resolved to 7.1.2 | [GHSA-w3gc-668g-rf8f](https://github.com/advisories/GHSA-w3gc-668g-rf8f) |
| follow-redirects | 1.16.0 | Transitive production | high | This is a dependency of the Node Axios adapter. The shipped wallet frontend uses browser networking. | 1.16.1 | Resolved to 1.16.3 | [GHSA-q3jh-wrc6-jgq8](https://github.com/advisories/GHSA-q3jh-wrc6-jgq8) |
| follow-redirects | 1.16.0 | Transitive production | high | This is a dependency of the Node Axios adapter. The shipped wallet frontend uses browser networking. | 1.16.1 | Resolved to 1.16.3 | [GHSA-8r9p-f939-6h3c](https://github.com/advisories/GHSA-8r9p-f939-6h3c) |
| follow-redirects | 1.16.0 | Transitive production | high | This is a dependency of the Node Axios adapter. The shipped wallet frontend uses browser networking. | 1.16.2 | Resolved to 1.16.3 | [GHSA-mrwp-f3q8-3g9p](https://github.com/advisories/GHSA-mrwp-f3q8-3g9p) |
| js-yaml | 4.3.1 | Transitive development | high | Used by lint tooling. Wallet uploads and API requests are not parsed as YAML. | 4.3.2 | Resolved to 4.3.3 | [GHSA-2883-xcg3-v3hh](https://github.com/advisories/GHSA-2883-xcg3-v3hh) |
| nanoid | 3.3.16 | Transitive development | high | Resolved by build tooling. The wallet does not take generator sizes from users. | 3.3.18 | Resolved to 3.3.20 | [GHSA-2v37-7h3g-55p8](https://github.com/advisories/GHSA-2v37-7h3g-55p8) |
| postcss-selector-parser | 6.1.4 | Transitive development | moderate | Used while building Tailwind styles. The wallet does not compile user-supplied selectors. | 6.1.5 | Resolved to 6.1.6 | [GHSA-rj75-hqrm-r3gf](https://github.com/advisories/GHSA-rj75-hqrm-r3gf) |
| react-router | 6.30.4 | Transitive production | moderate | Links and navigation in the wallet use internal destinations rather than caller-supplied redirect URLs. | 7.18.0 | Resolved to 7.18.7 | [GHSA-wrjc-x8rr-h8h6](https://github.com/advisories/GHSA-wrjc-x8rr-h8h6) |
| react-router | 6.30.4 | Transitive production | moderate | The frontend renders in the browser, without server-side hydration of serialized router errors. | 7.18.0 | Resolved to 7.18.7 | [GHSA-337j-9hxr-rhxg](https://github.com/advisories/GHSA-337j-9hxr-rhxg) |
| react-router | 6.30.4 | Transitive production | moderate | The wallet has no data-router redirect handlers that accept arbitrary redirect targets. | 7.18.3 | Resolved to 7.18.7 | [GHSA-7m2v-44vx-v55w](https://github.com/advisories/GHSA-7m2v-44vx-v55w) |
| react-router | 6.30.4 | Transitive production | high | BrowserRouter does match untrusted browser URLs, so the browser route-matching path is relevant. | 7.18.3 | Resolved to 7.18.7 | [GHSA-x8j4-g9rr-8j87](https://github.com/advisories/GHSA-x8j4-g9rr-8j87) |
| react-router-dom | 6.30.4 | Direct production | moderate | React Router DOM is used in the browser. Reviewed links and navigation pass internal routes. | 6.30.6 | Resolved to 7.18.7 | [GHSA-jjmj-jmhj-qwj2](https://github.com/advisories/GHSA-jjmj-jmhj-qwj2) |
| source-map-js | 1.2.1 | Transitive development | high | Used for development and build sourcemaps. The wallet does not accept source maps from users. | 1.2.2 | Resolved to 1.3.0 | [GHSA-68fv-2mgg-jv7q](https://github.com/advisories/GHSA-68fv-2mgg-jv7q) |
| vite | 6.4.3 | Direct development | moderate | The Vite dev server handles local development. The production build is shipped as static files. | 6.4.4 | Resolved to 6.4.6 | [GHSA-698v-4r3x-3vcv](https://github.com/advisories/GHSA-698v-4r3x-3vcv) |
| vite | 6.4.3 | Direct development | moderate | The Vite dev server handles local development. The production build is shipped as static files. | 6.4.4 | Resolved to 6.4.6 | [GHSA-r825-w8mm-5pxw](https://github.com/advisories/GHSA-r825-w8mm-5pxw) |
| vite | 6.4.3 | Direct development | high | The Vite dev server handles local development. The production build is shipped as static files. | 6.4.4 | Resolved to 6.4.6 | [GHSA-587h-7wmj-h5pm](https://github.com/advisories/GHSA-587h-7wmj-h5pm) |
| vite | 6.4.3 | Direct development | low | The dev server uses the standard React plugin without custom server middleware. | 6.4.4 | Resolved to 6.4.6 | [GHSA-9jrq-w75r-8gcw](https://github.com/advisories/GHSA-9jrq-w75r-8gcw) |
| vite | 6.4.3 | Direct development | moderate | The Vite dev server handles local development. The production build is shipped as static files. | 6.4.4 | Resolved to 6.4.6 | [GHSA-rq7h-c2jc-7f22](https://github.com/advisories/GHSA-rq7h-c2jc-7f22) |

## Remaining findings

npm audit reported zero remaining findings in both the full and production-only audits for both applications.

The authentication routes reject non-string email filters and use the stored account email for reset mail. The locally verified MongoDB connection used a non-SRV URI. SMTP message construction was tested locally without delivering mail. Physical Android testing remains paused.
