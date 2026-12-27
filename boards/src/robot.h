#ifndef RAI_DEVICE_H
#define RAI_DEVICE_H
/* Rai 0.10.0-alpha.1. Q16.16 fields use signed raw integer storage. */
#define RAI_SCRATCH_BYTES 24UL
#define RAI_CONSTANT_BYTES 0UL
#define RAI_SCRATCH_WORDS 6UL
#include <stdint.h>
#include <float.h>
#ifndef RAI_TRACE
#define RAI_TRACE(line, value) ((void)(value))
#endif
#define RAI_PERIOD_US 10000UL
typedef union { int32_t i; float f; } RaiSlot;
typedef struct {
    uint16_t p0_distance; /* mm */
    uint8_t p1_valid;
} RaiInputs;
typedef struct {
    uint8_t p0_pwm;
} RaiOutputs;
typedef struct {
    uint8_t unused;
} RaiState;
#define RAI_DEFAULT_INPUTS { 420, 1 }
#define RAI_DEFAULT_STATE { 0 }
int32_t rai_tick(const RaiInputs *in, RaiOutputs *out, RaiState *state);
int32_t rai_tick_into(const RaiInputs *in, RaiOutputs *out, RaiState *state, RaiSlot *r, uint32_t words) {
    if (!in || !out || !state || !r) return -2;
    if (words < RAI_SCRATCH_WORDS) return -3;
    typedef char RaiStorageCheck[sizeof(RaiSlot)*RAI_SCRATCH_WORDS==RAI_SCRATCH_BYTES ? 1 : -1];
    (void)sizeof(RaiStorageCheck);
    int64_t w=0; uint32_t fuel=1000000UL;
    (void)w; (void)fuel; (void)r; (void)in; (void)out; (void)state;
    /* read at line 1 */
    if (fuel < 1U) return 1;
    fuel -= 1U;
    r[0].i = in->p0_distance;
    /* read at line 2 */
    if (fuel < 1U) return 2;
    fuel -= 1U;
    r[1].i = in->p1_valid;
    /* lit at line 4 */
    if (fuel < 1U) return 4;
    fuel -= 1U;
    r[2].i = 0;
    /* store at line 4 */
    if (fuel < 1U) return 4;
    fuel -= 1U;
    if (r[2].i < (0) || r[2].i > 255) return 4;
    r[3].i = r[2].i;
    /* lit at line 5 */
    if (fuel < 1U) return 5;
    fuel -= 1U;
    r[2].i = 1;
    /* == at line 5 */
    if (fuel < 1U) return 5;
    fuel -= 1U;
    r[4].i = r[1].i == r[2].i;
    /* bool at line 5 */
    if (fuel < 1U) return 5;
    fuel -= 1U;
    r[2].i = !!r[4].i;
    /* jz at line 5 */
    if (fuel < 1U) return 5;
    fuel -= 1U;
    if (!r[2].i) goto L11;
    /* lit at line 5 */
    if (fuel < 1U) return 5;
    fuel -= 1U;
    r[4].i = 150;
    /* > at line 5 */
    if (fuel < 1U) return 5;
    fuel -= 1U;
    r[5].i = r[0].i > r[4].i;
    /* bool at line 5 */
    if (fuel < 1U) return 5;
    fuel -= 1U;
    r[2].i = !!r[5].i;
L11:
    /* jz at line 5 */
    if (fuel < 1U) return 5;
    fuel -= 1U;
    if (!r[2].i) goto L19;
    /* lit at line 6 */
    if (fuel < 1U) return 6;
    fuel -= 1U;
    r[2].i = 150;
    /* - at line 6 */
    if (fuel < 1U) return 6;
    fuel -= 1U;
    w = (int64_t)r[0].i - r[2].i;
    if (w < INT32_MIN || w > INT32_MAX) return 6;
    r[4].i = (int32_t)w;
    /* raw at line 6 */
    if (fuel < 1U) return 6;
    fuel -= 1U;
    r[0].i = r[4].i;
    /* lit at line 6 */
    if (fuel < 1U) return 6;
    fuel -= 1U;
    r[2].i = 2;
    /* / at line 6 */
    if (fuel < 1U) return 6;
    fuel -= 1U;
    if (r[2].i == 0) return 6;
    w = (int64_t)r[0].i / r[2].i;
    if (w < INT32_MIN || w > INT32_MAX) return 6;
    r[4].i = (int32_t)w;
    /* sat8 at line 6 */
    if (fuel < 1U) return 6;
    fuel -= 1U;
    r[0].i = r[4].i < 0 ? 0 : (r[4].i > 255 ? 255 : r[4].i);
    /* store at line 6 */
    if (fuel < 1U) return 6;
    fuel -= 1U;
    if (r[0].i < (0) || r[0].i > 255) return 6;
    r[3].i = r[0].i;
L19:
    /* lit at line 8 */
    if (fuel < 1U) return 8;
    fuel -= 1U;
    r[0].i = 1;
    /* == at line 8 */
    if (fuel < 1U) return 8;
    fuel -= 1U;
    r[2].i = r[1].i == r[0].i;
    /* bool at line 8 */
    if (fuel < 1U) return 8;
    fuel -= 1U;
    r[0].i = !!r[2].i;
    /* jnz at line 8 */
    if (fuel < 1U) return 8;
    fuel -= 1U;
    if (r[0].i) goto L26;
    /* lit at line 8 */
    if (fuel < 1U) return 8;
    fuel -= 1U;
    r[1].i = 0;
    /* == at line 8 */
    if (fuel < 1U) return 8;
    fuel -= 1U;
    r[2].i = r[3].i == r[1].i;
    /* bool at line 8 */
    if (fuel < 1U) return 8;
    fuel -= 1U;
    r[0].i = !!r[2].i;
L26:
    /* check at line 8 */
    if (fuel < 1U) return 8;
    fuel -= 1U;
    if (!r[0].i) return 8;
    out->p0_pwm = (uint8_t)r[3].i;
    return 0;
}
int32_t rai_tick(const RaiInputs *in, RaiOutputs *out, RaiState *state) {
    RaiSlot scratch[RAI_SCRATCH_WORDS];
    return rai_tick_into(in, out, state, scratch, RAI_SCRATCH_WORDS);
}
int32_t rai_step(const RaiInputs *in, RaiOutputs *out) { RaiState s = RAI_DEFAULT_STATE; return rai_tick(in, out, &s); }

