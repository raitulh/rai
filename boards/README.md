# A robot controller on the serial bench

Two PlatformIO environments exercise the same generated C99 kernel using the Arduino framework. The sketch cycles six synthetic sensor records every 10 ms and sends simulated PWM to serial. It writes no motor control pins. The input list and the C presenter are in [src/main.cpp](src/main.cpp). The [controller](../examples/robot.rai) is the source for [robot.h](src/robot.h).

The robot sketch uses the [generated device adapter](../docs/phase-9.md#connect-a-device) with synchronous read, publish and fault callbacks. Its synthetic sample index advances only after a successful tick. Rebuild the header with `node tools/build.js` after modifying the controller.

From the repository root with Node and PlatformIO Core installed, run the following commands.

~~~sh
node tools/build.js
pio run -d boards -e esp32-c3
pio run -d boards -e stm32f4
~~~

| Environment | Board definition |
| --- | --- |
| esp32-c3 | [ESP32-C3-DevKitM-1](https://docs.platformio.org/en/latest/boards/espressif32/esp32-c3-devkitm-1.html) |
| stm32f4 | [NUCLEO-F401RE](https://docs.platformio.org/en/latest/boards/ststm32/nucleo_f401re.html) |

Only upload to the matching development board, with actuators disconnected and after backing up any firmware you need. Upload replaces firmware. For a matching board use `pio run -d boards -e esp32-c3 -t upload` or select the stm32f4 environment instead. Open a serial monitor at 115200 baud. Account for the board's serial port and reset behavior.

Columns are sequence, distance in mm, valid flag, computed duty, missed periods and error line. Match by sequence modulo six because the first lines may arrive before the monitor opens.

| Index | mm | Valid | Expected duty |
| ---: | ---: | ---: | ---: |
| 0 | 420 | 1 | 135 |
| 1 | 150 | 1 | 0 |
| 2 | 660 | 1 | 255 |
| 3 | 420 | 0 | 0 |
| 4 | 90 | 1 | 0 |
| 5 | 380 | 1 | 115 |

Record board revision, framework, build flags, errors and missed intervals. Save at least ten complete cycles to a text file and run `node tools/verify-serial.js capture.csv`. This fixture does not measure deadline guarantees or demonstrate a physical robot.

## Replaying a firmware loop

For repeatable tests the preview used PlatformIO Espressif 32 9.0.0 with Arduino 4.0.0 and ST STM32 20.1.0 with Arduino 3.1.0. With all four firmware ELF files present, including the two inference builds below, install the Python requirements in tests/requirements.txt and run the following from the project root.

~~~sh
python tests/boards.py
~~~

The replay uses the compiler's symbol names, the firmware ABI and synthetic time. Other SDK versions may require updates to the harness. No flash operation is performed.

## Serial inference

Two additional environments compile the [16-channel model](../examples/bench16.rai) for the same boards. The AI sketch accepts signed bytes over serial and returns a label, peak score and elapsed microseconds. The sketch has no motor control or GPIO outputs. Each environment builds a separate firmware image.

~~~sh
node tools/build.js
pio run -d boards -e esp32-c3-ai
pio run -d boards -e stm32f4-ai
~~~

| Board | Inference environment | Linked static RAM | Flash |
| --- | --- | ---: | ---: |
| ESP32-C3-DevKitM-1 | esp32-c3-ai | 14,160 B | 277,997 B |
| NUCLEO-F401RE | stm32f4-ai | 1,264 B | 11,604 B |

These PlatformIO figures include the Arduino framework with the SDKs listed above. Runtime stack usage and free heap require separate measurements. All four builds passed. The linked loops were replayed in Unicorn, with serial and the microsecond clock stubbed. Each inference image passed 256 split requests and checks for invalid messages, recovery and counter rollover. No board was attached during release testing.

### From a real serial port

Use a matching development board with actuators disconnected. An upload replaces existing firmware. Keep a backup if needed. Select the matching environment and port in PlatformIO, then upload the AI sketch for that board. Close other serial monitors before testing. The host script requires Node, Python 3.10+ and pyserial. Opening the serial port can reset the board. Replace COM5 with the actual port of the prepared device.

~~~sh
python -m pip install -r tools/requirements-serial.txt
python -m serial.tools.list_ports
python tools/board_check.py --port COM5 --count 256 --save capture.csv
python tools/board_check.py --replay capture.csv
~~~

Only the named port is opened. The first step on the wire is a version handshake. The host checks both outputs and the sequence number against a deterministic Rai VM run. Only verified responses are saved, with exclusive file creation. A missing or corrupt record stops the check. Replay uses the recorded frame count and recreates inputs from the same seed. Retain the board revision, SDK, clock settings and commit with each capture. A timer value of zero can reflect clock resolution. The timing covers one kernel call, excluding serial transit.

### Without a board

The virtual test uses a POSIX pseudo-terminal, the real Python client and the compiled sketch with host serial functions. It needs a C++17 compiler and pyserial. The ELF replay uses the four PlatformIO builds and the Python packages in tests/requirements.txt. Both tests have synthetic clocks.

~~~sh
python tests/serial_link.py
python tests/boards.py
~~~

### Wire format

Use 115200 baud, 8N1, ASCII, LF endings and one outstanding request. Send a question mark followed by LF for the RAI7,16 greeting. A request starts with R followed by 38 uppercase hex digits representing a two-byte big-endian sequence, 16 two's-complement signed bytes and the XOR of the preceding 18 bytes. End with LF. A successful reply has five comma-separated fields R, sequence, label, peak and microseconds. Errors begin with E. The receiver discards an overlong line through its next LF. This protocol is for a local test bench.

## Direct ESP32-C3 wheel demo

From the checkout root, run the following with PlatformIO and the ESP32 toolchain available.

~~~sh
node tools/build.js
pio run -d boards -e esp32-c3-direct
~~~

The build uses the generated `wheels.S` from [wheels.rai](../examples/wheels.rai). Its Arduino wrapper supplies synthetic readings at a requested 10 ms interval. It writes only to the serial port. The test hooks the clock and reporting boundary of the linked firmware while running the actual kernel instructions.

For a physical check, use a dedicated compatible development board. Uploading firmware replaces its previous application. Confirm its identity and port first. To collect real output after uploading the PlatformIO project, capture at least 60 consecutive full lines at 115200 baud as plain CSV without a header or boot messages. Each row contains sequence, speed, steering, valid, left, right and status.

~~~sh
node tools/verify-wheels.js wheels.csv
~~~

The verifier checks the sequence, synthetic inputs, both outputs and status. It does not assert clock accuracy, motor behavior or electrical performance. To run `python tests/boards.py`, first build all five environments including esp32-c3-direct.
