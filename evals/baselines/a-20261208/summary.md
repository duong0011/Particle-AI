# Baseline a-20261208: summary

Variant A, gpt-6.2-sol (medium), codex-cli 0.170.0, 12 cases × 2. Conditions: `baseline.json`.

Valid 24/24 · harness errors 0 · runs with tool calls 0 · median latency 45.9 s · median output tokens 1931 · case limits passed 12, failed 0 · runs with inspector findings 6

| run | split | valid | latency s | out tokens | tools | layers | peak alive | end s | limits | findings |
|---|---|---|---:|---:|---:|---:|---:|---:|---|---|
| fire-001-r1 | dev | yes | 62.8 | 2736 | 0 | 7 | 121 | 1.81667 | – | R1 trailing_embers |
| fire-001-r2 | dev | yes | 57.7 | 2357 | 0 | 6 | 84 | 1.76667 | – | – |
| fire-002-r1 | dev | yes | 32.2 | 1204 | 0 | 3 | 26 | 0.5 | maxAlive pass | – |
| fire-002-r2 | dev | yes | 29.7 | 1039 | 0 | 3 | 26 | 0.433333 | maxAlive pass | – |
| fire-003-r1 | holdout | yes | 57.3 | 2434 | 0 | 6 | 313 | 2.01667 | endSec pass | R1 lingering_smoke |
| fire-003-r2 | holdout | yes | 71.5 | 3167 | 0 | 8 | 322 | 2.06667 | endSec pass | – |
| fire-004-r1 | dev | yes | 52.8 | 2225 | 0 | 6 | 93 | 2.43333 | – | – |
| fire-004-r2 | dev | yes | 46.6 | 2038 | 0 | 5 | 83 | 2.03333 | – | – |
| fire-005-r1 | dev | yes | 35.4 | 1437 | 0 | 4 | 34 | 0.4 | endSec pass | – |
| fire-005-r2 | dev | yes | 36.9 | 1458 | 0 | 4 | 33 | 0.416667 | endSec pass | – |
| fire-006-r1 | holdout | yes | 45.2 | 1936 | 0 | 5 | 91 | 2.66667 | endSec pass | – |
| fire-006-r2 | holdout | yes | 45 | 1886 | 0 | 5 | 88 | 2.78333 | endSec pass | – |
| fire-007-r1 | dev | yes | 45 | 1909 | 0 | 5 | 91 | 0.916667 | – | – |
| fire-007-r2 | dev | yes | 50.8 | 2156 | 0 | 6 | 108 | 0.883333 | – | – |
| fire-008-r1 | dev | yes | 37.9 | 1557 | 0 | 4 | 40 | 0.833333 | maxAlive pass | – |
| fire-008-r2 | dev | yes | 37.6 | 1522 | 0 | 4 | 40 | 1.11667 | maxAlive pass | – |
| fire-009-r1 | holdout | yes | 45.9 | 1912 | 0 | 5 | 86 | 2.21667 | – | R1 rising_fireballs |
| fire-009-r2 | holdout | yes | 51.7 | 2251 | 0 | 6 | 106 | 2.7 | – | R1 flame_tongues |
| fire-010-r1 | dev | yes | 40 | 1583 | 0 | 4 | 34 | 1 | endSec pass | – |
| fire-010-r2 | dev | yes | 30.1 | 1098 | 0 | 3 | 21 | 1 | endSec pass | – |
| fire-011-r1 | holdout | yes | 46.1 | 1930 | 0 | 5 | 78 | 2.13333 | – | R1 light_brown_smoke |
| fire-011-r2 | holdout | yes | 45.9 | 1932 | 0 | 5 | 84 | 2.16667 | – | R1 rising_flames |
| fire-012-r1 | dev | yes | 54.2 | 2383 | 0 | 6 | 78 | 3.66667 | – | – |
| fire-012-r2 | dev | yes | 47.5 | 2061 | 0 | 5 | 62 | 4 | – | – |
