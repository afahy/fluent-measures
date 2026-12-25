---
'@afahy/fluent-measures': patch
---

Reject missing values such as `N/A` and quoted entries such as `“180 cm”` before tokenizing them. This speeds up imports that contain these fields.
