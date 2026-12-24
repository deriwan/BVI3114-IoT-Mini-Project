// =====================================================
// BVI3114 MINI PROJECT
// IoT Temperature and Humidity Forecasting System
// Google Apps Script V2.3.1
// AI Provider: GroqCloud
// =====================================================


// =====================================================
// 1. SYSTEM CONFIGURATION
// =====================================================

const ID =
  "YOUR_SPREADSHEET_ID";

const TZ = "Asia/Kuala_Lumpur";

const START = Date.parse(
  "2026-11-13T23:40:42+08:00"
);

const H = 3600000;

const SENSOR_SHEET = "Sheet1";

const FORECAST_SHEET = "Forecasts";

const AI_SHEET = "AI_Insights";

const USAGE_SHEET = "AI_Usage";

const MAX_BATCH = 20;

const FORECAST_HOURS = 24;

const ALPHA_OPTIONS = [
  0.02,
  0.05,
  0.1,
  0.2,
  0.4,
  0.6,
  0.8
];


// =====================================================
// 2. SPREADSHEET CONNECTION
// =====================================================

function book() {

  return SpreadsheetApp.openById(ID);
}


// =====================================================
// 3. SCRIPT PROPERTIES
// =====================================================

function props() {

  return PropertiesService.getScriptProperties();
}


// =====================================================
// 4. JSON RESPONSE GENERATOR
// =====================================================

function json(data) {

  return ContentService.createTextOutput(
    JSON.stringify(data)
  ).setMimeType(
    ContentService.MimeType.JSON
  );
}


// =====================================================
// 5. WEB APPLICATION STATUS
// =====================================================

function doGet() {

  return json({

    status: "online",

    version: "2.3.1",

    timezone: TZ,

    system: "ESP32 DHT11 AI Forecasting System",

    server_time: stamp(new Date())

  });
}


// =====================================================
// 6. CONCURRENT ACCESS PROTECTION
// =====================================================

function locked(fn) {

  const lock = LockService.getScriptLock();

  lock.waitLock(15000);

  try {

    const result = fn();

    SpreadsheetApp.flush();

    return result;

  } finally {

    lock.releaseLock();
  }
}


// =====================================================
// 7. RECEIVE SENSOR DATA FROM ESP32
// =====================================================

function doPost(e) {

  try {

    if (!e || !e.postData || !e.postData.contents) {

      throw new Error("No data received");
    }

    const payload = JSON.parse(
      e.postData.contents
    );

    // Retrieve device authentication token

    const key = props().getProperty(
      "DEVICE_TOKEN"
    );

    // Verify ESP32 authentication

    if (!key || payload.token !== key) {

      throw new Error("Unauthorized device");
    }

    return json(

      locked(function() {

        const sheet = book().getSheetByName(
          SENSOR_SHEET
        );

        if (!sheet) {

          throw new Error("Sheet1 not found");
        }

        const lastRow = sheet.getLastRow();

        if (lastRow < 1) {

          throw new Error("Missing column headers");
        }

        // Read existing sensor records

        const oldData = lastRow > 1
          ? sheet.getRange(
              2,
              1,
              lastRow - 1,
              3
            ).getValues()
          : [];

        // Validate incoming batch

        const rows = validateBatch(

          payload.readings,

          oldData,

          Date.now()
        );

        // Store only new sensor records

        if (rows.length > 0) {

          const requiredRows =
            lastRow + rows.length;

          const availableRows =
            sheet.getMaxRows();

          if (requiredRows > availableRows) {

            sheet.insertRowsAfter(

              availableRows,

              requiredRows - availableRows
            );
          }

          // Store timestamp, temperature and humidity
          // Formatting is managed by Google Sheets

          sheet.getRange(

            lastRow + 1,

            1,

            rows.length,

            3

          ).setValues(rows);
        }

        // Return acknowledgement to ESP32

        return {

          status: "success",

          confirmed: payload.readings.length,

          saved: rows.length,

          first: payload.readings[0].timestamp,

          last: payload.readings[
            payload.readings.length - 1
          ].timestamp,

          timestamp_source: "ESP32_NTP"

        };

      })
    );

  } catch (error) {

    Logger.log("POST ERROR: " + error.toString());

    return json({

      status: "error",

      message: String(error).slice(0, 150)

    });
  }
}


