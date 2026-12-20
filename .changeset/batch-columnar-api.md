---
'@afahy/fluent-measures': minor
---

Add batch and zero-GC columnar parsing APIs: `parseMeasurements`, `parseMeasurementsColumnar`, `UNIT_CODES`, `TYPE_CODES`, and the `MeasurementColumns`, `UnitCode`, and `MeasurementTypeCode` types. Both batch functions validate `options` once per call and match `parseMeasurement` across all inputs, while `parseMeasurementsColumnar` writes ASCII fast-path values directly into `Float64Array` and `Uint8Array` columns without per-row object allocations.
