import { ArrowUpRight, Cable, CircuitBoard, Cpu, Radio } from 'lucide-react'
import { Heading, Notice, Panel, Pill } from './ui'
export default function Hardware() {
  return <>
    <Heading name="Hardware Integration" summary="Prepare an independent inertial dataset for eventual offline recognition on the ESP32."/>
    <Notice>The USB telemetry sketch and sensor provider are ready for bench testing. Confirm the exact ESP32 board and MPU6050 breakout markings before wiring.</Notice>
    <div className="grid-two">
      <Panel title="Minimum bench inventory" icon={<CircuitBoard size={17}/>} action={<Pill tone="amber">BOARD CHECK REQUIRED</Pill>}>
        <div className="doc-body"><ul><li>ESP32 development board with its supported USB connection</li><li>MPU6050 breakout and four jumper wires</li><li>Breadboard only if the breakout or headers require it</li></ul>
          <p>Check the sensor breakout’s supply input, regulator and I²C pull-up rail against its schematic. The MPU6050 IC specifies a 2.375–3.46 V VDD range.</p>
          <a className="text-button" href="https://product.tdk.com/en/search/sensor/mortion-inertial/imu/info?part_no=MPU-6050" target="_blank" rel="noreferrer">TDK electrical specification <ArrowUpRight size={14}/></a>
        </div>
      </Panel>
      <Panel title="USB power and I²C" icon={<Cable size={17}/>}>
        <div className="doc-body"><p>Use USB as the single supply during commissioning. GPIO 21 and GPIO 22 are firmware defaults for the classic ESP32 target. The selected board must confirm both pins and compatible 3.3 V I²C pull-ups.</p>
          <p>Use a common ground. Leave the 18650, TP4056 and switch disconnected for this bench setup. The charger does not supply a regulated ESP32 rail.</p>
          <a className="text-button" href="https://docs.espressif.com/projects/esp-idf/en/release-v4.4/esp32/hw-reference/esp32/get-started-devkitc.html" target="_blank" rel="noreferrer">Espressif DevKitC guide <ArrowUpRight size={14}/></a>
        </div>
      </Panel>
      <Panel title="Telemetry and calibration" icon={<Radio size={17}/>}>
        <div className="doc-body"><ol><li>Confirm the board pinout and flash the repository’s MPU6050 telemetry sketch.</li><li>Close the serial monitor. Start GHOSTKEY with <code>GHOSTKEY_IMU_PORT</code> set to the local serial path.</li>
          <li>Keep the sensor still during startup calibration. Verify acceleration near 1 g at rest and gyro near 0 °/s.</li><li>Open Digital Twin and confirm pitch and roll against deliberate tilts. Use <code>GHOSTKEY_IMU_CAPTURE</code> to save filtered motion windows locally.</li></ol>
          <p>The USB stream runs at 115,200 baud. Sensor values remain in their own dataset.</p></div>
      </Panel>
      <Panel title="Offline inference path" icon={<Cpu size={17}/>}>
        <div className="doc-body"><p>Retrain on labelled six-axis motion windows. Compare a small temporal CNN with an INT8 student distilled from the best inertial model. Measure classification and rejection again after conversion.</p>
          <p>Benchmark flash, peak RAM and end-to-end inference time on the exact ESP32. Retain Wi-Fi for event telemetry once offline inference passes the measurement gates.</p>
          <p>When ESP32 programming is unavailable, the Uno can stream to a computer gateway after its 5 V I²C compatibility is verified for the confirmed breakout. See the repository hardware guide.</p></div>
      </Panel>
    </div>
  </>
}