// =====================================================
// 8. BATCH VALIDATION AND DUPLICATE PREVENTION
// =====================================================

function validateBatch(batch, oldData, now) {

  if (
    !Array.isArray(batch) ||
    batch.length === 0 ||
    batch.length > MAX_BATCH
  ) {

    throw new Error("Invalid batch size");
  }

  const seen = new Map();

  const output = [];

  // Register previously stored timestamps

  for (const row of oldData) {

    if (row[0] instanceof Date) {

      const timestamp = Math.floor(
        row[0].getTime() / 1000
      );

      seen.set(timestamp, row);
    }
  }

  // Validate every incoming reading

  for (const reading of batch) {

    const timestamp = reading.timestamp;

    const temperature = reading.temperature;

    const humidity = reading.humidity;

    // Validate Unix timestamp

    if (

      !Number.isInteger(timestamp) ||

      timestamp < 1704067200 ||

      timestamp * 1000 > now + 300000

    ) {

      throw new Error("Invalid timestamp");
    }

    // Validate temperature

    if (

      !Number.isFinite(temperature) ||

      temperature < 0 ||

      temperature > 50

    ) {

      throw new Error("Invalid temperature");
    }

    // Validate humidity

    if (

      !Number.isFinite(humidity) ||

      humidity < 0 ||

      humidity > 100

    ) {

      throw new Error("Invalid humidity");
    }

    // Prevent duplicate records

    const previous = seen.get(timestamp);

    if (previous) {

      if (

        previous[1] !== temperature ||

        previous[2] !== humidity

      ) {

        throw new Error(
          "Timestamp conflict: " + timestamp
        );
      }

      continue;
    }

    const newRow = [

      new Date(timestamp * 1000),

      temperature,

      humidity

    ];

    seen.set(timestamp, newRow);

    output.push(newRow);
  }

  // Sort readings chronologically

  return output.sort(function(a, b) {

    return a[0] - b[0];
  });
}


// =====================================================
// 9. HISTORICAL DATA PROCESSING
// =====================================================

function data() {

  const sheet = book().getSheetByName(
    SENSOR_SHEET
  );

  if (!sheet) {

    throw new Error("Sheet1 not found");
  }

  const lastRow = sheet.getLastRow();

  if (lastRow < 2) {

    throw new Error("No historical readings");
  }

  const rawData = sheet.getRange(

    2,

    1,

    lastRow - 1,

    3

  ).getValues();

  const now = Date.now();

  const rows = rawData.filter(function(row) {

    const timestamp = row[0];

    const temperature = row[1];

    const humidity = row[2];

    return (

      timestamp instanceof Date &&

      timestamp.getTime() >= START &&

      timestamp.getTime() <= now &&

      Number.isFinite(temperature) &&

      temperature >= 0 &&

      temperature <= 50 &&

      Number.isFinite(humidity) &&

      humidity >= 0 &&

      humidity <= 100

    );
  });

  if (rows.length < 2) {

    throw new Error(
      "Insufficient valid historical readings"
    );
  }

  rows.sort(function(a, b) {

    return a[0] - b[0];
  });

  return rows;
}


// =====================================================
// 10. ADAPTIVE EMA MODEL
// =====================================================

function model(rows, column) {

  let best = null;

  // Evaluate different smoothing factors

  for (const alpha of ALPHA_OPTIONS) {

    let ema = rows[0][column];

    let loss = 0;

    const path = [ema];

    for (let i = 1; i < rows.length; i++) {

      const actual = rows[i][column];

      // Evaluate recent one-step prediction errors

      if (i >= rows.length - 144) {

        loss += Math.abs(actual - ema);
      }

      // Exponential Moving Average formula

      ema = alpha * actual +
            (1 - alpha) * ema;

      path.push(ema);
    }

    // Select alpha with the lowest prediction error

    if (!best || loss < best.loss) {

      best = {

        alpha: alpha,

        loss: loss,

        v: ema,

        path: path

      };
    }
  }

  return best;
}


// =====================================================
// 11. MULTI-HORIZON FORECASTING
// =====================================================

