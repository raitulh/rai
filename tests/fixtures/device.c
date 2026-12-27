
#include <assert.h>
typedef struct {
    int reads, writes, faults, fail_read, fail_write;
    int32_t input, last, error;
} Fake;

static int sample(void *ctx, RaiInputs *in) {
    Fake *f = (Fake *)ctx;
    ++f->reads;
    in->p0_v = f->input;
    return f->fail_read;
}
static int publish(void *ctx, const RaiOutputs *out) {
    Fake *f = (Fake *)ctx;
    ++f->writes;
    if (f->fail_write) return 1;
    f->last = out->p0_sumOut;
    return 0;
}
static void fault(void *ctx, int32_t status) {
    Fake *f = (Fake *)ctx;
    ++f->faults;
    f->error = status;
}
int main(void) {
    Fake f = {0,0,0,0,0,3,0,0};
    RaiIO io = {&f,sample,publish,fault};
    RaiDevice d = RAI_DEVICE_INIT;
    const uint32_t start = UINT32_MAX-5000U;
    assert(rai_device_poll(&d,0,start)==RAI_BAD_IO);
    assert(rai_device_poll(&d,&io,start)==0 && f.last==3);
    assert(rai_device_poll(&d,&io,start+9999U)==RAI_EARLY && f.reads==1);
    f.fail_read=1;
    assert(rai_device_poll(&d,&io,start+10000U)==RAI_READ_FAILED);
    assert(f.faults==1 && f.error==RAI_READ_FAILED && f.writes==1);
    f.fail_read=0;
    f.input=-1;
    assert(rai_device_poll(&d,&io,start+10000U)==5 && f.error==5);
    assert(f.faults==2 && f.writes==1 && d.state.p0_total==3);
    f.input=7;
    f.fail_write=1;
    assert(rai_device_poll(&d,&io,start+10000U)==RAI_WRITE_FAILED);
    assert(f.faults==3 && f.writes==2 && d.state.p0_total==3 && d.last==start);
    f.fail_write=0;
    assert(rai_device_poll(&d,&io,start+30001U)==0);
    assert(f.last==10 && d.missed==2 && d.last==start+30000U);
    assert(rai_device_poll(&d,&io,start+39999U)==RAI_EARLY);
    assert(rai_device_poll(&d,&io,start+40000U)==0 && f.last==17 && d.missed==0);
    return 0;
}
