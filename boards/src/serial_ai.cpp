// A request/reply inference sketch. No actuator pins or autonomous motion.
#ifdef RAI_SERIAL_AI
#include <Arduino.h>
#include "bench16.h"

// Stable boundaries for replay of the linked firmware with simulated UART and clock.
extern "C" __attribute__((noinline,used)) int rai_read_byte() { return Serial.read(); }
extern "C" __attribute__((noinline,used)) void rai_send(const char *s) { Serial.print(s); }

namespace {
char line[39]; // R, four hex digits for sequence, 32 for inputs, two for XOR
unsigned used;
bool discard;

int digit(char x) {
    if (x >= '0' && x <= '9') return x - '0';
    if (x >= 'A' && x <= 'F') return x - 'A' + 10;
    return -1;
}
char *decimal(char *out, uint32_t x) {
    char tmp[10];
    unsigned i = 0;
    do { tmp[i++] = (char)('0' + x % 10U); x /= 10U; } while (x);
    while (i) *out++ = tmp[--i];
    return out;
}
void request() {
    if (!discard && used == 1 && line[0] == '?') { rai_send("RAI7,16\n"); return; }
    if (discard || used != sizeof(line) || line[0] != 'R') { rai_send("E,frame\n"); return; }
    uint8_t packet[19], parity = 0;
    for (unsigned i = 0; i < sizeof(packet); ++i) {
        const int a = digit(line[1 + 2*i]), b = digit(line[2 + 2*i]);
        if (a < 0 || b < 0) { rai_send("E,hex\n"); return; }
        packet[i] = (uint8_t)(16*a + b);
        parity ^= packet[i];
    }
    if (parity) { rai_send("E,xor\n"); return; }
    int8_t x[16];
    for (unsigned i = 0; i < 16; ++i) {
        int v = packet[i+2];
        x[i] = (int8_t)(v < 128 ? v : v - 256);
    }
    const RaiInputs in = {x[0],x[1],x[2],x[3],x[4],x[5],x[6],x[7],
                          x[8],x[9],x[10],x[11],x[12],x[13],x[14],x[15]};
    RaiOutputs out = {};
    const uint32_t start = micros();
    const int32_t err = rai_step(&in, &out);
    const uint32_t elapsed = (uint32_t)micros() - start;
    if (err) { rai_send("E,kernel\n"); return; }
    char response[48];
    response[0] = 'R';
    response[1] = ',';
    char *p = decimal(response + 2, 256U*packet[0] + packet[1]);
    *p++ = ',';
    p = decimal(p, (uint32_t)out.p0_label);
    *p++ = ',';
    if (out.p1_peak < 0) *p++ = '-';
    const uint32_t magnitude = (uint32_t)out.p1_peak;
    p = decimal(p, out.p1_peak < 0 ? 0U - magnitude : magnitude);
    *p++ = ',';
    p = decimal(p, elapsed);
    *p++ = '\n'; *p = 0;
    rai_send(response);
}
}

void setup() { Serial.begin(115200); }
void loop() {
    // Bound the work for one call and handle fragmented messages.
    for (unsigned n = 0; n < 64; ++n) {
        const int c = rai_read_byte();
        if (c < 0) return;
        if (c == '\n') {
            request();
            discard = false;
            used = 0;
            return;
        }
        if (used < sizeof(line)) line[used++] = (char)c;
        else discard = true;
    }
}
#endif
