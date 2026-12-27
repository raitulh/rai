'use strict';
const { generateC } = require('./c99');

// Emit a single translation unit so simple microcontroller projects need no linker setup.
function sdk(p) {
  return `#ifndef RAI_DEVICE_H
#define RAI_DEVICE_H
${generateC(p)}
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
${
  p.periodUs
    ? `    uint32_t elapsed = now - device->last;
    if (device->started && elapsed < RAI_PERIOD_US) return RAI_EARLY;`
    : ''
}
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
${
  p.periodUs
    ? `    device->missed = device->started ? elapsed / RAI_PERIOD_US - 1 : 0;
    device->last = device->started ? now - elapsed % RAI_PERIOD_US : now;`
    : `    device->missed = 0;
    device->last = now;`
}
    device->started = 1;
    return 0;
}
#endif
`;
}
module.exports = { sdk };