function forecast(rows) {

  const models = [

    model(rows, 1),

    model(rows, 2)

  ];

  const output = [];

  // Generate predictions for the next 24 hours

  for (
    let hour = 1;
    hour <= FORECAST_HOURS;
    hour++
  ) {

    const errors = [[], []];

    let j = 1;

    // Evaluate up to 1008 historical forecast origins

    const startIndex = Math.max(

      0,

      rows.length - 1008
    );

    for (
      let i = startIndex;
      i < rows.length;
      i++
    ) {

      const target =

        rows[i][0].getTime() + hour * H;

      j = Math.max(j, i + 1);

      while (

        j + 1 < rows.length &&

        rows[j + 1][0].getTime() <= target

      ) {

        j++;
      }

      let nearest = j;

      // Find nearest actual sensor reading

      if (

        j + 1 < rows.length &&

        Math.abs(
          rows[j + 1][0].getTime() - target
        ) <

        Math.abs(
          rows[j][0].getTime() - target
        )

      ) {

        nearest++;
      }

      // Skip missing observations

      if (nearest >= rows.length) {

        continue;
      }

      // Maximum matching tolerance: 5 minutes

      if (

        Math.abs(
          rows[nearest][0].getTime() - target
        ) > 300000

      ) {

        continue;
      }

      // Calculate historical absolute errors

      models.forEach(function(currentModel, k) {

        const actual = rows[nearest][k + 1];

        const predicted = currentModel.path[i];

        errors[k].push(

          Math.abs(actual - predicted)

        );
      });
    }

    const latestTimestamp =

      rows[rows.length - 1][0].getTime();

    const forecastTime = new Date(

      latestTimestamp + hour * H
    );

    const forecastRow = [

      forecastTime,

      models[0].v,

      models[1].v

    ];

    // Calculate empirical 90% prediction intervals

    models.forEach(function(currentModel, k) {

      const sortedErrors = errors[k].sort(

        function(a, b) {

          return a - b;
        }
      );

      // Require at least 30 matched observations

      if (sortedErrors.length < 30) {

        forecastRow.push("", "");

        return;
      }

      const percentileIndex = Math.ceil(

        0.90 * sortedErrors.length

      ) - 1;

      const margin =

        sortedErrors[percentileIndex];

      const maximum = k === 0 ? 50 : 100;

      const upperBound = Math.min(

        maximum,

        currentModel.v + margin
      );

      const lowerBound = Math.max(

        0,

        currentModel.v - margin
      );

      forecastRow.push(

        upperBound,

        lowerBound
      );
    });

    output.push(forecastRow);
  }

  return {

    out: output,

    alpha: [

      models[0].alpha,

      models[1].alpha

    ]

  };
}


// =====================================================
// 12. AUTOMATIC SHEET CREATION
// =====================================================

function tab(name, headers) {

  const ss = book();

  let sheet = ss.getSheetByName(name);

  if (!sheet) {

    sheet = ss.insertSheet(name);
  }

  if (sheet.getLastRow() === 0) {

    sheet.appendRow(headers);
  }

  return sheet;
}


// =====================================================
// 13. GENERATE AND STORE FORECASTS
// =====================================================

function generateForecasts() {

  const rows = data();

  const result = forecast(rows);

  locked(function() {

    const sheet = tab(
      FORECAST_SHEET,
      [
        "Timestamp",
        "Forecasted Temperature (°C)",
        "Forecasted Humidity (%)",
        "Temperature Upper Bound",
        "Temperature Lower Bound",
        "Humidity Upper Bound",
        "Humidity Lower Bound"
      ]
    );

    // Update the latest 24-hour forecasts
    sheet.getRange(
      2, 1, result.out.length, 7
    ).setValues(result.out);

    // Save the first-hour forecast for historical comparison
    appendMiniForecastHistory(result.out[0]);

  });

  Logger.log("Historical records: " + rows.length);
  Logger.log("Temperature alpha: " + result.alpha[0]);
  Logger.log("Humidity alpha: " + result.alpha[1]);
  Logger.log("Forecasted temperature: " + result.out[0][1]);
  Logger.log("Forecasted humidity: " + result.out[0][2]);
  Logger.log("24-hour forecast generated successfully");
}

// =====================================================
// FORECAST HISTORY AND ERROR CALCULATION
// =====================================================

