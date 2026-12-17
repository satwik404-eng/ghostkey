# Hardware integration

## Verify the actual boards first

The smallest USB bench system uses the ESP32 development board, MPU6050 breakout, jumper wires and the ESP32 board's supported USB data connection. A breadboard is optional if the modules can be connected securely. The Bluetooth module, joystick, buzzer, LEDs, 18650, switch and TP4056 are unnecessary for USB acquisition. Verify that an existing cable fits the ESP32's actual connector. An Uno’s USB-B cable may be incompatible with the ESP32 connector.

The MPU6050 **IC** operates at VDD 2.375–3.46 V. A breakout's VCC label, regulator dropout, digital logic reference and pull-up circuit depend on the specific board. Confirm the ESP32 variant and GPIO labels, the exact breakout, its regulator/pull-up arrangement and which voltage its VCC pin expects.

Only once the breakout supports a USB-powered 3.3 V bus with adequate GPIO and supply margins, match the following **conditional signal map** to the actual board silk screen and the firmware. Leave power disconnected during assembly.

| Signal | Classic ESP32 firmware target | Confirm on the breakout |
|---|---|---|
| Common ground | GND | GND |
| Sensor supply | Verified supported 3.3 V rail | A supply input confirmed to operate at 3.3 V |
| SDA | GPIO 21 | SDA pulled to the verified 3.3 V logic rail |
| SCL | GPIO 22 | SCL pulled to the verified 3.3 V logic rail |
| Address | Firmware uses `0x68` | AD0 low or board's documented `0x68` default |

Use the USB supply alone. Espressif specifies mutually exclusive power paths for its reference DevKitC. The TP4056 is a Li-ion charging module and does not regulate the rail to 3.3 V. Protection capability varies by module. Keep the 18650 and charging module disconnected until the exact module, cell, protection and regulated power path can be verified within the available inventory. [TDK MPU6050 specification](https://product.tdk.com/en/search/sensor/mortion-inertial/imu/info?part_no=MPU-6050), [Espressif DevKitC V4 guide](https://docs.espressif.com/projects/esp-idf/en/release-v4.4/esp32/hw-reference/esp32/get-started-devkitc.html).

## Firmware and calibration

1. Open `hardware/GhostKeyIMU/GhostKeyIMU.ino` in Arduino IDE. Confirm the target and USB port. Classic ESP32 uses the GPIO defaults shown above. Adapt pins only against a verified board schematic.
2. After flashing, close the serial monitor to free the port. Start the local app with `GHOSTKEY_IMU_PORT=/dev/cu.<verified-port>`. Set `GHOSTKEY_IMU_CAPTURE` to an absolute directory if you want segmented inertial windows saved as JSON. On Windows, use the confirmed COM port. The read-only serial gateway retries disconnected devices.
3. Keep the sensor still during the first 100 stable frames. The host estimates gyro bias and gravity-direction acceleration offset. Check for a near-1 g magnitude and near-zero angular velocity at rest. Verify pitch and roll orientation on a fixed surface.
4. The sketch attempts 100 Hz and sends local sample time in milliseconds, acceleration in g and angular velocity in degrees per second as newline-delimited JSON at 115,200 baud. Host processing filters all six axes, fuses pitch/roll with a complementary filter and segments motion windows using pre-roll and quiet-time-based termination. Absolute yaw is unobservable through this six-axis estimation route.
5. Record a separately labelled IMU dataset for each user gesture and independently reserved sessions. Save orientation, mount, session and protocol information alongside each window. Run offline preprocessing, training and calibration for the inertial modality before associating any hardware action with a prediction.

The local mouse encoder and thresholds operate on a different representation. The current digital twin can consume live IMU telemetry or clearly labelled pointer replay and slider simulations. The serial reader and firmware are acquisition tools for the next hardware phase.

## Uno gateway fallback

The sketch includes a target for Arduino Uno R3. The board runs at 5 V. Its SDA and SCL appear on A4/A5 and the corresponding header. On AVR the firmware disables internal Wire pull-ups after initialisation. Before connecting a sensor, verify that an inventory-compatible I²C arrangement meets **both** the AVR bus high-level input requirement and the MPU6050 I/O rating. Never expose unverified sensor lines to 5 V pull-ups. If the actual breakout lacks a verified compatible path, leave the Uno fallback disconnected. Use the Uno's USB serial output with the same computer gateway after that check. [Arduino Uno R3 specification](https://store.arduino.cc/products/arduino-uno-rev3), [Uno R3 pinout and datasheet](https://docs.arduino.cc/hardware/uno-rev3/).

## TinyML decision gates

| Experiment | Metric or gate |
|---|---|
| Train and calibrate a small IMU CNN | Separate per-session test sets, FAR, FRR, distress/normal misroutes |
| Distil a smaller student | Compare accuracy and rejection using the same fixed held-out protocol |
| Convert to INT8 and inspect operators | Use representative training windows to calibrate quantisation. Measure post-conversion output agreement and test performance |
| Run on the exact board | Record static flash, peak tensor arena and task stack RAM, median and P95 inference latency and acquisition timing |
| Check offline behaviour | Complete an entire gesture window and make a decision without Wi-Fi. Use Wi-Fi only for telemetry and notifications |

Begin with the smallest evaluated CNN that meets the protocol. Compare the [Espressif TensorFlow Lite Micro component](https://github.com/espressif/esp-tflite-micro) with a native implementation of the same fixed integer operators if flash, arena size or timing warrants it. The USB firmware build reports are for acquisition code. Model flash, peak RAM and latency remain unmeasured until an inertial checkpoint is deployed.
