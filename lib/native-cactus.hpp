// GPT-6.2 under Jean Hugues Noel Robert, 2026-12-26, Inox #42.
// Native-only first Cactus Stack experiment: synchronous scoped capacity.
// Included after the VM definitions, only in the opted-in build.
// No changes to the ordinary call/return, push/pop or dispatch loop.
static Tag tag_cactus_leave = 0;

// The inner loop remains physically contiguous. Cross the link only at
// the segment boundary. The root's reserved base Cell is not a local.
static Cell cactus_lookup(Cell top, Tag name, Index nth){
  Cell base = ACTOR_control_stack;
  CactusSegment* link = cactus_segment;
  while( true ){
    for( Cell p = top; p > base; p -= ONE ){
      if( name_of(p) == name && nth-- == 0 )return p;
    }
    if( !link )return 0;
    top = link->parent_top;
    base = link->parent_base;
    link = link->parent;
  }
}

// Select the specialized searches only on entry to the first extension
// and exit from the last. The existing dispatch table is already indirect;
// ordinary local/it primitives remain literally unchanged.
static void primitive_cactus_local(){
  const Tag n = eat_tag(TOS);
  const Cell ptr = cactus_lookup(CSP,n,0);
  if( !ptr ){ FATAL("cactus: local not found"); return; }
  copy_cell(ptr,TOS);
}
static void primitive_cactus_set_local(){
  const Tag n = pop_tag();
  const Cell ptr = cactus_lookup(CSP,n,0);
  if( !ptr ){ FATAL("cactus: local! not found"); return; }
  move_cell(pop(),ptr); set_name(ptr,n);
}
static void primitive_cactus_it(){
  const Cell ptr = cactus_lookup(CSP,tag_it,0);
  if( !ptr ){ FATAL("cactus: it not found"); return; }
  copy_cell(ptr,push());
}
static void primitive_cactus_set_it(){
  const Cell ptr = cactus_lookup(CSP,tag_it,0);
  if( !ptr ){ FATAL("cactus: it! not found"); return; }
  move_cell(pop(),ptr); set_name(ptr,tag_it);
}
static void primitive_cactus_upper_local(){
  const Index nth = pop_integer();
  de&&mand_eq(type_of(TOS),type_tag);
  const Cell ptr = cactus_lookup(CSP,name_of(TOS),nth);
  if( ptr )copy_cell(ptr,TOS); else reset(TOS);
}
static void primitive_cactus_set_upper_local(){
  const Index nth = pop_integer();
  const Tag n = pop_tag();
  const Cell ptr = cactus_lookup(CSP,n,nth);
  if( !ptr ){ FATAL("cactus: upper-local! not found"); return; }
  move_cell(pop(),ptr);
}
struct CactusLookupBinding {
  Tag id;
  Primitive ordinary;
  Primitive segmented;
};
static CactusLookupBinding cactus_bindings[6];
static void cactus_select_lookups(boolean segmented){
  for( const auto& binding : cactus_bindings ){
    register_primitive(binding.id,segmented ? binding.segmented : binding.ordinary);
  }
}

static boolean cactus_contains(Cell target){
  for( CactusSegment* p = cactus_segment; p; p = p->parent ){
    if( target > p->parent_base && target <= p->parent_top )return true;
  }
  return false;
}

static void cactus_rebase_data_guards(Cell delta){
  for( CactusSegment* link = cactus_segment; link; link = link->parent ){
    const Cell base = link->parent_base, top = link->parent_top;
    for( Cell p = base + 2 * ONE; p < top; p += ONE ){
      if( type_of(p) == type_integer && name_of(p) == tag_guard_top
      && name_of(p - ONE) == tag_guard_return
      && name_of(p + ONE) == tag_guard_handler ){
        set_value(p, value_of(p) + delta);
      }
    }
  }
}

static Cell cactus_restore_parent(){
  CactusSegment* link = cactus_segment;
  if( !link || CSP != link->base || ACTOR_control_stack != link->base ){
    FATAL("cactus: invalid return boundary");
    return 0;
  }
  const Cell resume = link->resume_ip, old_base = link->base;
  ACTOR_control_stack = link->parent_base;
  ACTOR_control_stack_limit = link->parent_limit;
  CSP = link->parent_top;
  cactus_segment = link->parent;
  if( !cactus_segment )cactus_select_lookups(false);
  free(link);
  area_free(old_base);
  return resume;
}

