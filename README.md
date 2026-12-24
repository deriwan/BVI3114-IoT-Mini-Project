# BVI3114 IoT Mini Project

IoT Temperature and Humidity Forecasting System with AI-Powered Analysis

This project monitors temperature and relative humidity using an ESP32 and a DHT11 sensor. It stores readings in Google Sheets, generates a 24-hour forecast using adaptive exponential moving average (EMA), and sends structured JSON summaries to GroqCloud for environmental analysis. Looker Studio is used for data visualization.

## System architecture

```mermaid
flowchart LR
    A[DHT11] --> B[ESP32]
    B --> C[LittleFS buffer]
    C -->|HTTPS JSON| D[Google Apps Script]
    D --> E[Google Sheets]
    E --> F[Adaptive EMA]
    F --> G[Forecasts and history]
    E --> H[JSON preprocessing]
    G --> H
    H --> I[GroqCloud AI]
    I --> J[AI insights and usage logs]
    E --> K[Looker Studio]
    G --> K
    J --> K
```

## Repository contents

- `Monitor/Monitor.ino` — ESP32 firmware: DHT11 sampling, NTP, Wi-Fi, LittleFS offline buffer, retry, watchdog, HTTPS JSON uploads.
- `Monitor/Reading.h` — timestamp, temperature and humidity structure for stored readings.
- `Monitor/Roots.h` — Google Trust Services public root CA certificates for TLS.
- `Code.gs` — Google Apps Script v2.3.1: authenticated data intake, validation, EMA forecasting, forecast history, JSON preprocessing, AI reports and API usage logging.

## Hardware and firmware setup

- ESP32 Dev Module, DHT11 connected to GPIO16, status pin GPIO2.
- Arduino IDE with ESP32 Arduino core 3.x, ArduinoJson and Adafruit DHT sensor library (and its dependencies).
- Use a flash partition scheme that provides LittleFS storage.
- Open `Monitor/Monitor.ino` with both header files in the same sketch directory.
- Set the Wi-Fi SSID/password, device token and deployed Apps Script web app URL locally.
- Upload the sketch and open Serial Monitor at 115200 baud. Readings are sampled every ten minutes. When uploads fail, stored readings can be retried.

## Google Sheets and Apps Script setup

1. Create a spreadsheet with a `Sheet1` tab. Set the first three headers to Timestamp, Temperature (°C), Humidity (%), with timestamps stored as dates and measurements as numbers.
2. Copy `Code.gs` into Apps Script and replace `YOUR_SPREADSHEET_ID` with the spreadsheet ID. Adjust the historical start date for a new deployment. Set the spreadsheet and Apps Script timezone to Asia/Kuala_Lumpur.
3. In Project Settings → Script Properties, set `DEVICE_TOKEN` (matching the firmware), `GROQ_API_KEY` and optionally `GROQ_MODEL`. The code defaults to `openai/gpt-oss-20b`.
4. Run `testSpreadsheetConnection`, then deploy the script as a web app with the access required by the ESP32 and configure its /exec URL in the firmware. Keep the device token private.
5. Run `generateForecasts` manually first; create a time-driven trigger for this function at the required sampling/reporting interval.
6. Run `previewJSON` and `testGroq` to test JSON preparation and the AI connection. Run `installAI` once to create the hourly AI scheduler.

The script creates output tabs as needed: `Forecasts`, `Forecast_History`, `AI_Insights`, and `AI_Usage`.

## Forecasting and AI

EMA updates the smoothed value using the latest reading and the previous EMA. The code selects temperature and humidity alpha values separately by minimizing recent one-step absolute prediction errors. The forecast contains 24 hourly points based on the current smoothed value. This is a constant-level EMA projection, not a seasonal or trend model.

The empirical 90% prediction bands use matched historical forecast errors where enough observations exist. They are approximate, not guaranteed confidence limits. Forecast history records first-hour forecasts and matches actual readings within five minutes to calculate absolute error.

The AI receives structured, compact JSON rather than spreadsheet tables. It summarizes available observations, data coverage, stale readings and supplied EMA forecasts; it does not replace the numerical forecasting algorithm. The hourly scheduler checks pending three-hour insights, daily reports (after 7 AM) and weekly reports (Monday after 8 AM), with at most one pending job attempted per run.

## Verification checklist

- [ ] ESP32 readings arrive in Sheet1.
- [ ] Disconnected readings are retained and uploaded after reconnection.
- [ ] Forecasts contains 24 hourly rows; Forecast_History receives new first-hour forecasts.
- [ ] Compare actual readings and forecasts using temperature and humidity absolute errors.
- [ ] previewJSON shows coverage, timestamps and forecast values.
- [ ] testGroq and report generation return valid output and log token usage.
- [ ] Check behavior when the AI API is unavailable or rate limited.
- [ ] Verify Looker Studio's data sources and dashboard filtering.

## Security

The repository version intentionally uses placeholders for deployment-specific credentials and identifiers. Never commit a real Wi-Fi password, device token, Groq API key or configured Apps Script URL. Keep script credentials in Script Properties and local firmware configuration private.

This is the Mini Project version, separate from the earlier PBL implementation.
