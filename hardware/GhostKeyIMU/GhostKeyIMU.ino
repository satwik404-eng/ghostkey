#include <Wire.h>

constexpr uint8_t kAddress = 0x68;  // AD0 low. Verify with the breakout documentation.
constexpr uint16_t kPeriodMs = 10;
constexpr float kAccelScale = 4096.0f;  // ±8 g
constexpr float kGyroScale = 65.5f;     // ±500 degrees/s
uint32_t lastSample = 0;
bool configured = false;

bool writeRegister(uint8_t address, uint8_t value) {
  Wire.beginTransmission(kAddress);
  Wire.write(address);
  Wire.write(value);
  return Wire.endTransmission() == 0;
}

bool configureSensor() {
  return writeRegister(0x6B, 0x01) &&  // Wake and use gyro PLL.
         writeRegister(0x1A, 0x03) &&  // Internal digital low-pass filter.
         writeRegister(0x19, 0x09) &&  // 100 Hz with the DLPF enabled.
         writeRegister(0x1B, 0x08) &&  // Gyroscope range ±500 degrees/s.
         writeRegister(0x1C, 0x10);    // Accelerometer range ±8 g.
}

int16_t readWord() {
  const uint16_t high = static_cast<uint8_t>(Wire.read());
  const uint16_t low = static_cast<uint8_t>(Wire.read());
  return static_cast<int16_t>((high << 8) | low);
}

bool readAxes(int16_t *accel, int16_t *gyro) {
  Wire.beginTransmission(kAddress);
  Wire.write(0x3B);
  if (Wire.endTransmission(false) != 0 ||
      Wire.requestFrom(kAddress, static_cast<uint8_t>(14)) != 14) {
    return false;
  }
  for (int i = 0; i < 3; ++i) accel[i] = readWord();
  readWord();  // Temperature register.
  for (int i = 0; i < 3; ++i) gyro[i] = readWord();
  return true;
}

void printAxis(const char *key, float value) {
  Serial.print(key);
  Serial.print(value, 4);
}

void setup() {
  Serial.begin(115200);
#if defined(ARDUINO_ARCH_ESP32)
  Wire.begin(21, 22, 100000);
#elif defined(ARDUINO_ARCH_AVR)
  Wire.begin();
  // External pull-ups must already be verified compatible with both devices.
  digitalWrite(SDA, LOW);
  digitalWrite(SCL, LOW);
  Wire.setClock(100000);
#else
#error "Choose a verified ESP32 or Arduino Uno AVR target."
#endif
  delay(50);
  configured = configureSensor();
}

void loop() {
  const uint32_t current = millis();
  if (!configured) {
    if (current - lastSample >= 1000) {
      lastSample = current;
      configured = configureSensor();
    }
    return;
  }
  if (current - lastSample < kPeriodMs) return;
  lastSample = current;
  int16_t accel[3];
  int16_t gyro[3];
  if (!readAxes(accel, gyro)) {
    configured = false;
    return;
  }
  Serial.print(F("{\"t\":"));
  Serial.print(current);
  printAxis(",\"ax\":", accel[0] / kAccelScale);
  printAxis(",\"ay\":", accel[1] / kAccelScale);
  printAxis(",\"az\":", accel[2] / kAccelScale);
  printAxis(",\"gx\":", gyro[0] / kGyroScale);
  printAxis(",\"gy\":", gyro[1] / kGyroScale);
  printAxis(",\"gz\":", gyro[2] / kGyroScale);
  Serial.println('}');
}
