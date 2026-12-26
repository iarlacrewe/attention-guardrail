# Attention Guardrail

Review code and tests yourself and verify the installed extension in a real browser before handoff. Do not request Copilot reviews for this repository.

Before merge, run `scripts/chrome_release.py prepare` on the successful CI candidate using the dedicated local X profile. Review its private screenshots, then run `approve --screenshots-reviewed` to record `release/live-x` on the exact tested commit. Changes require a new candidate and live check. Never upload account screenshots, captured DOM or the browser profile. Main merges submit the tested artifact without rebuilding.