function appendMiniForecastHistory(firstForecast) {

  const sheet = tab(
    "Forecast_History",
    [
      "Generated At",
      "Forecast Timestamp",
      "Forecasted Temperature (°C)",
      "Forecasted Humidity (%)",
      "Temperature Upper Bound",
      "Temperature Lower Bound",
      "Humidity Upper Bound",
      "Humidity Lower Bound",
      "Actual Temperature (°C)",
      "Actual Humidity (%)",
      "Temperature Absolute Error",
      "Humidity Absolute Error"
    ]
  );

  const generatedAt = new Date();
  const forecastTime = firstForecast[0];

  // Do not record expired forecasts
  if (forecastTime <= generatedAt) {
    Logger.log("Expired forecast skipped.");
    return;
  }

  const lastRow = sheet.getLastRow();

  // Prevent duplicate forecast records
  if (lastRow > 1) {

    const previousTime = sheet
      .getRange(lastRow, 2)
      .getValue();

    if (previousTime instanceof Date &&
        previousTime >= forecastTime) {

      Logger.log("Duplicate forecast skipped.");
      return;
    }
  }

  const r = lastRow + 1;

  // Create an additional row if required
  if (r > sheet.getMaxRows()) {
    sheet.insertRowsAfter(sheet.getMaxRows(), 1);
  }

  // Find the nearest actual reading within five minutes
  function actual(column) {

    const valid =
      "ISNUMBER(Sheet1!$A$2:$A)," +
      "ISNUMBER(Sheet1!$B$2:$B)," +
      "ISNUMBER(Sheet1!$C$2:$C)";

    return '=IF(B' + r + '="","",IF(B' + r +
      '>NOW(),"",IFERROR(LET(t,FILTER(Sheet1!$A$2:$A,' +
      valid + '),v,FILTER(Sheet1!$' + column +
      '$2:$' + column + ',' + valid +
      '),d,ARRAYFORMULA(ABS(t-B' + r +
      ')),IF(MIN(d)<=5/1440,INDEX(v,MATCH(MIN(d),d,0)),"")),"")))';
  }

  // Store forecast values and absolute error formulas
  sheet.getRange(r, 1, 1, 12).setValues([[

    generatedAt,

    ...firstForecast,

    actual("B"),

    actual("C"),

    '=IF(OR(C' + r + '="",I' + r +
    '=""),"",ABS(I' + r + '-C' + r + '))',

    '=IF(OR(D' + r + '="",J' + r +
    '=""),"",ABS(J' + r + '-D' + r + '))'

  ]]);

  Logger.log("Forecast history updated successfully");
}

// =====================================================
// 14. DATE AND NUMBER FORMATTING
// =====================================================

function stamp(date) {

  return Utilities.formatDate(

    date,

    TZ,

    "yyyy-MM-dd HH:mm:ss"
  );
}


function round2(value) {

  return Math.round(value * 100) / 100;
}


// =====================================================
// 15. JSON DATA PREPROCESSING
// =====================================================

function payload(kind) {

  const rows = data();

  const latest = rows[rows.length - 1];

  const now = Date.now();

  const hours = kind === "weekly" ? 168 : 24;

  const period = rows.filter(function(row) {

    return row[0].getTime() > now - hours * H;
  });

  if (!period.length) {

    throw new Error("No recent readings");
  }

  // Calculate statistical summaries

  function stats(column) {

    const values = period.map(function(row) {

      return row[column];
    });

    const total = values.reduce(

      function(sum, value) {

        return sum + value;

      },

      0
    );

    return {

      min: Math.min(...values),

      max: Math.max(...values),

      mean: round2(total / values.length)

    };
  }

  // Group data into hourly or daily periods

  const bins = {};

  const step = kind === "weekly" ? 24 : 1;

  for (const row of period) {

    const timestamp = row[0];

    const temperature = row[1];

    const humidity = row[2];

    const index = Math.floor(

      (now - timestamp.getTime()) /

      (step * H)
    );

    if (!bins[index]) {

      bins[index] = [0, 0, 0];
    }

    bins[index][0]++;

    bins[index][1] += temperature;

    bins[index][2] += humidity;
  }

  const result = forecast(rows);

  const expected = hours * 6;

  const ageMinutes = Math.floor(

    (now - latest[0].getTime()) / 60000
  );

  const groupedData = Object.keys(bins)

    .sort(function(a, b) {

      return Number(b) - Number(a);

    })

    .map(function(index) {

      const values = bins[index];

      return [

        Number(index),

        values[0],

        round2(values[1] / values[0]),

        round2(values[2] / values[0])

      ];
    });

  // Extract selected forecast horizons

  const selectedForecasts = [1, 6, 24].map(

    function(hour) {

      const row = result.out[hour - 1];

      return {

        hours_ahead: hour,

        target_time: stamp(row[0]),

        expired: row[0].getTime() <= now,

        temperature_C: round2(row[1]),

        humidity_RH: round2(row[2]),

        temperature_upper:
          row[3] === "" ? null : round2(row[3]),

        temperature_lower:
          row[4] === "" ? null : round2(row[4]),

        humidity_upper:
          row[5] === "" ? null : round2(row[5]),

        humidity_lower:
          row[6] === "" ? null : round2(row[6])

      };
    }
  );

  // Prepare structured JSON for AI analysis

  return {

    kind: kind,

    timezone: TZ,

    generated: stamp(new Date(now)),

    hours: hours,

    records: period.length,

    expected: expected,

    coverage_percent: round2(

      period.length / expected * 100
    ),

    latest: {

      time: stamp(latest[0]),

      age_minutes: ageMinutes,

      stale: ageMinutes > 20,

      temp_C: latest[1],

      rh_pct: latest[2]

    },

    temp_C: stats(1),

    rh_pct: stats(2),

    bin_hours: step,

    bin_columns: [

      "bins_ago",

      "count",

      "mean_C",

      "mean_RH"

    ],

    bins: groupedData,

    ema_alpha: {

      temperature: result.alpha[0],

      humidity: result.alpha[1]

    },

    forecast_from: stamp(latest[0]),

    forecasts: selectedForecasts

  };
}


