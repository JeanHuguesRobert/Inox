typedef unsigned int u32;
typedef __UINTPTR_TYPE__ uptr;
typedef struct {u32 value,info;} Cell;
#define ARGS Cell*ip,Cell*tos,uptr*csp,Cell*base,Cell*initial,uptr*ctrl,u32 v,u32 i
#define PASS ip,tos,csp,base,initial,ctrl
static u32 dispatch(ARGS);
#define NEXT __attribute__((musttail)) return dispatch(PASS,0,0)
#define HANDLER(name,...) static u32 name(ARGS){__VA_ARGS__;NEXT;}
HANDLER(h_lit,*++tos=(Cell){v,i})
HANDLER(h_add,u32 a=tos->value;*tos--=(Cell){0,0};tos->value+=a)
HANDLER(h_drop,*tos--=(Cell){0,0})
HANDLER(h_dup,Cell a=*tos;*++tos=a)
HANDLER(h_swap,Cell a=*tos;*tos=tos[-1];tos[-1]=a)
HANDLER(h_call,*++csp=(uptr)ip;ip=(Cell*)((char*)base+v))
static u32 h_ret(ARGS){if(csp==ctrl)return tos==initial?42+tos->value+tos[-1].value:0;ip=(Cell*)*csp;*csp--=0;NEXT;}
typedef u32 (*Handler)(ARGS);
static Handler const table[]={h_ret,h_lit,h_add,h_drop,h_dup,h_swap,h_call};
static u32 dispatch(ARGS){Cell in=*ip++;if(in.info>6)return 0;__attribute__((musttail)) return table[in.info](PASS,in.value,in.info);}
u32 run(Cell*ip,Cell*tos,uptr*csp,Cell*base){return dispatch(ip,tos,csp,base,tos,csp,0,0);}
