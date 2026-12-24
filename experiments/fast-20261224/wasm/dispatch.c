typedef unsigned int u32;
typedef __UINTPTR_TYPE__ uptr;
typedef struct {u32 value,info;} Cell;
_Static_assert(sizeof(Cell)==8,"cell width");
typedef struct {Cell* ip; Cell* tos; uptr* csp; Cell* base; Cell* initial; uptr* ctrl;} State;
#define INLINE static inline __attribute__((always_inline))
INLINE void lit(State*s,u32 v,u32 i){*++s->tos=(Cell){v,i};}
INLINE void add(State*s){Cell*p=s->tos;u32 v=p->value;*p=(Cell){0,0};s->tos=--p;p->value+=v;}
INLINE void drop(State*s){*s->tos--=(Cell){0,0};}
INLINE void dup(State*s){Cell v=*s->tos;*++s->tos=v;}
INLINE void swap(State*s){Cell*p=s->tos,v=*p;*p=p[-1];p[-1]=v;}
INLINE void call(State*s,u32 v){*++s->csp=(uptr)s->ip;s->ip=(Cell*)((char*)s->base+v);}
INLINE u32 ret(State*s){if(s->csp==s->ctrl)return 1;s->ip=(Cell*)*s->csp;*s->csp--=0;return 0;}
INLINE u32 result(State*s){return s->tos==s->initial?42+s->tos->value+s->tos[-1].value:0;}
#if MODE==1
#define HANDLER(name,body) static __attribute__((noinline)) u32 name(State*s,u32 v,u32 i){body;return 0;}
HANDLER(h_lit,lit(s,v,i)) HANDLER(h_add,add(s)) HANDLER(h_drop,drop(s)) HANDLER(h_dup,dup(s)) HANDLER(h_swap,swap(s)) HANDLER(h_call,call(s,v))
static __attribute__((noinline)) u32 h_ret(State*s,u32 v,u32 i){return ret(s);}
typedef u32 (*Handler)(State*,u32,u32);
static Handler const table[]={h_ret,h_lit,h_add,h_drop,h_dup,h_swap,h_call};
#elif MODE==2
// Tail dispatch passes the state pointer and operand; the extra args ensure identical signatures.
static u32 dispatch(State*s,u32 v,u32 i);
#define NEXT __attribute__((musttail)) return dispatch(s,0,0)
#define HANDLER(name,body) static u32 name(State*s,u32 v,u32 i){body;NEXT;}
HANDLER(h_lit,lit(s,v,i)) HANDLER(h_add,add(s)) HANDLER(h_drop,drop(s)) HANDLER(h_dup,dup(s)) HANDLER(h_swap,swap(s)) HANDLER(h_call,call(s,v))
static u32 h_ret(State*s,u32 v,u32 i){if(ret(s))return result(s);NEXT;}
typedef u32 (*Handler)(State*,u32,u32);
static Handler const table[]={h_ret,h_lit,h_add,h_drop,h_dup,h_swap,h_call};
static u32 dispatch(State*s,u32 v,u32 i){Cell in=*s->ip++;if(in.info>6)return 0;__attribute__((musttail)) return table[in.info](s,in.value,in.info);}
#endif
__attribute__((noinline)) u32 run(Cell*ip,Cell*tos,uptr*csp,Cell*base){State s={ip,tos,csp,base,tos,csp};
#if MODE==2
 return dispatch(&s,0,0);
#else
 for(;;){Cell in=*s.ip++;
#if MODE==1
  if(in.info>6)return 0;
  if(table[in.info](&s,in.value,in.info))return result(&s);
#else
  switch(in.info){case 0:if(ret(&s))return result(&s);break;case 1:lit(&s,in.value,in.info);break;case 2:add(&s);break;case 3:drop(&s);break;case 4:dup(&s);break;case 5:swap(&s);break;case 6:call(&s,in.value);break;default:return 0;}
#endif
 }
#endif
}