// =====================================================
// 16. PREVIEW JSON WITHOUT AI TOKEN USAGE
// =====================================================

function previewJSON() {

  const result = payload("insight");

  Logger.log(

    JSON.stringify(result, null, 2)
  );
}


// =====================================================
// 17. GROQCLOUD API CONNECTION TEST
// =====================================================

function testGroq() {

  return analyze("test");
}


// =====================================================
// 18. MANUAL AI ANALYSIS FUNCTIONS
// =====================================================

function instantInsight() {

  return analyze("insight");
}


function dailyReport() {

  return analyze("daily");
}


function weeklyReport() {

  return analyze("weekly");
}

// =====================================================
// 19. AI PROMPT ENGINEERING
// =====================================================

function buildPrompt(kind) {

  // API connection test
  if (kind === "test") {
    return [
      "Confirm only the supplied temperature and humidity.",
      "Use one short English sentence.",
      "Do not generate forecasts or trends."
    ].join(" ");
  }

  // Common instructions for AI analysis
  const instructions = [

    "You are an IoT environmental monitoring analyst.",

    "Write a concise English " + kind + " summary.",

    // Data accuracy
    "Use only information provided in the JSON.",

    "Never invent readings, timestamps or statistics.",

    "Report data coverage using coverage_percent.",

    "Flag stale readings and insufficient data.",

    // Trend analysis
    "Only describe trends supported by available bins.",

    "Bin zero represents the most recent period.",

    "Do not invent data for missing periods.",

    "State insufficient data if a trend cannot be determined.",

    // Forecast analysis
    "Use the supplied EMA forecasts exactly.",

    "Temperature and humidity have separate alpha values.",

    "Do not calculate replacement forecasts.",

    "Do not describe constant forecasts as rising or falling trends.",

    "Do not describe expired forecasts as future predictions.",

    "Prediction intervals are approximate empirical 90% bands.",

    "Never invent missing prediction intervals.",

    // Practical recommendations
    "Flag abnormal readings without assuming sensor damage.",

    "Provide one practical recommendation supported by the data.",

    "Do not assume power failure or hardware damage without evidence.",

    // Output formatting
    "Write exactly five lines.",

    "Start each item on a separate new line.",

    "Use the following format:",

    "Current: latest temperature and humidity.",

    "Coverage: data completeness and freshness.",

    "Trend: observed environmental pattern.",

    "Forecast: supplied EMA predictions.",

    "Recommendation: one practical action.",

    "Use plain English without Markdown.",

    "Do not write additional headings or explanations."

  ];

  // Set summary length according to report type
  if (kind === "insight") {
    instructions.push(
      "Limit the response to 40 words."
    );
  }

  if (kind === "daily") {
    instructions.push(
      "Summarize the last 24 hours in up to 60 words."
    );
  }

  if (kind === "weekly") {
    instructions.push(
      "Summarize the last seven days in up to 60 words."
    );
  }

  return instructions.join("\n");
}

