'use strict';
const { generateC, cname } = require('./c99');
const { ranges } = require('./math');

// One complete comma-separated row per tick. Never hold the whole stream in memory.
function streamHost(p) {
  const read = p.inputs.map((x, i) => {
    const name = 'in.' + cname(x, i);
    const [min, max] = ranges.get(x.type);
    const sep = i + 1 === p.inputs.length ? 'end' : "','";
    const parse =
      x.type === 'q16'
        ? 'double number=strtod(s,&tail); if(!(number>=-32769.0 && number<=32768.0)) goto invalid; double v=trunc(number*65536.0); if(!(v>=-2147483648.0 && v<=2147483647.0)) goto invalid;'
        : x.type === 'f32'
          ? 'float v=strtof(s,&tail); if(!isfinite(v)) goto invalid;'
          : 'long long v=strtoll(s,&tail,10); if(errno || v<(' +
            min +
            ') || v>' +
            max +
            ') goto invalid;';
    return `    col=${i + 1}; if(field(s)!=${sep}) goto invalid;
    { char *tail; errno=0; ${parse}
      if(tail==s || *tail) goto invalid;
      ${name}=v; }`;
  });
  const write = p.outputs.map(
    (x, i) =>
      '    if(printf("' +
      (i ? ',' : '') +
      '%.17g",(double)out.' +
      cname(x, i) +
      (x.type === 'q16' ? '/65536.0' : '') +
      ')<0) return 3;',
  );
  return String.raw`#include <stdio.h>
#include <stdlib.h>
#include <errno.h>
#include <math.h>
#define RAI_TRACE(line,val) fprintf(stderr,"L%ld %.17g\n",(long)(line),(double)(val))
${generateC(p)}
enum { end = 256 };
static int field(char *s) {
    unsigned n=0;
    int c;
    while((c=getchar())!=EOF && c!=',' && c!='\r' && c!='\n'){
        if(n>=127 || !((c>='0' && c<='9') || c=='+' || c=='-' || c=='.' || c=='e' || c=='E')) return -1;
        s[n++]=(char)c;
    }
    if(ferror(stdin) || (c=='\r' && getchar()!='\n')) return -1;
    s[n]=0;
    return c==',' ? ',' : end;
}
int main(int argc,char **argv) {
    (void)argv;
    if(argc!=1) return 2;
    RaiState state=RAI_DEFAULT_STATE;
    RaiInputs in=RAI_DEFAULT_INPUTS;
    RaiOutputs out={0};
    unsigned long long row=0;
    unsigned col=1;
    char s[128];
    int first;
    while((first=getchar())!=EOF) {
        if(ungetc(first,stdin)==EOF) return 3;
        ++row;
${read.join('\n') || '    if(field(s)!=end || *s) goto invalid;'}
        int32_t err=rai_tick(&in,&out,&state);
        if(err){fprintf(stderr,"Row %llu: Rai error at line %ld\n",row,(long)err);return 1;}
${write.join('\n')}
        if(putchar('\n')==EOF || fflush(stdout)==EOF) return 3;
    }
    return ferror(stdin)?3:0;
invalid:
    fprintf(stderr,"Invalid input at row %llu, field %u\n",row,col);
    return 2;
}
`;
}
module.exports = { streamHost };
