# A robot controller on the serial bench

Two PlatformIO environments exercise the same generated C99 kernel using the Arduino framework. The sketch cycles six synthetic sensor records every 10 ms and sends simulated PWM to serial. It writes no motor control pins. The input list and the C presenter are in [src/main.cpp](src/main.cpp). The [controller](../examples/robot.rai) is the source for [robot.h](src/robot.h).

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

For repeatable tests the preview used PlatformIO Espressif 32 9.0.0 with Arduino 4.0.0 and ST STM32 20.1.0 with Arduino 3.1.0. With both firmware ELF files present, install the Python requirements in tests/requirements.txt and run the following from the project root.

~~~sh
python tests/boards.py
~~~

The replay uses the compiler's symbol names, the firmware ABI and synthetic time. Other SDK versions may require updates to the harness. No flash operation is performed.
