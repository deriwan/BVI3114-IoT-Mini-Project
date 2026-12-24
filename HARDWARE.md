# Hardware Documentation and Assembly

## 1. Hardware overview

The mini project uses an ESP32 development board and DHT11 digital temperature and relative humidity sensor. The ESP32 collects readings and sends batches to Google Apps Script over Wi-Fi using authenticated HTTPS JSON. LittleFS stores readings temporarily when a connection is unavailable.

The circuit below follows the previous Lab 3 report (VC24002 / VC24028, Section 1.1) and the current firmware pin definitions. Confirm the physical wiring remains unchanged before final submission.

## 2. Components

| Component | Quantity / configuration | Function |
|---|---|---|
| ESP32 development board | 1; ESP32 Dev Module in Arduino IDE | Sensor acquisition, Wi-Fi, JSON, local buffer |
| DHT11 | 1 | Ambient temperature and relative humidity measurement |
| Jumper wires | Three required connections | Power, data and common ground |
| USB cable / suitable board supply | As used with the actual board | Programming and stable power |
| Breadboard | If used in the physical assembly | Interconnection and support |

### DHT11 reference specifications

| Parameter | Reference value |
|---|---|
| Interface | Digital single-wire |
| Supply range | 3.3–5.5 V DC |
| Temperature range | 0–50 °C |
| Relative humidity range | 20–90% RH |
| Nominal temperature accuracy | ±2 °C |
| Nominal RH accuracy | ±5 percentage points |

Reference: [Aosong DHT11 datasheet](https://www.electronicoscaldas.com/datasheet/DHT11_Aosong.pdf), section 3. Different DHT11 variants or modules can have different ratings; confirm the exact part. These are datasheet specifications, not measured calibration results. The firmware accepts finite values within 0–50 °C and 0–100% RH, so a software-valid humidity value can still fall outside the referenced sensor's rated range.

## 3. Circuit diagram and pin connections

![ESP32 and DHT11 logical circuit wiring](circuit-diagram.svg)

Editable schematic: [circuit-diagram.drawio](circuit-diagram.drawio) (open using diagrams.net).

| DHT11 terminal | ESP32 pin | Description |
|---|---|---|
| VCC | 3V3 | 3.3 V sensor supply |
| DATA | GPIO16 | Digital sensor communication |
| GND | GND | Common reference ground |

The diagram represents logical signal connections, not physical pin order. The current firmware also sets GPIO2 as a status output; onboard LED availability depends on the exact board. No external status LED circuit is assumed. Confirm whether the DHT11 is a breakout with an onboard data pull-up or a bare sensor that needs an external pull-up as specified in its datasheet.

## 4. Assembly guide

1. Disconnect the power before wiring. Check the printed labels on the ESP32 and DHT11; module pin orders can differ.
2. Connect DHT11 VCC to 3V3, DATA to GPIO16, and GND to GND.
3. Confirm the data-line pull-up arrangement for the exact module, secure the jumpers, and keep the sensor away from direct heat sources, liquid and condensation.
4. Power the ESP32 through its supported supply, upload the configured sketch and open Serial Monitor at 115200 baud.
5. Verify valid temperature/humidity output, Wi-Fi connection, NTP synchronization, queue status and successful HTTPS upload.
6. Confirm that the readings appear in Sheet1 with the corresponding timestamp. Use a suitable reference thermometer/hygrometer to check accuracy; record the measurements rather than assuming the sensor is calibrated.

## 5. Configuration and diagnostics

| Setting | Current firmware configuration |
|---|---|
| DHT sensor type / pin | DHT11 / GPIO16 |
| Status indicator output | GPIO2 |
| Sample interval | 600,000 ms (10 minutes) |
| Retry interval | 60,000 ms (1 minute) |
| Local queue capacity | 1,008 readings (nominally 7 days at 10-minute intervals, subject to storage and operating conditions) |
| Upload batch capacity | 20 readings |
| Serial Monitor | 115200 baud |
| System health | Wi-Fi, NTP, queue, storage, free heap, watchdog, sensor status |

Avoid claiming a calibrated accuracy, measured power consumption or uninterrupted seven-day operation before completing the relevant tests. Photograph the actual assembled system and record any changes to the board, connections, supply or housing.

## 6. Hardware photographs — pending

The project submission requires at least five high-quality photographs of the actual hardware. Capture:

1. Complete assembled system.
2. ESP32 board and pin labels.
3. DHT11 module and pin labels.
4. Close-up of all three sensor connections.
5. Powered system in its operating environment.

Add the original photos and captions when available. No stock or generated photos are used as evidence of the actual prototype.
