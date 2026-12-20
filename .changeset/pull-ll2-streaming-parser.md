---
'@afahy/fluent-measures': patch
---

Speed up fallback parsing by fusing the flat-trie scanner and parser into a zero-copy pull-based LL(2) streaming state machine with lightweight cursor checkpoints instead of buffered token lanes. Results are unchanged.
