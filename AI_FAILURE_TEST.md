# AI API Failure Testing

**Date:** 24 December 2026  
**Method:** Isolated Node.js test harness using the actual Apps Script source (`Code.gs`). The script replaces Apps Script services with in-memory test doubles, including a simulated clock, spreadsheet, script properties, lock, logger and GroqCloud HTTP responses. The sample sensor data and response content are synthetic. No production API calls, data changes, or trigger changes were made.

## Run the test

From the repository root, with Node.js installed:

```bash
node ai-api-failure.test.cjs
```

## Results

| Test scenario | Verified behavior | Result |
|---|---|---|
| Missing API key | Reject before sending a request | PASS |
| HTTP 401 | Log error and do not store an insight | PASS |
| HTTP 429 | Set a 15-minute cooldown; immediate retry issues no additional request | PASS |
| HTTP 503 | Set a 15-minute cooldown; successful request after cooldown restores insight logging | PASS |
| Connection exception | Log HTTP status 0 and raise connection error | PASS |
| Malformed response JSON | Log HTTP response status, reject invalid JSON | PASS |
| HTTP 200 with empty AI content | Reject empty content and do not store an insight | PASS |
| Sensor logging during AI failure | Authenticated batch accepted; 24 forecast rows and history generated without another AI call | PASS |
| Scheduled report failure and retry | Failed report remains pending; next simulated hourly tick retries and marks it complete after success | PASS |

**Total: 9/9 simulated tests passed.**

## Interpretation and limitations

The test results demonstrate error-handling behavior of the current Apps Script logic under controlled simulated responses. They are not measurements of GroqCloud service uptime or end-to-end hardware behavior. The spreadsheet double stores formulas but does not evaluate them; production Google Sheets, Apps Script runtime, real network outages and physical ESP32 behavior require separate integration testing.

The usage log records HTTP status, not a separate semantic-success flag. For example, HTTP 200 with malformed JSON or empty content is logged as 200 even when analysis fails. Therefore, an HTTP-200 rate is not necessarily a valid-summary success rate. A future improvement is to log explicit analysis success/failure and an error category.

The live Groq API should not be deliberately overloaded to trigger rate limits. The controlled mock approach verifies backoff and recovery without consuming Groq tokens or disrupting the running mini project.
