#if !defined(RAI_SERIAL_AI) && !defined(RAI_DIRECT_RV32)
// Serial bench demonstration. No actuator or GPIO writes.
#include <Arduino.h>
#include "robot.h"

static RaiDevice device = RAI_DEVICE_INIT;
static const uint16_t samples[] = {420, 150, 660, 420, 90, 380};
static uint32_t sequence = 0;
static RaiInputs inputs = RAI_DEFAULT_INPUTS;
static uint8_t duty = 0;

static int sample(void *, RaiInputs *in) {
  const uint32_t index = sequence % 6;
  in->p0_distance = samples[index];
  in->p1_valid = index == 3 ? 0 : 1;
  inputs = *in;
  return 0;
}

static int publish(void *, const RaiOutputs *out) {
  duty = out->p0_pwm;
  return 0;
}

static void fault(void *, int32_t) { duty = 0; }
static const RaiIO io = {nullptr, sample, publish, fault};

void setup() { Serial.begin(115200); }

void loop() {
  int32_t err = rai_device_poll(&device, &io, micros());
  if (err == RAI_EARLY) return;
  Serial.print(sequence);
  Serial.print(',');
  Serial.print(inputs.p0_distance);
  Serial.print(',');
  Serial.print(inputs.p1_valid);
  Serial.print(',');
  Serial.print(duty);
  Serial.print(',');
  Serial.print(err ? 0 : device.missed);
  Serial.print(',');
  Serial.println(err);
  if (!err) ++sequence;
}
#endif
