# Baseline a2-20261209: summary

Variant A, gpt-6.2-sol (medium), codex-cli 0.170.0, 12 cases × 2. Conditions: `baseline.json`.

Valid 24/24 · harness errors 0 · runs with tool calls 0 · median latency 44.4 s · median output tokens 1888 · case limits passed 12, failed 0 · runs with inspector findings 7 · runs with static warnings 0

| run | split | valid | latency s | out tokens | tools | layers | peak alive | end s | limits | findings | warnings |
|---|---|---|---:|---:|---:|---:|---:|---:|---|---|---|
| fire-001-r1 | dev | yes | 54 | 2407 | 0 | 6 | 83 | 2.18333 | – | – | – |
| fire-001-r2 | dev | yes | 52.9 | 2361 | 0 | 6 | 109 | 2.18333 | – | – | – |
| fire-002-r1 | dev | yes | 27.2 | 1053 | 0 | 3 | 25 | 0.583333 | maxAlive pass | – | – |
| fire-002-r2 | dev | yes | 36.1 | 1537 | 0 | 4 | 30 | 0.533333 | maxAlive pass | – | – |
| fire-003-r1 | holdout | yes | 64.7 | 2828 | 0 | 7 | 258 | 2.01667 | endSec pass | R1 smoke_crown | – |
| fire-003-r2 | holdout | yes | 59.9 | 2692 | 0 | 7 | 232 | 2 | endSec pass | R1 falling_embers | – |
| fire-004-r1 | dev | yes | 42.8 | 1888 | 0 | 5 | 81 | 1.78333 | – | – | – |
| fire-004-r2 | dev | yes | 45.2 | 1931 | 0 | 5 | 109 | 2.51667 | – | R1 rising_flames | – |
| fire-005-r1 | dev | yes | 36 | 1422 | 0 | 4 | 31 | 0.45 | endSec pass | – | – |
| fire-005-r2 | dev | yes | 32.9 | 1332 | 0 | 4 | 38 | 0.483333 | endSec pass | – | – |
| fire-006-r1 | holdout | yes | 53.3 | 2321 | 0 | 6 | 85 | 3.01667 | endSec pass | R1 rising_flame | – |
| fire-006-r2 | holdout | yes | 44.4 | 1888 | 0 | 5 | 84 | 2.9 | endSec pass | – | – |
| fire-007-r1 | dev | yes | 46.4 | 1992 | 0 | 6 | 110 | 0.7 | – | – | – |
| fire-007-r2 | dev | yes | 44.9 | 1909 | 0 | 5 | 77 | 0.95 | – | R2 gold_flame_tongues | – |
| fire-008-r1 | dev | yes | 35.2 | 1459 | 0 | 4 | 40 | 1.23333 | maxAlive pass | – | – |
| fire-008-r2 | dev | yes | 36.2 | 1516 | 0 | 4 | 40 | 0.916667 | maxAlive pass | – | – |
| fire-009-r1 | holdout | yes | 53.5 | 2375 | 0 | 6 | 100 | 3.26667 | – | R1 rising_fire | – |
| fire-009-r2 | holdout | yes | 46.6 | 1964 | 0 | 5 | 95 | 2.38333 | – | – | – |
| fire-010-r1 | dev | yes | 27.3 | 1093 | 0 | 3 | 25 | 0.983333 | endSec pass | – | – |
| fire-010-r2 | dev | yes | 28.2 | 1128 | 0 | 3 | 25 | 0.966667 | endSec pass | – | – |
| fire-011-r1 | holdout | yes | 44.4 | 1883 | 0 | 5 | 80 | 2.58333 | – | – | – |
| fire-011-r2 | holdout | yes | 44.4 | 1894 | 0 | 5 | 77 | 2.08333 | – | R1 hot_fire_core | – |
| fire-012-r1 | dev | yes | 36.8 | 1565 | 0 | 4 | 70 | 3.71667 | – | – | – |
| fire-012-r2 | dev | yes | 36.7 | 1565 | 0 | 4 | 71 | 3.2 | – | – | – |
