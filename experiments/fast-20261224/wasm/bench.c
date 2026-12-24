#define _POSIX_C_SOURCE 200809L
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <assert.h>
typedef struct {uint32_t value,info;} Cell;
extern uint32_t run(Cell*,Cell*,uintptr_t*,Cell*);
static double now(clockid_t id){struct timespec t;clock_gettime(id,&t);return t.tv_sec+t.tv_nsec/1e9;}
int main(int argc,char**argv){
 int g=atoi(argv[2]),kind=atoi(argv[1]);assert(g>0&&g<=1000000&&kind>=0&&kind<=3);
 Cell* base=calloc(1,64*1024*1024);assert(base);Cell* code=base+16384;
 Cell* leaf=code+4*g+1;Cell* tos=leaf+512;uintptr_t* csp=(uintptr_t*)(tos+512);
 // Isolated arithmetic validation: push 1, add to preexisting 1, return.
 code[0]=(Cell){1,1};code[1]=(Cell){0,2};code[2]=(Cell){0,0};*tos=(Cell){1,1};assert(run(code,tos,csp,code)==44);assert(tos->value==2);*tos=(Cell){0,0};
 for(int j=0;j<g;j++){
  if(kind==0){code[4*j]=(Cell){1,1};code[4*j+1]=(Cell){1,1};code[4*j+2]=(Cell){0,2};code[4*j+3]=(Cell){0,3};}
  if(kind==1){for(int k=0;k<4;k++)code[4*j+k]=(Cell){0,5};}
  if(kind==2){for(int k=0;k<4;k++)code[4*j+k]=(Cell){0,k%2?3:4};}
  if(kind==3)code[j]=(Cell){(uint32_t)((char*)leaf-(char*)code),6};
 }
 code[(kind==3?1:4)*g]=(Cell){0,0};leaf[0]=(Cell){1,1};leaf[1]=(Cell){0,3};leaf[2]=(Cell){0,0};
 if(kind==1){*tos=(Cell){29,1};tos[-1]=(Cell){17,1};}if(kind==2)*tos=(Cell){42,1};
 uint32_t expected=42+tos->value+tos[-1].value;
 int rounds=10000000/g;uint64_t count=(4ULL*g+1)*rounds;
 for(int sample=-2;sample<5;sample++){
  uint64_t sum=0;double c=now(CLOCK_PROCESS_CPUTIME_ID),t=now(CLOCK_MONOTONIC);
  for(int j=0;j<rounds;j++)sum+=run(code,tos,csp,code);
  double w=now(CLOCK_MONOTONIC)-t,cpu=now(CLOCK_PROCESS_CPUTIME_ID)-c;
  assert(sum==(uint64_t)expected*rounds&&tos[1].value==0&&tos[1].info==0&&tos[2].value==0&&tos[2].info==0&&csp[1]==0);
  assert(tos->value==(kind==1?29:kind==2?42:0)&&tos[-1].value==(kind==1?17:0));
  if(sample>=0)printf("count=%llu wall=%.3f CPU=%.3f\n",(unsigned long long)count,count/w/1e6,count/cpu/1e6);
 }
 free(base);
}
