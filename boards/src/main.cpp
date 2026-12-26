#ifndef RAI_SERIAL_AI
// Serial bench demonstration. No actuator or GPIO writes.
#include <Arduino.h>
#include "robot.h"

static RaiState memory = RAI_DEFAULT_STATE;
static RaiClock timer = {0,0};
static RaiOutputs demand = {0};
static const uint16_t samples[] = {420, 150, 660, 420, 90, 380};
static uint32_t sequence = 0;

void setup() { Serial.begin(115200); }

void loop() {
  const uint32_t index = sequence % 6;
  RaiInputs inputs = RAI_DEFAULT_INPUTS;
  inputs.p0_distance = samples[index];
  inputs.p1_valid = index == 3 ? 0 : 1;
  uint32_t missed = 0;
  int32_t err = rai_poll(micros(), &timer, &inputs, &demand, &memory, &missed);
  if (err == -1) return;
  Serial.print(sequence);
  Serial.print(',');
  Serial.print(inputs.p0_distance);
  Serial.print(',');
  Serial.print(inputs.p1_valid);
  Serial.print(',');
  Serial.print(err ? 0 : demand.p0_pwm);
  Serial.print(',');
  Serial.print(missed);
  Serial.print(',');
  Serial.println(err);
  if (!err) ++sequence;
}
#endif
