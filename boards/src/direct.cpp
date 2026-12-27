// Synthetic differential drive readings. Serial output only.
#ifdef RAI_DIRECT_RV32
#include <Arduino.h>
#include "wheels.h"

static int32_t scratch[WHEEL_SCRATCH_WORDS];
static int32_t state;
static uint32_t seq, last;
static bool started;

extern "C" __attribute__((noinline,used))
void rai_report(uint32_t id, const int32_t *in, const int32_t *out, int32_t err) {
  Serial.print(id);
  for (unsigned i=0; i<3; ++i) { Serial.print(','); Serial.print(in[i]); }
  for (unsigned i=0; i<2; ++i) { Serial.print(','); Serial.print(out[i]); }
  Serial.print(',');
  Serial.println(err);
}
void setup() { Serial.begin(115200); }
void loop() {
  const uint32_t now = micros();
  if (started && now - last < 10000u) return;
  last = started ? now - (now-last)%10000u : now;
  started = true;
  const int32_t in[] = {int32_t(seq*71u%601u)-300, int32_t(seq*29u%301u)-150, int32_t(seq%7u!=0)};
  int32_t out[2] = {};
  const int32_t status = rai_rv32_tick(in,out,&state,scratch,WHEEL_SCRATCH_WORDS);
  rai_report(seq++,in,out,status);
}
#endif
