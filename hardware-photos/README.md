# Hardware Photo Evidence

Five original photographs of the actual ESP32–DHT11 prototype provided for the BVI3114 mini project. No visual alterations were made.

## Figure 1 — Powered prototype
![Powered ESP32 and DHT11 assembly](01-powered-prototype.webp)

The complete system is connected by jumper wires and powered through the ESP32 USB port. Illuminated onboard LEDs indicate that power is present.

## Figure 2 — ESP32 development board and pin labels
![ESP32 board and printed pin labels](02-esp32-pin-labels.png)

The board exposes the labelled 3V3, GND, D16 (GPIO16) and D2 (GPIO2) terminals used or configured by the project.

## Figure 3 — DHT11 three-pin sensor module
![DHT11 breakout module](03-dht11-module.png)

The breakout has VCC, DATA and GND connections and a visible power LED. The module's pull-up circuitry and resistance are not verified from the picture alone.

## Figure 4 — Alternative view of the ESP32
![Alternative view of ESP32 board](04-esp32-board-view.webp)

An alternate angle showing the module, USB connector and attached sensor lead. Fine pin details are clearer in Figure 2.

## Figure 5 — Complete jumper-wire connections
![Complete jumper-wire connections](05-assembled-wiring.webp)

The ESP32 and DHT11 module are directly linked by three jumper wires. Refer to the hardware guide for the logical pin mapping based on the project documentation and current GPIO16 firmware definition.

See [HARDWARE.md](../HARDWARE.md) for the assembly guide and schematic. These photographs document construction and visible power indication; data transmission and accuracy are verified separately using recorded logs and testing.
