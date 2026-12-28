---
'@afahy/fluent-measures': patch
---

Record the tokenizer's short-input start indices when registering rewrite rules for typos, compact units and fraction glyphs, so inserting a rule above those entries cannot leave the skips pointing at the wrong patterns. Raise the Size Limit budgets from 4.8 kB to 4.9 kB for ESM and from 4.9 kB to 5.0 kB for CommonJS to fit the registration helper.
