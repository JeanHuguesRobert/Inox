
  if(strcmp(source,"collection-cycle")==0){
    Area a=stack_allocate(32); Cell item=allocate_cell();
    const int rounds=2000000; long long checksum=0;
    for(int sample=-1;sample<5;sample++){
      auto cpu_start=clock(); auto start=std::chrono::steady_clock::now();
      checksum=0;
      for(int j=0;j<rounds;j++){
        set_integer(item,j); stack_push(a,item); Cell c=stack_pop(a);
        checksum+=value_of(c); reset(c);
      }
      auto end=std::chrono::steady_clock::now(); auto cpu_end=clock();
      if(checksum!=((long long)rounds*(rounds-1))/2||stack_length(a)!=0||info_of(item)!=0) _Exit(9);
      if(sample>=0)printf("\nCOLLECTION rounds=%d CPU_MOPS=%.6f WALL_MOPS=%.6f\n",rounds,rounds/((double)(cpu_end-cpu_start)/CLOCKS_PER_SEC)/1e6,rounds/std::chrono::duration<double>(end-start).count()/1e6);
    }
    cell_free(item); release_area_reference(a); return 0;
  }

  if(strncmp(source,"mips-",5)==0){
    int groups=atoi(source+5);
    if(groups<=0 || groups>1000000) _Exit(2);
    int rounds=groups==1000000?10: (10000000/groups);
    Cell code=allocate_cells(4*groups+1);
    Tag plus=tag("+"), discard=tag("drop");
    for(int j=0;j<groups;j++){
      Cell pos=code+4*j*ONE;
      set(pos,type_integer,tag_integer,1);
      set(pos+ONE,type_integer,tag_integer,1);
      set(pos+2*ONE,type_primitive,plus,0);
      set(pos+3*ONE,type_primitive,discard,0);
    }
    set_return_cell(code+4*groups*ONE);
    Cell base=TOS, ctrl=CSP;
    // Confirm that the actual dispatched arithmetic computes 2.
    push_integer(1);push_integer(1);get_primitive(plus)();
    if(value_of(TOS)!=2 || TOS!=base+ONE) _Exit(3);
    drop();
    IP=code;defer(tag_run,0);run();
    if(TOS!=base||CSP!=ctrl||IP!=0) _Exit(4);
    for(int sample=0;sample<5;sample++){
      auto before=instructions_total;
      auto cpu_start=clock();
      auto start=std::chrono::steady_clock::now();
      for(int j=0;j<rounds;j++){
        IP=code;defer(tag_run,0);run();
      }
      auto end=std::chrono::steady_clock::now();
      auto cpu_end=clock();
      double seconds=std::chrono::duration<double>(end-start).count();
      long long expected=(4LL*groups+1)*rounds;
      if(TOS!=base||CSP!=ctrl||IP!=0) _Exit(5);
      if(instructions_total-before!=(instructions_instrumented?expected:0)) _Exit(6);
      printf("\nBENCH groups=%d rounds=%d count=%lld measured=%d seconds=%.9f MIPS=%.3f CPU_MIPS=%.3f\n",groups,rounds,expected,instructions_total-before,seconds,expected/seconds/1e6, expected/((double)(cpu_end-cpu_start)/CLOCKS_PER_SEC)/1e6);
      fflush(stdout);
    }
    return 0;
  }