static void primitive_cactus_leave(){
  if( !cactus_segment ){
    FATAL("cactus: no scoped control segment");
    return;
  }
  const Cell base = ACTOR_control_stack;
  if( CSP == base ){
    IP = cactus_restore_parent();
    return;
  }
  // Existing on-return protocol replaces the marker with an owned reason
  // or jump target plus its resume frame. Consume at the boundary, then
  // restart the *same* unwinder in the restored contiguous parent segment.
  if( CSP == base + 2 * ONE && type_of(CSP) == type_verb ){
    const Tag n = name_of(CSP);
    if( n == tag_guard_resume_raise ){
      reset(CSP); CSP -= ONE;
      move_cell(CSP, push()); CSP -= ONE;
      IP = cactus_restore_parent();
      primitive_vm_raise();
      return;
    }
    if( n == tag_jump_resume ){
      reset(CSP); CSP -= ONE;
      const Cell target = eat_integer(CSP); CSP -= ONE;
      IP = cactus_restore_parent();
      jump_to_control_sentinel(target);
      return;
    }
  }
  FATAL("cactus: invalid pending return");
}

static void cactus_abandon(){
  while( cactus_segment ){
    while( CSP > ACTOR_control_stack )drop_control();
    IP = cactus_restore_parent();
  }
}

// (spare block -- ...). A block owns its ordinary arguments/results on
// the existing data stack. Reserve only for this activation, not the actor.
static void primitive_cactus_with(){
  if( TOS < ACTOR_data_stack + 2 * ONE
  || type_of(TOS - ONE) != type_integer
  || (type_of(TOS) != type_integer && type_of(TOS) != type_reference) ){
    FATAL("control-stack.with: expected spare and block");
    return;
  }
  const Length spare = value_of(TOS - ONE);
  if( spare < 0 || spare > 1048576 ){
    FATAL("control-stack.with: invalid reservation");
    return;
  }
  if( ACTOR_data_stack != reference_of(ACTOR + ONE) ){
    FATAL("control-stack.with: borrowed data stack not supported");
    return;
  }
  move_cell(TOS, TOS - ONE); TOS -= ONE;
  if( ACTOR_control_stack_limit - CSP > spare + 4 ){
    primitive_run();
    return;
  }
  const Length capacity = spare + 16 > 256 ? spare + 16 : 256;
  CactusSegment* link = (CactusSegment*)malloc(sizeof(CactusSegment));
  if( !link ){ FATAL("cactus: descriptor allocation failed"); return; }
  const Cell base = allocate_area(tag_stack, (capacity + 1) * size_of_cell);
  if( !base ){ free(link); FATAL("cactus: segment allocation failed"); return; }
  *link = {cactus_segment, base, ACTOR_control_stack, ACTOR_control_stack_limit, CSP, IP};
  if( !cactus_segment )cactus_select_lookups(true);
  cactus_segment = link;
  ACTOR_control_stack = base;
  ACTOR_control_stack_limit = base + capacity * ONE;
  CSP = base;
  defer(tag_on_return, definition_of(tag_cactus_leave));
  IP = definition_of(tag_return);
  primitive_run();
}

static void native_register_cactus_primitives(){
  cactus_bindings[0] = {tag("local"), primitive_local, primitive_cactus_local};
  cactus_bindings[1] = {tag("local!"), primitive_set_local, primitive_cactus_set_local};
  cactus_bindings[2] = {tag("it"), primitive_it, primitive_cactus_it};
  cactus_bindings[3] = {tag("it!"), primitive_set_it, primitive_cactus_set_it};
  cactus_bindings[4] = {tag("upper-local"), primitive_upper_local, primitive_cactus_upper_local};
  cactus_bindings[5] = {tag("upper-local!"), primitive_set_upper_local, primitive_cactus_set_upper_local};
  tag_cactus_leave = primitive("cactus.leave", primitive_cactus_leave);
  primitive("control-stack.with", primitive_cactus_with);
}
