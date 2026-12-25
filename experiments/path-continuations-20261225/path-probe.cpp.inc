// Insert at the start of native_cli_run() in a disposable generated C++.
// Same source for baseline and candidate; no changes to dispatch.
  if(strncmp(source,"path-probe-",11)==0){
    const int depth=atoi(source+11);
    if(depth<0 || depth>32) return 2;
    const Tag child=tag("child"), succ=tag("succ");
    Area root=0;
    for(int k=0;k<depth;k++){
      Area node=stack_allocate(1);
      set_value(node,1);
      if(root==0) set(node+ONE,type_integer,child,41);
      else set(node+ONE,type_reference,child,root); // transfer previous owner
      root=node;
    }
    const Cell base=TOS, ctrl=CSP;
    const int rounds=200000;
    for(int sample=-1;sample<4;sample++){
      long long sum=0;
      const auto begin=clock();
      for(int j=0;j<rounds;j++){
        if(root){ area_lock(root); push_reference(root); }
        else push_integer(41);
        for(int k=0;k<depth;k++) push_tag(child);
        push_tag(succ);
        push_integer(depth+1);
        IP=0;
        primitive_run_at_method();
        run();
        sum+=value_of(TOS);
        drop();
      }
      const auto end=clock();
      if(sum!=42LL*rounds || TOS!=base || CSP!=ctrl || IP!=0) return 9;
      if(sample>=0)printf("PATH depth=%d rounds=%d seconds=%.9f\n",depth,rounds,(double)(end-begin)/CLOCKS_PER_SEC);
    }
    if(root)release_area_reference(root);
    return 0;
  }
