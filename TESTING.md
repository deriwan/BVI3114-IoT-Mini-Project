# System Testing and Performance

**Snapshot:** 24 December 2026 (Asia/Kuala_Lumpur). Results below distinguish observed evidence from planned tests. Source: Sensor_Monitoring spreadsheet (Sheet1, Forecasts, Forecast_History, AI_Usage and AI_Insights) and previously recorded ESP32 Serial Monitor observations.

## 1. Integration and reliability

| Test | Observed result | Status |
|---|---|---|
| Sensor logging and Wi-Fi upload | Latest reading in the snapshot: 22:53:16, 30.4 °C and 42% RH. | Demonstrated |
| Sampling interval | Recent successive sensor readings approximately 10 minutes apart. | Demonstrated |
| Offline buffering and reconnection | Operator reported successful queued-reading recovery after reconnecting Wi-Fi. Save a before/after Serial Monitor trace for quantitative verification. | Reported successful |
| System health diagnostics | Earlier Serial Monitor showed free heap, queue count, storage, Wi-Fi, NTP, sensor status and watchdog enabled. | Demonstrated in prior log |
| 24-hour forecast | 24 hourly forecast rows, from 23:53 on 24 Dec to 22:53 on 25 Dec. | Demonstrated |
| AI integration | Insight, daily and weekly report types appear in the API usage log. | Demonstrated |
| DHT failure, power consumption and calibration | No controlled measurement or calibration evidence available for this snapshot. | Pending |

## 2. Forecast accuracy (first-hour predictions)

The forecast history includes older PBL records; those are excluded from the following mini-project evaluation. Use only actual readings matched within five minutes of the forecast timestamp and exclude unexpired forecasts and duplicates.

| Metric | Temperature | Relative humidity |
|---|---:|---:|
| Forecast | 31.65 °C | 43.04% RH |
| Matched actual reading | 30.40 °C | 42.00% RH |
| Absolute error | 1.25 °C | 1.04 percentage points |
| Approximate 90% prediction band | 30.87–32.42 °C | 41.01–45.07% RH |
| Actual within band? | No | Yes |

Forecast target: 24 Dec 2026, 22:48:40; matched reading: 22:53:16 (4.6 minutes after target). Only one mini-project forecast in the snapshot had a matched actual value. A single pair is not sufficient to establish overall forecasting accuracy or empirical interval coverage. Two records shared the same target time; exclude duplicates before calculating aggregate error.

For extended testing, record the sample count and calculate MAE = sum of absolute errors / number of matched forecasts, separately for temperature and humidity. Compare 1 h, 6 h and 24 h horizons using saved forecasts and later matched observations; do not recompute historical predictions from future measurements. The current history tab only records first-hour forecasts, so 6 h and 24 h accuracy remain unverified.

## 3. GroqCloud API performance

Model: openai/gpt-oss-20b. Analysis of the 13 logged requests on 24 Dec 2026 (including manual/report tests):

| Metric | Result |
|---|---:|
| HTTP 200 responses | 13 / 13 (100% of logged requests) |
| Insight / daily / weekly | 6 / 4 / 3 |
| Mean response latency | 410 ms |
| Minimum / maximum latency | 211 / 601 ms |
| Mean tokens per request | 898 |
| Total tokens | 11,677 |
| Minimum / maximum tokens | 704 / 1,031 |

These are observed log results, not a guaranteed service availability or cost measurement. The dataset contains only logged requests; connection failures that were not logged cannot be counted.

## 4. AI summary accuracy

Sample insight generated at 21:29 on 24 Dec 2026:

- Reported 31 °C and 44% RH: matches the sensor record at 20:51:45.
- Reported 20.14% coverage: matches 29 / 144 expected readings.
- Identified stale reading: correct; the referenced reading was approximately 37 minutes old at report time, above the 20-minute threshold.
- Wording issue: the summary began with “Current” despite a stale reading. The latest observation should be explicitly labelled as historical, not current conditions.
- Forecast and trend statements cannot be fully verified without the exact archived JSON payload used for that report. Future tests should capture the payload and compare each numeric claim with the output.

## 5. Remaining controlled tests

| Test | Pass criterion |
|---|---|
| AI API unavailable / rate limit | A failed request does not interrupt data logging or forecast generation; retry/backoff works and a successful request can recover. Use an isolated mock or test script for HTTP 429 and 503 rather than intentionally exhausting production quota. |
| AI input with missing or stale readings | Output reports coverage and age correctly, avoids invented trends, does not label stale data as current. |
| Sensor failure | Invalid DHT readings are rejected and diagnostics indicate the fault; normal logging resumes after recovery. |
| Network outage and recovery | Queued count increases while offline; after reconnection, buffered readings upload without loss or duplicate timestamps. |
| Extended accuracy | Obtain multiple matched observations for each horizon, calculate MAE and interval coverage, and report data gaps. |
| Power and hardware checks | Record actual supply/current measurements and compare against a suitable reference sensor. |

No live production configuration was changed during this review. Update this document with screenshots and measured results as the remaining tests are completed.
