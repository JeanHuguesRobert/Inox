typedef unsigned int u32;
typedef __UINTPTR_TYPE__ uptr;
typedef struct {u32 value, info;} Cell;
_Static_assert(sizeof(Cell)==8,"cell width");
// Same interpreter for native and wasm. Call operands are byte offsets from base.
__attribute__((noinline)) u32 run(Cell* ip, Cell* tos, uptr* csp, Cell* base) {
 Cell* initial=tos; uptr* ctrl=csp;
 for(;;){Cell in=*ip++;
  switch(in.info){
   case 1: *++tos=in; break;
   case 2: {u32 v=tos->value; *tos--=(Cell){0,0}; tos->value+=v; break;}
   case 3: *tos--=(Cell){0,0}; break;
   case 4: {Cell v=*tos; *++tos=v; break;}
   case 5: {Cell v=*tos; *tos=tos[-1]; tos[-1]=v; break;}
   case 6: *++csp=(uptr)ip; ip=(Cell*)((char*)base+in.value); break;
   case 0: if(csp!=ctrl){ip=(Cell*)*csp;*csp--=0;break;}
           if(tos!=initial) return 0;
           return 42u + tos->value + tos[-1].value;
   default:return 0;
  }
 }
}
