  if(strcmp(source,"range-cycle")==0){
    Cell base=TOS, ctrl=CSP;
    const int rounds=1000000;
    for(int sample=-1;sample<5;sample++){
      auto cpu_start=clock(); auto start=std::chrono::steady_clock::now();
      for(int j=0;j<rounds;j++){
        push_integer(j); push_integer(j+1); primitive_range_but(); drop();
      }
      auto end=std::chrono::steady_clock::now(); auto cpu_end=clock();
      if(TOS!=base||CSP!=ctrl) _Exit(9);
      if(sample>=0)printf("\nRANGE rounds=%d CPU_MOPS=%.6f WALL_MOPS=%.6f\n",rounds,rounds/((double)(cpu_end-cpu_start)/CLOCKS_PER_SEC)/1e6,rounds/std::chrono::duration<double>(end-start).count()/1e6);
    }
    return 0;
  }