// =====================================================
// 20. GROQCLOUD AI ANALYSIS
// =====================================================

function analyze(kind) {

  const properties = props();

  const apiKey = properties.getProperty(

    "GROQ_API_KEY"
  );

  if (!apiKey) {

    throw new Error(

      "GROQ_API_KEY is missing from Script Properties"
    );
  }

  const input = kind === "test"

    ? {

        demo: true,

        temp_C: 30.5,

        rh_pct: 43

      }

    : payload(kind);

  const selectedModel =

    properties.getProperty("GROQ_MODEL") ||

    "openai/gpt-oss-20b";

  const requestBody = {

    model: selectedModel,

    reasoning_effort: "low",

    max_completion_tokens: 1100,

    messages: [

      {

        role: "system",

        content: buildPrompt(kind)

      },

      {

        role: "user",

        content: JSON.stringify(input)

      }

    ]

  };

  // ===========================================
  // API RATE LIMIT MANAGEMENT
  // ===========================================

  const now = Date.now();

  locked(function() {

    const cooldown = Number(

      properties.getProperty("AI_AFTER") || 0
    );

    if (cooldown > now) {

      const remaining = Math.ceil(

        (cooldown - now) / 1000
      );

      throw new Error(

        "AI cooldown active. Retry after " +

        remaining +

        " seconds."
      );
    }

    // Minimum interval between requests

    properties.setProperty(

      "AI_AFTER",

      String(now + 60000)
    );
  });

  // ===========================================
  // SEND REQUEST TO GROQCLOUD
  // ===========================================

  const requestStart = Date.now();

  let response;

  try {

    response = UrlFetchApp.fetch(

      "https://api.groq.com/openai/v1/chat/completions",

      {

        method: "post",

        contentType: "application/json",

        headers: {

          Authorization: "Bearer " + apiKey

        },

        payload: JSON.stringify(requestBody),

        muteHttpExceptions: true

      }
    );

  } catch (error) {

    logUsage(

      kind,

      selectedModel,

      0,

      {},

      Date.now() - requestStart
    );

    throw new Error(

      "GroqCloud connection failed."
    );
  }

  const latency = Date.now() - requestStart;

  const code = response.getResponseCode();

  // Extended cooldown for rate limits and server errors

  if (code === 429 || code >= 500) {

    properties.setProperty(

      "AI_AFTER",

      String(Date.now() + 15 * 60000)
    );
  }

  let result;

  try {

    result = JSON.parse(

      response.getContentText()
    );

  } catch (error) {

    logUsage(

      kind,

      selectedModel,

      code,

      {},

      latency
    );

    throw new Error(

      "Invalid GroqCloud JSON response"
    );
  }

  // ===========================================
  // EXTRACT TOKEN USAGE
  // ===========================================

  const usage = result.usage || {};

  logUsage(

    kind,

    selectedModel,

    code,

    usage,

    latency
  );

  // ===========================================
  // EXTRACT AI RESPONSE
  // ===========================================

  const answer =

    result.choices?.[0]?.message?.content?.trim()

    || "";

  if (code !== 200 || !answer) {

    const errorMessage =

      result.error?.message ||

      "No usable AI response";

    throw new Error(

      "Groq HTTP " + code + " - " + errorMessage
    );
  }

  // Display AI result in execution log

  Logger.log("GroqCloud analysis completed.");

  Logger.log("Model: " + selectedModel);

  Logger.log(

    "Input tokens: " + usage.prompt_tokens
  );

  Logger.log(

    "Output tokens: " + usage.completion_tokens
  );

  Logger.log(

    "Total tokens: " + usage.total_tokens
  );

  Logger.log(

    "Response time: " + latency + " ms"
  );

  Logger.log(answer);

  // ===========================================
  // STORE AI INSIGHTS
  // ===========================================

  if (kind !== "test") {

    locked(function() {

      const sheet = tab(

        AI_SHEET,

        [

          "Time",

          "Type",

          "Summary",

          "Latest reading",

          "Records"

        ]
      );

      sheet.appendRow([

        new Date(),

        kind,

        "'" + answer,

        input.latest.time,

        input.records

      ]);

    });
  }

  return answer;
}


