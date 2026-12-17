# akemisub-ci-lab

Temporary repo that runs the AkemiSub browser tests on GitHub-hosted runners.
It holds the built packages (`dist/` only), the test harness and its fixtures.

- `ci/setup.sh <browser>` installs packages and the browser.
- `ci/test.sh <browser> [browser|sync]` runs one vitest project. Browsers: chromium, msedge, firefox, webkit, safari.
- `.github/workflows/tests.yml` runs the matrix and uploads `test-suite/results` (JUnit files and the tier probe JSON) per job.

Locally: `pnpm install --frozen-lockfile`, `bash ci/setup.sh chromium`, `bash ci/test.sh chromium`.
