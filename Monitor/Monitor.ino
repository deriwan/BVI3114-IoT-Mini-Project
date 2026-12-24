#include "Reading.h"
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>
#include <DHT.h>
#include <LittleFS.h>
#include <esp_task_wdt.h>
#include <time.h>
#include "Roots.h"

// ==========================================
// WIFI AND DEVICE CONFIGURATION
// ==========================================                 


const char *SSID = "YOUR_WIFI_SSID";
const char *PASS = "YOUR_WIFI_PASSWORD";
const char *TOKEN = "YOUR_DEVICE_TOKEN";

const char *URL =
"YOUR_APPS_SCRIPT_WEB_APP_URL";

// ==========================================
// SENSOR CONFIGURATION
// ==========================================

#define DHTPIN 16
#define DHTTYPE DHT11

DHT dht(DHTPIN, DHTTYPE);

constexpr int STATUS_PIN = 2;

// ==========================================
// STORAGE AND TIMING CONFIGURATION
// ==========================================

constexpr int CAP = 1008;
constexpr int BATCH = 20;

// Sampling interval: 10 minutes
constexpr uint32_t SAMPLE = 600000UL;

// Retry interval: 60 seconds
constexpr uint32_t RETRY = 60000UL;

uint32_t sampleAt = 0;
uint32_t sendAt = 0;
uint32_t reportAt = 0;
uint32_t wifiAt = 0;

bool bad = false;
bool wd = false;

// ==========================================
// BUFFER MANAGEMENT
// ==========================================

uint32_t queueTimes[CAP];

int countQ = 0;

// ==========================================
// TIMER MANAGEMENT
// ==========================================

bool due(uint32_t now, uint32_t at) {

  return (int32_t)(now - at) >= 0;
}

// ==========================================
// WATCHDOG RESET
// ==========================================

void feed() {

  if (wd) {
    esp_task_wdt_reset();
  }
}

// ==========================================
// GENERATE STORAGE FILE PATH
// ==========================================

String pathOf(uint32_t timestamp) {

  return "/q/" + String(timestamp) + ".bin";
}

// ==========================================
// LOAD STORED SENSOR READING
// ==========================================

bool loadReading(uint32_t timestamp, Reading &r) {

  File file = LittleFS.open(
    pathOf(timestamp),
    "r"
  );

  if (!file) {

    Serial.println("[ERROR] Cannot open reading file.");

    return false;
  }

  size_t bytesRead = file.read(
    (uint8_t*)&r,
    sizeof(r)
  );

  file.close();

  return bytesRead == sizeof(r) &&
         r.t == timestamp &&
         isfinite(r.a) &&
         isfinite(r.b) &&
         r.a >= 0 &&
         r.a <= 50 &&
         r.b >= 0 &&
         r.b <= 100;
}

// ==========================================
// SORT BUFFERED TIMESTAMPS
// ==========================================

void insertTime(uint32_t timestamp) {

  int i = countQ++;

  while (i > 0 &&
         queueTimes[i - 1] > timestamp) {

    queueTimes[i] = queueTimes[i - 1];

    i--;
  }

  queueTimes[i] = timestamp;
}

// ==========================================
// RESTORE BUFFER AFTER RESTART
// ==========================================

bool restore() {

  Serial.println("[BUFFER] Checking storage folder...");

  if (!LittleFS.exists("/q")) {

    if (!LittleFS.mkdir("/q")) {

      Serial.println("[ERROR] Cannot create folder.");

      return false;
    }
  }

  // Recover interrupted file write
  if (LittleFS.exists("/pending")) {

    Serial.println("[BUFFER] Pending file detected.");

    Reading r;

    File tmp = LittleFS.open("/pending", "r");

    bool ok = tmp &&
      tmp.read((uint8_t*)&r, sizeof(r)) ==
      sizeof(r) &&
      r.t >= 1704067200;

    tmp.close();

    if (!ok) {

      Serial.println("[ERROR] Incomplete pending file.");

      return false;
    }

    if (!LittleFS.rename("/pending", pathOf(r.t))) {

      return false;
    }
  }

  File dir = LittleFS.open("/q");

  if (!dir || !dir.isDirectory()) {

    Serial.println("[ERROR] Invalid storage directory.");

    return false;
  }

  File file = dir.openNextFile();

  while (file) {

    Reading r;

    if (countQ >= CAP ||
        file.read((uint8_t*)&r, sizeof(r)) !=
        sizeof(r) ||
        pathOf(r.t) != String(file.path())) {

      file.close();

      return false;
    }

    insertTime(r.t);

    file.close();

    feed();

    file = dir.openNextFile();
  }

  dir.close();

  return true;
}

