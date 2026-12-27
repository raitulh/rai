/* Rai 0.10.0-alpha.1. Q16.16 fields use signed raw integer storage. */
#define RAI_SCRATCH_BYTES 128UL
#define RAI_CONSTANT_BYTES 256UL
#define RAI_SCRATCH_WORDS 32UL
#include <stdint.h>
#include <float.h>
#ifndef RAI_TRACE
#define RAI_TRACE(line, value) ((void)(value))
#endif
#define RAI_PERIOD_US 0UL
typedef union { int32_t i; float f; } RaiSlot;
#ifdef RAI_ACCEL_I8
int32_t RAI_ACCEL_I8(const RaiSlot*,const RaiSlot*,RaiSlot*,uint32_t,uint32_t,uint32_t);
#endif
typedef struct {
    int8_t p0_x0;
    int8_t p1_x1;
    int8_t p2_x2;
    int8_t p3_x3;
    int8_t p4_x4;
    int8_t p5_x5;
    int8_t p6_x6;
    int8_t p7_x7;
    int8_t p8_x8;
    int8_t p9_x9;
    int8_t p10_x10;
    int8_t p11_x11;
    int8_t p12_x12;
    int8_t p13_x13;
    int8_t p14_x14;
    int8_t p15_x15;
} RaiInputs;
typedef struct {
    int32_t p0_label;
    int32_t p1_peak;
} RaiOutputs;
typedef struct {
    uint8_t unused;
} RaiState;
#define RAI_DEFAULT_INPUTS { -8, -7, -6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6, 7 }
#define RAI_DEFAULT_STATE { 0 }
int32_t rai_tick(const RaiInputs *in, RaiOutputs *out, RaiState *state);
int32_t rai_tick_into(const RaiInputs *in, RaiOutputs *out, RaiState *state, RaiSlot *r, uint32_t words) {
    if (!in || !out || !state || !r) return -2;
    if (words < RAI_SCRATCH_WORDS) return -3;
    typedef char RaiStorageCheck[sizeof(RaiSlot)*RAI_SCRATCH_WORDS==RAI_SCRATCH_BYTES ? 1 : -1];
    (void)sizeof(RaiStorageCheck);
    int64_t w=0; uint32_t fuel=1000000UL;
    (void)w; (void)fuel; (void)r; (void)in; (void)out; (void)state;
    static const int8_t rai_d32[] = {-7, 3, -15, 5, -11, 3, 13, -3, -4, -6, -6, 14, -13, 4, -2, 10, 12, -10, -7, 13, -2, -5, 9, -16, -11, 13, 3, 11, 10, -8, -10, 2, 6, 14, 13, 0, 3, -7, -1, -11, 0, 4, 9, -14, -11, -14, 7, -2, 2, 0, -6, -10, -7, -12, -15, 11, -12, 14, -12, -16, 7, 9, -2, -4, 0, 13, 16, -4, -15, -16, -5, 2, 10, 14, 16, 2, -4, -16, 3, -6, -9, 8, 0, 10, 2, -1, 10, -14, -1, 6, -11, -4, 16, 3, -15, 2, 5, -3, 13, -6, -9, 6, -8, -11, -13, 2, -2, 12, -14, 6, 14, -12, 8, -5, 16, -16, 11, 3, 2, -5, -10, -10, -11, -1, -11, 4, -5, 13, 9, 3, -14, -8, 12, 13, 9, 8, 16, -16, 10, 0, 1, -13, -4, -9, 6, 1, -15, 5, -4, -8, 10, -13, 9, 6, -16, -3, -10, 15, 12, -1, -16, -3, -4, 8, -3, -3, -5, -8, 14, 3, 2, -14, -9, 15, 12, 16, -9, -10, 7, -1, -12, 16, -15, 1, 12, 11, -10, -10, -3, -7, -7, -4, 1, -7, -2, -4, -10, 11, 14, 0, -13, -4, -16, -11, 1, -8, -10, -1, -14, -7, -3, 0, 8, 2, 0, 11, 7, 2, 10, 15, -5, -2, 2, -1, -7, -6, 4, 12, 10, -14, -5, -15, 6, -10, 0, -16, 7, 3, -8, 2, 3, -5, 9, -5, -14, -1, 5, 10, -11, -13, -8, -7, -16, -9, -3, 6};
    (void)rai_d32;
    /* read at line 2 */
    if (fuel < 1U) return 2;
    fuel -= 1U;
    r[0].i = in->p0_x0;
    /* read at line 3 */
    if (fuel < 1U) return 3;
    fuel -= 1U;
    r[1].i = in->p1_x1;
    /* read at line 4 */
    if (fuel < 1U) return 4;
    fuel -= 1U;
    r[2].i = in->p2_x2;
    /* read at line 5 */
    if (fuel < 1U) return 5;
    fuel -= 1U;
    r[3].i = in->p3_x3;
    /* read at line 6 */
    if (fuel < 1U) return 6;
    fuel -= 1U;
    r[4].i = in->p4_x4;
    /* read at line 7 */
    if (fuel < 1U) return 7;
    fuel -= 1U;
    r[5].i = in->p5_x5;
    /* read at line 8 */
    if (fuel < 1U) return 8;
    fuel -= 1U;
    r[6].i = in->p6_x6;
    /* read at line 9 */
    if (fuel < 1U) return 9;
    fuel -= 1U;
    r[7].i = in->p7_x7;
    /* read at line 10 */
    if (fuel < 1U) return 10;
    fuel -= 1U;
    r[8].i = in->p8_x8;
    /* read at line 11 */
    if (fuel < 1U) return 11;
    fuel -= 1U;
    r[9].i = in->p9_x9;
    /* read at line 12 */
    if (fuel < 1U) return 12;
    fuel -= 1U;
    r[10].i = in->p10_x10;
    /* read at line 13 */
    if (fuel < 1U) return 13;
    fuel -= 1U;
    r[11].i = in->p11_x11;
    /* read at line 14 */
    if (fuel < 1U) return 14;
    fuel -= 1U;
    r[12].i = in->p12_x12;
    /* read at line 15 */
    if (fuel < 1U) return 15;
    fuel -= 1U;
    r[13].i = in->p13_x13;
    /* read at line 16 */
    if (fuel < 1U) return 16;
    fuel -= 1U;
    r[14].i = in->p14_x14;
    /* read at line 17 */
    if (fuel < 1U) return 17;
    fuel -= 1U;
    r[15].i = in->p15_x15;
    /* pack at line 18 */
    if (fuel < 16U) return 18;
    fuel -= 16U;
    r[16+(0)].i = r[0].i;
    r[16+(1)].i = r[1].i;
    r[16+(2)].i = r[2].i;
    r[16+(3)].i = r[3].i;
    r[16+(4)].i = r[4].i;
    r[16+(5)].i = r[5].i;
    r[16+(6)].i = r[6].i;
    r[16+(7)].i = r[7].i;
    r[16+(8)].i = r[8].i;
    r[16+(9)].i = r[9].i;
    r[16+(10)].i = r[10].i;
    r[16+(11)].i = r[11].i;
    r[16+(12)].i = r[12].i;
    r[16+(13)].i = r[13].i;
    r[16+(14)].i = r[14].i;
    r[16+(15)].i = r[15].i;
    /* data at line 19 */
    if (fuel < 256U) return 19;
    fuel -= 256U;
    /* matmul at line 20 */
    if (fuel < 256U) return 20;
    fuel -= 256U;
    for (uint32_t j=0; j<16U; ++j) {
    if (r[16+(j)].i < (-128) || r[16+(j)].i > 127) return 20;
    }
    #ifdef RAI_ACCEL_I8
    {
    static const RaiSlot wide32[] = {{-7}, {3}, {-15}, {5}, {-11}, {3}, {13}, {-3}, {-4}, {-6}, {-6}, {14}, {-13}, {4}, {-2}, {10}, {12}, {-10}, {-7}, {13}, {-2}, {-5}, {9}, {-16}, {-11}, {13}, {3}, {11}, {10}, {-8}, {-10}, {2}, {6}, {14}, {13}, {0}, {3}, {-7}, {-1}, {-11}, {0}, {4}, {9}, {-14}, {-11}, {-14}, {7}, {-2}, {2}, {0}, {-6}, {-10}, {-7}, {-12}, {-15}, {11}, {-12}, {14}, {-12}, {-16}, {7}, {9}, {-2}, {-4}, {0}, {13}, {16}, {-4}, {-15}, {-16}, {-5}, {2}, {10}, {14}, {16}, {2}, {-4}, {-16}, {3}, {-6}, {-9}, {8}, {0}, {10}, {2}, {-1}, {10}, {-14}, {-1}, {6}, {-11}, {-4}, {16}, {3}, {-15}, {2}, {5}, {-3}, {13}, {-6}, {-9}, {6}, {-8}, {-11}, {-13}, {2}, {-2}, {12}, {-14}, {6}, {14}, {-12}, {8}, {-5}, {16}, {-16}, {11}, {3}, {2}, {-5}, {-10}, {-10}, {-11}, {-1}, {-11}, {4}, {-5}, {13}, {9}, {3}, {-14}, {-8}, {12}, {13}, {9}, {8}, {16}, {-16}, {10}, {0}, {1}, {-13}, {-4}, {-9}, {6}, {1}, {-15}, {5}, {-4}, {-8}, {10}, {-13}, {9}, {6}, {-16}, {-3}, {-10}, {15}, {12}, {-1}, {-16}, {-3}, {-4}, {8}, {-3}, {-3}, {-5}, {-8}, {14}, {3}, {2}, {-14}, {-9}, {15}, {12}, {16}, {-9}, {-10}, {7}, {-1}, {-12}, {16}, {-15}, {1}, {12}, {11}, {-10}, {-10}, {-3}, {-7}, {-7}, {-4}, {1}, {-7}, {-2}, {-4}, {-10}, {11}, {14}, {0}, {-13}, {-4}, {-16}, {-11}, {1}, {-8}, {-10}, {-1}, {-14}, {-7}, {-3}, {0}, {8}, {2}, {0}, {11}, {7}, {2}, {10}, {15}, {-5}, {-2}, {2}, {-1}, {-7}, {-6}, {4}, {12}, {10}, {-14}, {-5}, {-15}, {6}, {-10}, {0}, {-16}, {7}, {3}, {-8}, {2}, {3}, {-5}, {9}, {-5}, {-14}, {-1}, {5}, {10}, {-11}, {-13}, {-8}, {-7}, {-16}, {-9}, {-3}, {6}};
    if (RAI_ACCEL_I8(&r[16],wide32,&r[0],1,16,16)!=0) return 20;
    }
    #else
    for (uint32_t i=0; i<1U; ++i) {
    for (uint32_t j=0; j<16U; ++j) {
    r[0+(i*16+j)].i=r[16+(i*16)].i*rai_d32[j];
    }
    for(uint32_t k=1; k<16U; ++k){
    const int32_t x=r[16+(i*16+k)].i;
    for (uint32_t j=0; j<16U; ++j) {
    r[0+(i*16+j)].i+=x*rai_d32[k*16+j];
    }
    }
    }
    #endif
    /* argmax at line 21 */
    if (fuel < 16U) return 21;
    fuel -= 16U;
    r[16].i = 0;
    for (uint32_t j=0; j<16U; ++j) {
    if (r[0+(j)].i > r[0+(r[16].i)].i) r[16].i=(int32_t)j;
    }
    /* store at line 21 */
    if (fuel < 1U) return 21;
    fuel -= 1U;
    r[17].i = r[16].i;
    /* at at line 22 */
    if (fuel < 1U) return 22;
    fuel -= 1U;
    if (r[17].i < (0) || r[17].i > 15) return 22;
    r[16].i = r[0+(r[17].i)].i;
    /* store at line 22 */
    if (fuel < 1U) return 22;
    fuel -= 1U;
    r[0].i = r[16].i;
    out->p0_label = (int32_t)r[17].i;
    out->p1_peak = (int32_t)r[0].i;
    return 0;
}
int32_t rai_tick(const RaiInputs *in, RaiOutputs *out, RaiState *state) {
    RaiSlot scratch[RAI_SCRATCH_WORDS];
    return rai_tick_into(in, out, state, scratch, RAI_SCRATCH_WORDS);
}
int32_t rai_step(const RaiInputs *in, RaiOutputs *out) { RaiState s = RAI_DEFAULT_STATE; return rai_tick(in, out, &s); }