typedef struct { uint32_t last; uint8_t started; } RaiClock;
/* 0 committed, -1 not due, positive source line on failure. Poll at least once per counter wrap. */
int32_t rai_poll(uint32_t now, RaiClock *clock, const RaiInputs *in, RaiOutputs *out, RaiState *state, uint32_t *missed) {
    if (!clock || !in || !out || !state || !missed) return -2;
    uint32_t elapsed = now - clock->last;
    *missed = 0;
    if (clock->started && elapsed < RAI_PERIOD_US) return -1;
    int32_t err = rai_tick(in, out, state);
    if (err) return err;
    if (clock->started) *missed = elapsed / RAI_PERIOD_US - 1;
    clock->last = clock->started ? now - elapsed % RAI_PERIOD_US : now;
    clock->started = 1;
    return 0;
}

/* Synchronous callbacks return zero for success. Fill every input on success.
   On a fault the callback owns device-specific recovery. Never retain pointers.
   Do not call rai_device_poll recursively or from concurrent contexts. */
typedef struct {
    void *context;
    int (*read)(void *, RaiInputs *);
    int (*write)(void *, const RaiOutputs *);
    void (*fault)(void *, int32_t);
} RaiIO;
typedef struct {
    RaiState state;
    uint32_t last;
    uint32_t missed;
    uint8_t started;
} RaiDevice;
#define RAI_DEVICE_INIT { RAI_DEFAULT_STATE, 0, 0, 0 }
enum { RAI_EARLY=-1, RAI_BAD_IO=-2, RAI_READ_FAILED=-3, RAI_WRITE_FAILED=-4 };
static inline int32_t rai_device_poll(RaiDevice *device, const RaiIO *io, uint32_t now) {
    if (!device || !io || !io->read || !io->write || !io->fault) return RAI_BAD_IO;
    uint32_t elapsed = now - device->last;
    if (device->started && elapsed < RAI_PERIOD_US) return RAI_EARLY;
    RaiInputs in = RAI_DEFAULT_INPUTS;
    RaiState pending = device->state;
    RaiOutputs out = {0};
    int32_t status = io->read(io->context, &in) ? RAI_READ_FAILED : 0;
    if (!status) status = rai_tick(&in, &out, &pending);
    if (!status && io->write(io->context, &out)) status = RAI_WRITE_FAILED;
    if (status) {
        io->fault(io->context, status);
        return status;
    }
    device->state = pending;
    device->missed = device->started ? elapsed / RAI_PERIOD_US - 1 : 0;
    device->last = device->started ? now - elapsed % RAI_PERIOD_US : now;
    device->started = 1;
    return 0;
}
#endif