// ==========================================
// STORE SENSOR DATA IN LITTLEFS
// ==========================================

bool store(Reading r) {

  if (countQ >= CAP) {

    Serial.println("[ERROR] Buffer capacity reached.");

    return false;
  }

  if (LittleFS.exists(pathOf(r.t)) ||
      LittleFS.exists("/pending")) {

    Serial.println("[ERROR] Existing file detected.");

    return false;
  }

  File file = LittleFS.open("/pending", "w");

  if (!file) {

    Serial.println("[ERROR] Cannot create file.");

    return false;
  }

  bool ok = file.write(
    (uint8_t*)&r,
    sizeof(r)
  ) == sizeof(r);

  file.close();

  if (!ok) {

    LittleFS.remove("/pending");

    return false;
  }

  if (!LittleFS.rename("/pending", pathOf(r.t))) {

    return false;
  }

  insertTime(r.t);

  Serial.printf(
    "[BUFFER] Stored successfully. Queue: %d\n",
    countQ
  );

  return true;
}

// ==========================================
// BATCH DATA TRANSMISSION
// ==========================================

bool uploadBatch() {

  if (countQ == 0) {
    return true;
  }

  int n = min(countQ, BATCH);

  Serial.printf(
    "[HTTP] Preparing %d reading(s)...\n",
    n
  );

  StaticJsonDocument<3072> doc;

  doc["token"] = TOKEN;

  JsonArray arr = doc.createNestedArray("readings");

  for (int i = 0; i < n; i++) {

    Reading r;

    if (!loadReading(queueTimes[i], r)) {

      Serial.println("[ERROR] Queue file error.");

      return false;
    }

    JsonObject obj = arr.createNestedObject();

    obj["timestamp"] = r.t;
    obj["temperature"] = r.a;
    obj["humidity"] = r.b;
  }

  if (doc.overflowed()) {

    Serial.println("[ERROR] JSON overflow.");

    return false;
  }

  String body;

  serializeJson(doc, body);

  // ========================================
  // SECURE HTTPS CONNECTION
  // ========================================

  WiFiClientSecure tls;

  tls.setCACert(ROOTS);

  tls.setHandshakeTimeout(15);

  HTTPClient http;

  http.setReuse(false);

  http.setConnectTimeout(10000);

  http.setTimeout(15000);

  Serial.println("[HTTPS] Connecting to Google...");

  if (!http.begin(tls, URL)) {

    Serial.println("[ERROR] HTTPS initialization failed.");

    return false;
  }

  http.addHeader(
    "Content-Type",
    "application/json"
  );

  int code = http.POST(body);

  Serial.printf("[HTTP] POST response: %d\n", code);

  feed();

  // ========================================
  // GOOGLE APPS SCRIPT REDIRECT
  // ========================================

  if (code == 302 || code == 303) {

    String location = http.getLocation();

    http.end();

    tls.stop();

    Serial.println("[HTTP] Retrieving response...");

    if (!location.startsWith(
          "https://script.googleusercontent.com/"
        )) {

      Serial.println("[ERROR] Unexpected redirect.");

      return false;
    }

    if (!http.begin(tls, location)) {

      Serial.println("[ERROR] Redirect failed.");

      return false;
    }

    code = http.GET();
  }

  Serial.printf("[HTTP] Final response: %d\n", code);

  String response;

  if (code == 200) {

    response = http.getString();

  } else if (code < 0) {

    Serial.println(http.errorToString(code));
  }

  http.end();

  // ========================================
  // SERVER ACKNOWLEDGEMENT
  // ========================================

  StaticJsonDocument<768> ack;

  if (code != 200 ||
      deserializeJson(ack, response)) {

    Serial.println("[ERROR] Invalid server response.");

    return false;
  }

  if (ack["status"] != "success" ||
      ack["confirmed"].as<int>() != n ||
      ack["first"].as<uint32_t>() != queueTimes[0] ||
      ack["last"].as<uint32_t>() != queueTimes[n - 1]) {

    Serial.println(
      ack["message"] | "Invalid acknowledgement"
    );

    return false;
  }

  Serial.printf(
    "[ACK] Confirmed: %d | Saved: %d\n",
    n,
    ack["saved"].as<int>()
  );

  // ========================================
  // REMOVE CONFIRMED DATA ONLY
  // ========================================

  for (int i = 0; i < n; i++) {

    if (!LittleFS.remove(pathOf(queueTimes[0]))) {

      Serial.println("[ERROR] Cannot remove file.");

      return false;
    }

    countQ--;

    memmove(
      queueTimes,
      queueTimes + 1,
      countQ * sizeof(uint32_t)
    );
  }

  Serial.printf(
    "[BUFFER] Remaining records: %d\n",
    countQ
  );

  return true;
}

