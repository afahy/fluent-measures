---
'@afahy/fluent-measures': patch
---

Record the tokenizer's short-input start indices when registering rewrite rules for typos, compact units and fraction glyphs, so inserting a rule above those entries cannot leave the skips pointing at the wrong patterns.