// =====================================================
// 21. AI TOKEN USAGE MONITORING
// =====================================================

function logUsage(

  kind,

  selectedModel,

  code,

  usage,

  latency

) {

  locked(function() {

    const sheet = tab(

      USAGE_SHEET,

      [

        "Time",

        "Type",

        "Model",

        "HTTP",

        "Input",

        "Output",

        "Total",

        "Latency_ms"

      ]
    );

    sheet.appendRow([

      new Date(),

      kind,

      selectedModel,

      code,

      usage.prompt_tokens || 0,

      usage.completion_tokens || 0,

      usage.total_tokens || 0,

      latency

    ]);

  });
}


// =====================================================
// 22. AUTOMATED AI SCHEDULER
// =====================================================

function aiSchedule() {

  const properties = props();

  const currentDate = new Date();

  const currentTime = stamp(currentDate);

  const day = currentTime.slice(0, 10);

  const hour = Number(

    currentTime.slice(11, 13)
  );

  const dayOfWeek = new Date(

    day + "T00:00:00Z"

  ).getUTCDay();

  const jobs = [];

  // Weekly report every Monday after 8 AM

  if (hour >= 8 && dayOfWeek === 1) {

    jobs.push(["weekly", day]);
  }

  // Daily report after 7 AM

  if (hour >= 7) {

    jobs.push(["daily", day]);
  }

  // AI insights every three-hour period

  jobs.push([

    "insight",

    day + "-" + Math.floor(hour / 3)

  ]);

  // Execute one pending job per trigger

  for (const job of jobs) {

    const kind = job[0];

    const jobID = job[1];

    const lastJob = properties.getProperty(

      "DONE_" + kind
    );

    if (lastJob === jobID) {

      continue;
    }

    analyze(kind);

    properties.setProperty(

      "DONE_" + kind,

      jobID
    );

    break;
  }
}


// =====================================================
// 23. INSTALL AUTOMATIC AI TRIGGER
// =====================================================

function installAI() {

  if (!props().getProperty("GROQ_API_KEY")) {

    throw new Error("Missing GroqCloud API key");
  }

  const triggers = ScriptApp.getProjectTriggers();

  const exists = triggers.some(

    function(trigger) {

      return trigger.getHandlerFunction()

        === "aiSchedule";
    }
  );

  if (!exists) {

    ScriptApp.newTrigger("aiSchedule")

      .timeBased()

      .everyHours(1)

      .create();

    Logger.log(

      "AI trigger installed successfully."
    );

  } else {

    Logger.log(

      "AI trigger already exists."
    );
  }
}


// =====================================================
// 24. SPREADSHEET CONNECTION TEST
// =====================================================

function testSpreadsheetConnection() {

  const ss = book();

  Logger.log(

    "Spreadsheet Name: " + ss.getName()
  );

  Logger.log(

    "Spreadsheet ID: " + ss.getId()
  );

  Logger.log(

    "Timezone: " + ss.getSpreadsheetTimeZone()
  );

  const sheets = ss.getSheets();

  for (const sheet of sheets) {

    Logger.log(

      "Sheet Found: " + sheet.getName()
    );
  }

  if (!ss.getSheetByName(SENSOR_SHEET)) {

    throw new Error("Sheet1 not found");
  }

  Logger.log(

    "Spreadsheet connection successful!"
  );
}


// =====================================================
// 25. CUSTOM GOOGLE SHEETS MENU
// =====================================================

function onOpen() {

  SpreadsheetApp.getUi()

    .createMenu("IoT Forecasting")

    .addItem(

      "Generate Forecasts",

      "generateForecasts"
    )

    .addSeparator()

    .addItem(

      "Preview JSON",

      "previewJSON"
    )

    .addItem(

      "Test GroqCloud",

      "testGroq"
    )

    .addItem(

      "Generate AI Insight",

      "instantInsight"
    )

    .addItem(

      "Generate Daily Report",

      "dailyReport"
    )

    .addItem(

      "Generate Weekly Report",

      "weeklyReport"
    )

    .addSeparator()

    .addItem(

      "Test Spreadsheet Connection",

      "testSpreadsheetConnection"
    )

    .addToUi();
}
function manualDailySummary() {
  return analyze("daily");
}
function manualWeeklySummary() {
  return analyze("weekly");
}