// ==========================================
// SYSTEM SETUP AND DIAGNOSTICS
// ==========================================

void setup() {

  Serial.begin(115200);

  delay(2000);

  Serial.println();
  Serial.println("================================");
  Serial.println(" ESP32 MINI PROJECT V2.3.1");
  Serial.println(" SYSTEM DIAGNOSTIC START");
  Serial.println("================================");

  // LED initialization
  Serial.println("[01] Initializing LED...");

  pinMode(STATUS_PIN, OUTPUT);

  digitalWrite(STATUS_PIN, HIGH);

  Serial.println("[OK] LED initialized.");

  // DHT11 initialization
  Serial.println("[02] Initializing DHT11...");

  dht.begin();

  Serial.println("[OK] DHT11 initialized.");

  // WiFi initialization
  Serial.println("[03] Initializing WiFi...");

  WiFi.mode(WIFI_STA);

  WiFi.setAutoReconnect(true);

  WiFi.begin(SSID, PASS);

  Serial.println("[OK] WiFi service started.");

  // NTP initialization
  Serial.println("[04] Initializing NTP...");

  configTime(
    28800,
    0,
    "pool.ntp.org",
    "time.google.com",
    "time.cloudflare.com"
  );

  Serial.println("[OK] NTP service started.");

  // LittleFS initialization
  Serial.println("[05] Mounting LittleFS...");

  Serial.flush();

  if (!LittleFS.begin(false)) {

    Serial.println("[ERROR] LittleFS mount failed!");

    while (true) {

      digitalWrite(STATUS_PIN, HIGH);
      delay(500);

      digitalWrite(STATUS_PIN, LOW);
      delay(500);

      Serial.println("[ERROR] LittleFS unavailable.");
    }
  }

  Serial.println("[OK] LittleFS mounted.");

  Serial.printf(
    "[STORAGE] Total: %u bytes\n",
    (unsigned int)LittleFS.totalBytes()
  );

  Serial.printf(
    "[STORAGE] Used: %u bytes\n",
    (unsigned int)LittleFS.usedBytes()
  );

  // Restore buffered data
  Serial.println("[06] Restoring buffered data...");

  if (!restore()) {

    Serial.println("[ERROR] Queue recovery failed!");

    while (true) {

      delay(1000);

      Serial.println("[ERROR] Buffer recovery stopped.");
    }
  }

  Serial.printf(
    "[OK] Restored records: %d\n",
    countQ
  );

  // Watchdog initialization
  Serial.println("[07] Initializing watchdog...");

  esp_task_wdt_config_t cfg = {

    120000,
    0,
    true
  };

  esp_err_t err = esp_task_wdt_init(&cfg);

  if (err == ESP_ERR_INVALID_STATE) {

    err = esp_task_wdt_reconfigure(&cfg);
  }

  wd = err == ESP_OK &&
       (esp_task_wdt_status(NULL) == ESP_OK ||
        esp_task_wdt_add(NULL) == ESP_OK);

  Serial.printf("[WDT] Status: %d\n", wd);

  // Initialize timers
  sampleAt = millis() + 2500;

  wifiAt = millis() + 30000;

  Serial.println("[08] Timers initialized.");

  Serial.println("================================");
  Serial.println(" SYSTEM SETUP COMPLETED");
  Serial.println("================================");
}

// ==========================================
// MAIN PROGRAM LOOP
// ==========================================

