# akemisub-ci-lab

Temporary repo that runs the AkemiSub browser tests on GitHub-hosted runners.
It holds the built packages (`dist/` only), the test harness and its fixtures.

- `ci/setup.sh <browser>` installs packages and the browser.
- `ci/test.sh <browser> [browser|sync]` runs one vitest project. Browsers: chromium, msedge, firefox, webkit, safari.
- `ci/matrix.sh [only] [with-macos15]` prints the job matrix. Run the workflow by hand with `only` (a label such as macos-26-safari) to rerun one job, or with `macos15` to add macos-15 Safari, which is off by default.
- On Safari, `ci/test.sh` first checks whether a page canvas can be read back. If not, it skips the files that only fail on canvas reads (the list is in the script).
- `.github/workflows/tests.yml` runs the matrix and uploads `test-suite/results` (JUnit files and the tier probe JSON) per job.

Locally: `pnpm install --frozen-lockfile`, `bash ci/setup.sh chromium`, `bash ci/test.sh chromium`.