void loop() {

  feed();

  uint32_t now = millis();

  bool online = WiFi.status() == WL_CONNECTED;

  // ========================================
  // LED STATUS INDICATOR
  // ========================================

  if (bad) {

    digitalWrite(
      STATUS_PIN,
      (now / 120) % 2
    );

  } else if (online) {

    digitalWrite(STATUS_PIN, HIGH);

  } else {

    digitalWrite(
      STATUS_PIN,
      (now / 500) % 2
    );
  }

  // ========================================
  // AUTOMATIC WIFI RECONNECTION
  // ========================================

  if (!online && due(now, wifiAt)) {

    Serial.println("[WIFI] Reconnecting...");

    WiFi.reconnect();

    wifiAt = now + 30000;
  }

  // ========================================
  // GET CURRENT UNIX TIME
  // ========================================

  time_t t = time(nullptr);

  // ========================================
  // SYSTEM HEALTH MONITORING
  // ========================================

  if (due(now, reportAt)) {

    Serial.println();
    Serial.println("-------- SYSTEM HEALTH --------");

    Serial.printf(
      "[UPTIME] %lu seconds\n",
      (unsigned long)(now / 1000)
    );

    Serial.printf(
      "[RAM] Free heap: %u bytes\n",
      ESP.getFreeHeap()
    );

    Serial.printf(
      "[BUFFER] Queue: %d\n",
      countQ
    );

    Serial.printf(
      "[STORAGE] Free: %u bytes\n",
      (unsigned int)(
        LittleFS.totalBytes() -
        LittleFS.usedBytes()
      )
    );

    Serial.print("[WIFI] ");

    Serial.println(
      online ? "CONNECTED" : "DISCONNECTED"
    );

    if (online) {

      Serial.print("[WIFI] IP: ");
      Serial.println(WiFi.localIP());

      Serial.printf(
        "[WIFI] RSSI: %d dBm\n",
        WiFi.RSSI()
      );
    }

    if (t >= 1704067200) {

      struct tm timeinfo;

      localtime_r(&t, &timeinfo);

      Serial.print("[NTP] ");

      Serial.println(
        &timeinfo,
        "%d/%m/%Y %H:%M:%S"
      );

    } else {

      Serial.println("[NTP] Waiting for synchronization.");
    }

    Serial.print("[SENSOR] ");

    Serial.println(
      bad ? "ERROR" : "NO ERROR DETECTED"
    );

    Serial.print("[WDT] ");

    Serial.println(
      wd ? "ENABLED" : "DISABLED"
    );

    Serial.println("--------------------------------");

    reportAt = now + 30000;
  }

  // ========================================
  // SCHEDULED SENSOR SAMPLING
  // ========================================

  if (t >= 1704067200 &&
      due(now, sampleAt)) {

    Serial.println();
    Serial.println("-------- NEW READING --------");

    float humidity = dht.readHumidity();

    float temperature = dht.readTemperature();

    bad = !isfinite(temperature) ||
          !isfinite(humidity) ||
          temperature < 0 ||
          temperature > 50 ||
          humidity < 0 ||
          humidity > 100;

    sampleAt = now + (bad ? RETRY : SAMPLE);

    if (bad) {

      Serial.println("[ERROR] Invalid DHT11 reading.");

    } else {

      bool empty = countQ == 0;

      Serial.printf(
        "[TEMP] %.2f C\n",
        temperature
      );

      Serial.printf(
        "[HUM] %.2f %%\n",
        humidity
      );

      Serial.printf(
        "[TIME] %lu\n",
        (unsigned long)t
      );

      Reading reading = {

        (uint32_t)t,
        temperature,
        humidity
      };

      if (!store(reading)) {

        Serial.println("[ERROR] Reading not stored.");

      } else if (empty) {

        sendAt = now;
      }
    }

    Serial.println("-----------------------------");
  }

  // ========================================
  // AUTOMATIC BATCH TRANSMISSION
  // ========================================

  if (online &&
      t >= 1704067200 &&
      countQ > 0 &&
      due(now, sendAt)) {

    feed();

    bool success = uploadBatch();

    sendAt = millis() +
             (success ? 5000UL : RETRY);

    if (!success) {

      Serial.println(
        "[WARNING] Data retained for retry."
      );
    }
  }

  delay(25);
}